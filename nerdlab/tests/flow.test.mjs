// The tree of nerdlab-flow: node --test nerdlab/tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { build, members, peerOf, modelOf, MAX_DONE } from "../../defaults/mods/nerdlab-flow/graph.js";

const term = (address, extra = {}) => ({ address, state: "live", program: { name: "Claude Code", agent: true }, ...extra });
const agent = (address, extra = {}) => ({ address, space: "s1", status: "working", pane: `p-${address}`, ...extra });
const state = (extra = {}) => ({ model: "claude-opus", prompts: [], subagents: [], messages: [], ...extra });

test("one agent alone", () => {
  const roots = build({ space: "s1", agents: [agent("t1")], terminals: [term("t1")], sessions: new Map() });
  assert.deepEqual(roots.map((n) => [n.address, n.children.length]), [["t1", 0]]);
});

test("one that delegated to three, with their messages both ways", () => {
  const terminals = [term("t1"), term("t2", { parent: "t1", name: "tests" }), term("t3", { parent: "t1", name: "docs" }),
    term("t4", { parent: "t1", name: "ui", foreground: { argv: ["codex", "--model", "gpt-6"] } }), term("t9", { program: { name: "vite", agent: false }, parent: "t1" })];
  const sessions = new Map([["t1", { metas: [], state: state({ messages: [
    { at: 1, direction: "out", peer: "tests", text: "run them" }, { at: 3, direction: "in", peer: "t2 tests", text: "all green" }] }) }],
    ["t2", { metas: [], state: state({ messages: [{ at: 1, direction: "in", peer: "t1", text: "run them" }, { at: 2, direction: "out", peer: "t1", text: "all green" }] }) }]]);
  const [root, ...rest] = build({ space: "s1", agents: [agent("t1"), agent("t2")], terminals, sessions });
  assert.equal(rest.length, 0);
  assert.deepEqual(root.children.map((c) => c.address), ["t2", "t3", "t4"]);
  const [tests, , ui] = root.children;
  assert.deepEqual([tests.received, tests.lastReceived, tests.sent, tests.lastSent], [1, "run them", 1, "all green"]);
  assert.equal(ui.model, "gpt-6");
  assert.equal(tests.model, "claude-opus");
});

test("sub-agents, running first, finished by their file, old ones counted", () => {
  const done = Array.from({ length: MAX_DONE + 2 }, (_, i) => ({ id: `u${i}`, description: `done ${i}`, status: "done", end: i, model: "claude-haiku" }));
  const sessions = new Map([["t1", { state: state({ subagents: [...done,
    { id: "r", description: "still", status: "running", type: "Explore", model: "haiku" },
    { id: "f", description: "background", status: "running", model: null }] }),
    metas: [{ toolUseId: "r", agentId: "a1", finished: false, pickedEffortModel: "claude-haiku-5" }, { toolUseId: "f", agentId: "a2", finished: true },
      { toolUseId: "nested", agentId: "a3", finished: false, description: "inner" }, { toolUseId: "old", agentId: "a4", finished: true }] }]]);
  const [root] = build({ space: "s1", agents: [agent("t1")], terminals: [term("t1")], sessions });
  const running = root.children.filter((c) => c.status === "running");
  assert.deepEqual(running.map((c) => [c.name, c.model, c.guess]), [["still", "claude-haiku-5", false], ["inner", null, true]]);
  assert.equal(root.children.length, running.length + MAX_DONE);
  assert.equal(root.earlier, 3); // two old ones and the one its file says finished
});

test("linked only by messages is a guess", () => {
  const terminals = [term("t1", { name: "lead" }), term("t2", { name: "helper" })];
  const sessions = new Map([["t1", { metas: [], state: state({ messages: [{ at: 1, direction: "out", peer: "helper", text: "hi" }] }) }]]);
  const [root] = build({ space: "s1", agents: [agent("t1"), agent("t2")], terminals, sessions });
  assert.deepEqual([root.address, root.children[0].address, root.children[0].guess], ["t1", "t2", true]);
});

test("children from another space come along; peers by address or unique name", () => {
  const terminals = [term("t1"), term("t2", { parent: "t1" }), term("t3")];
  assert.deepEqual(members("s1", [agent("t1")], terminals).map((t) => t.address), ["t1", "t2"]);
  const nodes = [{ address: "t1", name: "a" }, { address: "t2", name: "b" }, { address: "t3", name: "b" }];
  assert.deepEqual(peerOf("t2 whatever", nodes), { address: "t2", guess: false });
  assert.deepEqual(peerOf("a", nodes), { address: "t1", guess: true });
  assert.equal(peerOf("b", nodes), null);
  assert.equal(modelOf({ argv: ["pwsh", "-Command", "& 'claude' '--model' 'haiku'"] }), "haiku");
});

test("a message to an agent further up never makes a circle, which would empty the map", () => {
  const agent = (address, parent) => ({ address, parent, state: "live", program: { name: "Claude Code", agent: true }, status: "working" });
  const says = (...peers) => ({ state: { prompts: [], subagents: [], messages: peers.map((peer) => ({ direction: "out", peer, text: "hi", at: 1 })) }, metas: [] });
  const count = (nodes) => nodes.reduce((n, x) => n + 1 + count(x.children), 0);
  const tree = (terminals, sessions) => build({ space: "s", terminals, agents: terminals.map((t) => ({ address: t.address, space: "s", status: "working" })), sessions: new Map(Object.entries(sessions)) });
  // t3, started by t2, which t1 started, writes to t1.
  const up = tree([agent("t1"), agent("t2", "t1"), agent("t3", "t2")], { t3: says("t1") });
  assert.equal(up[0]?.address, "t1");
  assert.equal(count(up), 3);
  // Two teams whose members write across: every agent is still on the map once.
  assert.equal(count(tree([agent("t1"), agent("t2", "t1"), agent("t5")], { t2: says("t5"), t5: says("t1") })), 3);
});
