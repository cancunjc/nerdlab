// The pure parts of nerdlab-timeline: node --test nerdlab/tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { newState, feed, cleanPrompt } from "../../defaults/mods/nerdlab-timeline/transcript.js";
import { keyOf, isRequestRow, inputBox, refusal, shift, page, findRow } from "../../defaults/mods/nerdlab-timeline/jump.js";

let n = 0;
const at = () => new Date(Date.UTC(2026, 0, 1, 10, 0, n++ * 10)).toISOString();
const line = (o) => JSON.stringify({ uuid: `u${n}`, timestamp: at(), isSidechain: false, ...o });
const user = (content, extra = {}) => line({ type: "user", message: { role: "user", content }, origin: { kind: "human" }, ...extra });
const say = (blocks, stop = "tool_use") => line({ type: "assistant", message: { model: "claude-test", stop_reason: stop, content: blocks } });
const use = (id, name, input) => ({ type: "tool_use", id, name, input });
const done = (id, extra = {}, error = false) => user([{ type: "tool_result", tool_use_id: id, is_error: error, content: "ok" }], extra);

test("a message with the files and commands it led to", () => {
  const s = newState();
  feed(s, [
    user("Fix the bug"),
    say([use("a", "Bash", { command: "cargo test" })]),
    done("a"),
    say([use("b", "Edit", { file_path: "/w/src/a.rs" }), use("c", "Write", { file_path: "/w/b.rs" })]),
    done("b"),
    done("c", {}, true), // failed: not a change
    say([{ type: "text", text: "done" }], "end_turn"),
    user("Thanks"),
  ].join("\n"));
  assert.equal(s.prompts.length, 2);
  const [first] = s.prompts;
  assert.deepEqual(first.files, ["/w/src/a.rs"]);
  assert.deepEqual(first.commands, ["cargo test"]);
  assert.equal(first.done, true);
  assert.equal(first.end - first.at, 60000);
  assert.equal(s.model, "claude-test");
});

test("what the person didn't type is left out", () => {
  const s = newState();
  feed(s, [
    user("meta", { isMeta: true }),
    user("summary", { isCompactSummary: true }),
    user("<local-command-stdout>x</local-command-stdout>"),
    user("<task-notification><task-id>z</task-id></task-notification>", { origin: { kind: "task-notification" } }),
    user("from a peer", { origin: { kind: "peer" } }),
    user("side", { isSidechain: true }),
    user("<command-message>x</command-message>\n<command-name>/review</command-name>\n<command-args>src</command-args>"),
    user("real <system-reminder>noise</system-reminder>"),
    user("<command-name>/compact</command-name>"), // never answered
    user("after"),
  ].join("\n"));
  assert.deepEqual(s.prompts.map((p) => p.text), ["real", "after"]);
  feed(s, [user("<command-name>/review</command-name>\n<command-args>src</command-args>"), say([{ type: "text", text: "ok" }], "end_turn")].join("\n"));
  assert.deepEqual(s.prompts.map((p) => [p.text, p.done]).at(-1), ["/review src", true]);
});

test("compaction marks what came before, and an interruption its turn", () => {
  const s = newState();
  feed(s, [user("one"), say([{ type: "text", text: "a" }], "end_turn"), line({ type: "system", subtype: "compact_boundary" }),
    user("two"), user([{ type: "text", text: "[Request interrupted by user]" }])].join("\n"));
  assert.deepEqual(s.prompts.map((p) => [p.text, p.compacted, p.interrupted]), [["one", true, false], ["two", false, true]]);
});

test("sub-agents and messages between agents", () => {
  const s = newState();
  feed(s, [
    user('<hc from="t7 worker">tests pass</hc>'),
    say([use("g", "Agent", { description: "look", prompt: "Look around", subagent_type: "Explore", model: "haiku" })]),
    done("g", { toolUseResult: { status: "completed", agentId: "abc", resolvedModel: "claude-haiku", content: [{ type: "text", text: "found it" }] } }),
    say([use("h", "Agent", { description: "later", prompt: "p" })]),
    done("h", { toolUseResult: { status: "async_launched", agentId: "def" } }),
    say([use("i", "Bash", { command: 'hc send t7 "keep going" && echo' }), use("j", "SendMessage", { to: "def", message: "hurry" })]),
  ].join("\n"));
  assert.deepEqual(s.subagents.map((a) => [a.agentId, a.status, a.model, a.result]), [["abc", "done", "claude-haiku", "found it"], ["def", "running", null, null]]);
  assert.deepEqual(s.messages.map((m) => [m.direction, m.peer, m.text]), [["in", "t7 worker", "tests pass"], ["out", "t7", "keep going"], ["out", "def", "hurry"]]);
  assert.equal(s.prompts[0].from, "t7 worker");
  feed(s, user("<task-notification>\n<task-id>def</task-id>\n<status>completed</status>\n<result>all good</result>\n</task-notification>", { origin: { kind: "task-notification" } }));
  assert.deepEqual([s.subagents[1].status, s.subagents[1].result], ["done", "all good"]);
});

test("a sub-agent that reports by hand-back", () => {
  const s = newState();
  feed(s, user("ask a helper"));
  feed(s, say([use("u1", "Agent", { description: "fruit", prompt: "name one" })]));
  feed(s, user([{ type: "tool_result", tool_use_id: "u1", content: "launched" }], { toolUseResult: { agentId: "abc", status: "async_launched" } }));
  feed(s, user("Another session sent a message", { isMeta: true, origin: { kind: "peer", handback: true, senderTaskId: "abc", handbackReportText: "Apple" } }));
  feed(s, user("<task-notification>\n<task-id>abc</task-id>\n<status>completed</status>\n<result>This agent's report was delivered to you as a message from \"abc\".</result>\n</task-notification>", { origin: { kind: "task-notification" } }));
  assert.equal(s.subagents[0].status, "done");
  assert.equal(s.subagents[0].result, "Apple");
  assert.equal(s.prompts.length, 1);
});

test("a bad line doesn't stop the rest", () => {
  const s = newState();
  assert.equal(feed(s, "{half\n" + user("ok") + "\n"), true);
  assert.equal(s.prompts.length, 1);
});

test("cleaning a message", () => {
  assert.equal(cleanPrompt("<system-reminder>x</system-reminder>"), null);
  assert.equal(cleanPrompt('<pasted_content id="1">\nlog line\n</pasted_content id="1">').text, "[pasted] log line");
});

const RULE = "─".repeat(40);
const screenOf = (rows, input = "❯ ") => [...rows, RULE, input, RULE, "  status"];

test("the input box: a draft or a dialog stops the keys", () => {
  assert.deepEqual(inputBox(screenOf([])), { found: true, draft: false });
  assert.deepEqual(inputBox(screenOf([], '❯ Try "fix the tests"')), { found: true, draft: false });
  assert.deepEqual(inputBox(screenOf([], "❯ half a sent")), { found: true, draft: true });
  assert.equal(inputBox(["Do you want to proceed?", "❯ 1. Yes", "  2. No"]).found, false);
  assert.equal(refusal(screenOf([]), "working"), null);
  assert.match(refusal(screenOf([]), "blocked"), /waiting/);
  assert.match(refusal(screenOf([], "❯ x"), "idle"), /draft/);
});

test("a request row starts with the prompt marker", () => {
  const key = keyOf("Please fix the login page\nand more", 80);
  assert.equal(isRequestRow("❯ Please fix the login page", key), true);
  assert.equal(isRequestRow("  I will Please fix the login page", key), false);
  assert.equal(findRow(["❯ ok", "x", "❯ ok", "y", "❯ ok then"], [{ key: keyOf("ok") }, { key: keyOf("ok") }], 0), 0);
  assert.equal(isRequestRow("❯ ok then", keyOf("ok")), false);
  assert.equal(shift(["a", "b", "c"], ["b", "c", "d"], true), 1);
  assert.equal(shift(["b", "c", "d"], ["a", "b", "c"], false), 1);
});

// A fake full-screen Claude: a long view paged by keys.
function fake(lines, height = 8) {
  let top = lines.length - height;
  const clamp = (v) => Math.max(0, Math.min(lines.length - height, v));
  const pressed = [];
  return {
    pressed, view: () => lines.slice(top, top + height),
    screen: async () => screenOf(lines.slice(top, top + height)),
    press: async (k) => {
      pressed.push(k);
      top = clamp(k === "ctrl-home" ? 0 : k === "ctrl-end" ? lines.length : k === "pageup" ? top - 5 : top + 5);
    },
    sleep: async () => {},
  };
}
const history = (count) => Array.from({ length: count }, (_, i) => [`❯ message ${i % 7 === 3 ? "ok" : i}`, ...Array.from({ length: 6 }, (_, k) => `  answer ${i}.${k}`)]).flat();

test("pages to any message, repeated ones included", async () => {
  const lines = history(30);
  const messages = Array.from({ length: 30 }, (_, i) => ({ key: keyOf(`message ${i % 7 === 3 ? "ok" : i}`) }));
  for (const index of [0, 2, 3, 10, 17, 24, 29]) {
    const io = fake(lines);
    assert.equal(await page(io, messages, index), true, `message ${index}`);
    assert.ok(io.view().some((r) => r === lines[index * 7]), `shows message ${index}`);
    if (index === 17) assert.ok(io.view().includes("  answer 17.0"), "the right one of the repeated");
  }
});

test("gives up when the message isn't drawn", async () => {
  assert.equal(await page(fake(history(5)), [{ key: keyOf("never said") }], 0), false);
});
