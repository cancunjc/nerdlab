// NerdLab: reads a Claude Code conversation (~/.claude/projects/*/<session>.jsonl)
// a piece at a time: what the person sent, what each message led to, which
// sub-agents started and which messages went between agents. Pure (no nerdlab
// calls), so node can test it. The same file in nerdlab-timeline and
// nerdlab-flow (nerdlab/check-copies.py).

// The lines worth parsing (readFileLines' `containing`): the rest are large and unused.
export const WANTED = ['"type":"user"', '"type":"assistant"', '"subtype":"compact_boundary"'];

export const newState = () => ({
  prompts: [], // { id, at, end, text, from, files: [], commands: [], agents, compacted, interrupted, done }
  tools: new Map(), // tool_use id -> { name, input }, until its result
  subagents: [], // { id, agentId, description, type, model, status, at, end, result }
  messages: [], // { at, direction: "out" | "in", peer, text }
  model: null,
  command: null,
  last: 0,
});

const EDITS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SHELLS = new Set(["Bash", "PowerShell"]);
const SUBAGENTS = new Set(["Agent", "Task"]);
// Entries the person didn't send.
const NOT_THEIRS = new Set(["task-notification", "task_notification", "peer", "system", "scheduled"]);
const INJECTED = /^<(local-command-|bash-|system-reminder|task-notification|cross-session-message|ide_|user-memory)/;

const short = (text, n) => { const s = String(text ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const textOf = (content) => typeof content === "string" ? content
  : Array.isArray(content) ? content.map((b) => b?.type === "text" ? b.text : b?.type === "image" ? "[image]" : "").filter(Boolean).join("\n") : "";

// What the person typed, without what was wrapped around it: { text, from } or null.
export function cleanPrompt(raw) {
  let text = String(raw ?? "").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
  if (!text) return null;
  const command = /<command-name>([^<]*)<\/command-name>/.exec(text)?.[1]?.trim();
  if (command) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim();
    return { text: args ? `${command} ${args}` : command, from: null, command: true };
  }
  if (INJECTED.test(text) || text.startsWith("[Request interrupted") || text.startsWith("Caveat:")) return null;
  // Another agent's `hc send` lands in the input like typing does.
  const hc = /^<hc from="([^"]+)"[^>]*>([\s\S]*?)(?:<\/hc>\s*)?$/.exec(text);
  if (hc) return { text: hc[2].trim(), from: hc[1] };
  text = text.replace(/<pasted_content\b[^>]*>([\s\S]*?)<\/pasted_content[^>]*>/g, (_, inner) => `[pasted] ${inner.trim()}`).trim();
  return text ? { text, from: null } : null;
}

// `hc send <to> "<text>"` inside a shell command.
function sends(command) {
  const out = [];
  const re = /(?:^|[;&|]\s*)hc\s+send\s+(?:(?:--\w[\w-]*)\s+)*([\w./-]+)\s+("(?:[^"\\]|\\.)*"|'[^']*'|[^;&|\n]+)/g;
  for (let m; (m = re.exec(command)); ) out.push({ peer: m[1], text: m[2].replace(/^["']|["']$/g, "").trim() });
  return out;
}

function assistant(state, o, at) {
  const m = o.message;
  if (m.model && m.model !== "<synthetic>") state.model = m.model;
  if (state.command) { state.prompts.push(state.command); state.command = null; }
  const prompt = state.prompts[state.prompts.length - 1];
  for (const block of Array.isArray(m.content) ? m.content : []) {
    if (block?.type !== "tool_use") continue;
    const input = block.input ?? {};
    state.tools.set(block.id, { name: block.name, input });
    if (SHELLS.has(block.name) && typeof input.command === "string") {
      prompt?.commands.push(input.command);
      for (const s of sends(input.command)) state.messages.push({ at, direction: "out", peer: s.peer, text: short(s.text, 400) });
    } else if (SUBAGENTS.has(block.name)) {
      if (prompt) prompt.agents++;
      state.subagents.push({ id: block.id, agentId: null, description: short(input.description || input.prompt, 80), type: input.subagent_type ?? "agent",
        model: input.model ?? null, task: short(input.prompt, 600), status: "running", at, end: null, result: null });
    } else if (block.name === "SendMessage") {
      state.messages.push({ at, direction: "out", peer: String(input.to ?? input.recipient ?? "?"), text: short(input.message ?? input.content, 400) });
    }
  }
  if (prompt) {
    prompt.end = at;
    prompt.done = m.stop_reason === "end_turn";
  }
}

function result(state, o, block, at) {
  const tool = state.tools.get(block.tool_use_id);
  if (!tool) return;
  state.tools.delete(block.tool_use_id);
  const prompt = state.prompts[state.prompts.length - 1];
  const file = tool.input.file_path ?? tool.input.notebook_path;
  if (prompt && !block.is_error && EDITS.has(tool.name) && typeof file === "string" && !prompt.files.includes(file)) prompt.files.push(file);
  if (!SUBAGENTS.has(tool.name)) return;
  const sub = state.subagents.find((s) => s.id === block.tool_use_id);
  if (!sub) return;
  const r = o.toolUseResult && typeof o.toolUseResult === "object" ? o.toolUseResult : {};
  sub.agentId = r.agentId ?? sub.agentId;
  sub.model = r.resolvedModel ?? sub.model;
  // Started in the background: it ends later, with a task notification.
  if (r.status === "async_launched" || r.isAsync) return;
  sub.status = block.is_error ? "failed" : "done";
  sub.end = at;
  sub.result = short(textOf(r.content ?? block.content), 600);
}

function notification(state, text, at) {
  const id = /<task-id>([^<]+)<\/task-id>/.exec(text)?.[1]?.trim();
  const status = /<status>([^<]+)<\/status>/.exec(text)?.[1]?.trim();
  const sub = state.subagents.find((s) => s.agentId === id);
  if (!sub || !status) return;
  sub.status = status === "completed" ? "done" : "failed";
  sub.end = at;
  // Newer Claude Code reports by hand-back (below): the notification only says so.
  if (/<result>This agent's report was delivered to you/.test(text)) return;
  sub.result = short(/<result>([\s\S]*?)<\/result>/.exec(text)?.[1] ?? /<summary>([\s\S]*?)<\/summary>/.exec(text)?.[1], 600) || sub.result;
}

function user(state, o, at) {
  const content = o.message.content;
  const results = Array.isArray(content) ? content.filter((b) => b?.type === "tool_result") : [];
  if (results.length) {
    for (const block of results) result(state, o, block, at);
    const prompt = state.prompts[state.prompts.length - 1];
    if (prompt) prompt.end = at;
    return;
  }
  if (o.origin?.handback) {
    const sub = state.subagents.find((s) => s.agentId === o.origin.senderTaskId);
    if (sub) sub.result = short(o.origin.handbackReportText, 600);
    return;
  }
  const raw = textOf(content);
  const kind = o.origin?.kind ?? (typeof o.turnOrigin === "string" ? o.turnOrigin : null);
  if (raw.startsWith("<task-notification")) return void notification(state, raw, at);
  if (o.isMeta || o.isCompactSummary || NOT_THEIRS.has(kind)) return;
  const prompt = state.prompts[state.prompts.length - 1];
  if (raw.startsWith("[Request interrupted")) {
    if (prompt) { prompt.interrupted = true; prompt.done = true; }
    return;
  }
  const clean = cleanPrompt(raw);
  if (!clean) return;
  if (clean.from) state.messages.push({ at, direction: "in", peer: clean.from, text: short(clean.text, 400) });
  const next = { id: o.uuid ?? `${at}-${state.prompts.length}`, at, end: at, text: clean.text.slice(0, 2000), from: clean.from,
    files: [], commands: [], agents: 0, compacted: false, interrupted: false, done: false };
  // A /command counts once Claude answers it: /compact, /model… start no turn.
  state.command = clean.command ? next : null;
  if (!clean.command) state.prompts.push(next);
}

// Adds whole lines of the file to `state`; returns whether anything was read.
export function feed(state, text) {
  let read = false;
  for (const line of String(text ?? "").split("\n")) {
    if (!line) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o.isSidechain && !o.agentId) continue;
    const at = Date.parse(o.timestamp ?? "") || state.last;
    if (o.type === "system" && o.subtype === "compact_boundary") {
      for (const p of state.prompts) p.compacted = true;
    } else if (o.type === "assistant" && o.message) assistant(state, o, at);
    else if (o.type === "user" && o.message) user(state, o, at);
    else continue;
    state.last = Math.max(state.last, at);
    read = true;
  }
  return read;
}
