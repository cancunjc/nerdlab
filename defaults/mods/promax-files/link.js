// HerdrProMax: Ctrl+click a file path in a terminal (`src/app.rs:42`) to see it
// in the Files panel, at that line, instead of the system's default app. It
// only shows files: nothing is run. The panel picks the request up from
// shared state (main.js, OPEN) and shows itself.

import { setShared, run, layout } from "herdr";

const has = (node, id) => node?.id === id || (node?.children ?? []).some((c) => has(c, id));

export async function handleLink({ link }) {
  // Remote and unresolved paths, and layouts without the Files panel, keep Herdr's opener.
  if (!link.path || !has(layout(), "files") || !has(layout(), "panel-body")) return "pass";
  setShared("promax-files.open", { path: link.path, line: link.line ?? null, column: link.column ?? null, at: Date.now() });
  run("layout.select", { stack: "panel-body", child: "files" });
  run("layout.show", { id: "panel" });
  return "handled";
}
