// NerdLab: who works with whom in a space, as a tree. Pure (node can test it).
//
// - terminals(): `parent` links the agents started with `hc run` (known).
// - each Claude Code conversation (transcript.js): its sub-agents, which have no
//   terminal, and the messages it sent (`hc send`, SendMessage) and received.
// - `guess`: a relation or peer matched by name only, shown as a guess.

export const MAX_DONE = 6; // finished sub-agents listed per agent

export function modelOf(term) {
  const line = (term?.foreground?.argv ?? term?.argv ?? []).join(" ");
  return /(?:--model|(?:^|\s)-m)(?:['"]?[\s=]+['"]?)([\w.\/:\[\]-]+)/.exec(line)?.[1] ?? null;
}

const isAgent = (term) => Boolean(term.program?.agent) || Boolean(term.status && term.status !== "unknown");
const nameOf = (term, agent) => agent?.pane_name || term.labels?.where || term.name || agent?.title?.trim() || term.program?.name || term.address;

// The nodes of `space`'s agents and of the agents they started, anywhere.
export function members(space, agents, terminals) {
  const byAddress = new Map(terminals.map((t) => [t.address, t]));
  const ids = new Set(agents.filter((a) => a.space === space && byAddress.has(a.address)).map((a) => a.address));
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of terminals) {
      if (ids.has(t.address) || t.state === "exited" || !isAgent(t)) continue;
      if (t.parent && ids.has(t.parent)) { ids.add(t.address); grew = true; }
    }
  }
  // Started from another space: keep the agent that started them in view.
  for (const id of [...ids]) {
    for (let t = byAddress.get(id); t?.parent && byAddress.has(t.parent) && !ids.has(t.parent); t = byAddress.get(t.parent)) ids.add(t.parent);
  }
  return [...ids].map((id) => byAddress.get(id));
}

// A peer written in a message ("t7", "t7 worker", "worker") -> { address, guess }.
export function peerOf(peer, nodes) {
  const [first, ...rest] = String(peer).trim().split(/\s+/);
  if (nodes.some((n) => n.address === first)) return { address: first, guess: false };
  const name = (rest.length ? rest.join(" ") : first).toLowerCase();
  const named = nodes.filter((n) => [n.name, n.hcName].some((x) => String(x ?? "").toLowerCase() === name));
  return named.length === 1 ? { address: named[0].address, guess: true } : null;
}

function subagentsOf(state, metas) {
  const byUse = new Map(metas.map((m) => [m.toolUseId, m]));
  const seen = new Set();
  const list = (state?.subagents ?? []).map((s) => {
    const meta = byUse.get(s.id);
    if (meta) seen.add(meta.toolUseId);
    const finished = s.status === "running" && meta?.finished === true;
    return { kind: "sub", id: s.id, agentId: s.agentId ?? meta?.agentId ?? null, name: s.description || meta?.description || "sub-agent",
      type: s.type, model: s.model && /^claude-/.test(s.model) ? s.model : (meta?.pickedEffortModel ?? meta?.model ?? s.model ?? state.model),
      status: finished ? "done" : s.status, task: s.task, result: s.result, at: s.at, end: s.end, guess: false, children: [] };
  });
  // Files of sub-agents the conversation doesn't name: started by a sub-agent, or
  // before a compaction. Shown under this agent, marked as a guess.
  for (const m of metas) {
    if (seen.has(m.toolUseId) || m.finished !== false) continue;
    list.push({ kind: "sub", id: m.toolUseId ?? m.agentId, agentId: m.agentId, name: m.description || "sub-agent", type: m.agentType ?? "agent",
      model: m.pickedEffortModel ?? m.model ?? null, status: "running", task: null, result: null, at: 0, end: null, guess: true, children: [] });
  }
  const running = list.filter((s) => s.status === "running");
  const over = list.filter((s) => s.status !== "running").sort((a, b) => (b.end ?? 0) - (a.end ?? 0));
  return { shown: [...running, ...over.slice(0, MAX_DONE)], earlier: Math.max(0, over.length - MAX_DONE) };
}

// `sessions`: address -> { state, metas } for the Claude Code agents.
export function build({ space, agents, terminals, sessions }) {
  const list = members(space, agents, terminals);
  const byAgent = new Map(agents.map((a) => [a.address, a]));
  const nodes = list.map((t) => {
    const a = byAgent.get(t.address), session = sessions.get(t.address);
    return { kind: "terminal", id: t.address, address: t.address, name: nameOf(t, a), hcName: t.name ?? null,
      type: t.program?.name ?? "agent", model: session?.state?.model ?? modelOf(t), status: a?.status ?? t.status ?? "idle",
      task: session?.state?.prompts?.at(-1)?.text ?? null, parent: t.parent ?? null, pane: a?.pane ?? null,
      sent: 0, received: 0, lastSent: null, lastReceived: null, guess: false, earlier: 0, children: [] };
  });
  const by = new Map(nodes.map((n) => [n.address, n]));
  // Messages: counted on the node that isn't the writer's parent side, i.e. the peer.
  const links = new Map(); // "from>to" -> { from, to, count, text, at, guess }
  const add = (from, to, m, guess) => {
    const key = `${from}>${to}`;
    const link = links.get(key) ?? { from, to, count: 0, text: "", at: 0, guess };
    // Both ends record the same message: count each end apart and keep the larger.
    link[m.direction] = (link[m.direction] ?? 0) + 1;
    link.count = Math.max(link.in ?? 0, link.out ?? 0);
    if (m.at >= link.at) { link.at = m.at; link.text = m.text; }
    link.guess &&= guess;
    links.set(key, link);
  };
  for (const n of nodes) {
    const session = sessions.get(n.address);
    if (!session) continue;
    const { shown, earlier } = subagentsOf(session.state, session.metas);
    n.children.push(...shown);
    n.earlier = earlier;
    for (const m of session.state.messages) {
      const sub = shown.find((s) => s.agentId === m.peer || s.name === m.peer);
      if (sub && m.direction === "out") { sub.sent = (sub.sent ?? 0) + 1; sub.lastSent = m.text; continue; }
      const peer = peerOf(m.peer, nodes);
      if (!peer || peer.address === n.address) continue;
      if (m.direction === "out") add(n.address, peer.address, m, peer.guess);
      else add(peer.address, n.address, m, peer.guess);
    }
  }
  for (const link of links.values()) {
    const from = by.get(link.from), to = by.get(link.to);
    if (!from || !to) continue;
    // On the child's card: what its parent told it and what it sent back.
    const [child, down] = to.parent === from.address ? [to, true] : from.parent === to.address ? [from, false] : [to, true];
    if (down) { child.received += link.count; child.lastReceived = link.text; }
    else { child.sent += link.count; child.lastSent = link.text; }
    // No `hc run` link: the message is the only sign that they work together.
    if (!child.parent) {
      const other = down ? from : to;
      if (!child.linked && other.parent !== child.address) child.linked = other.address;
    }
  }
  const roots = [];
  const above = new Map(nodes.map((n) => [n, by.get(n.parent)]));
  // Whether `n` is `other` or above it: hung under it, the circle would have no root.
  const leads = (n, other) => { for (let at = other; at; at = above.get(at)) if (at === n) return true; return false; };
  for (const n of nodes) {
    const linked = by.get(n.linked);
    if (!above.get(n) && linked && !linked.linked && !leads(n, linked)) { above.set(n, linked); n.guess = true; }
    const parent = above.get(n);
    if (parent && parent !== n) parent.children.push(n);
    else roots.push(n);
  }
  return roots.sort((a, b) => b.children.length - a.children.length);
}
