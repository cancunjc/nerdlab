// NerdLab: what the SVN panel asks of `svn`, and how it reads the answers. Never
// interactive: a prompt (a password, a certificate) fails at once with a hint instead of
// waiting on a terminal nobody sees. Listings are read as XML, which svn writes in UTF-8
// whatever the console's code page.

import { exec } from "nerdlab";

export const LONG = 120000; // update, commit, log and the repository browser wait for the network

export async function svn(args, { cwd, on = null, timeout = 30000 } = {}) {
  let r;
  try {
    r = await exec("svn", ["--non-interactive", ...args], { cwd, on, timeout });
  } catch (e) {
    throw new Error(/not found|cannot find/i.test(String(e?.message ?? e)) ? "svn isn't installed or isn't on the PATH." : String(e?.message ?? e));
  }
  if (r.code !== 0) throw new Error(explain(r.stderr || r.stdout));
  return r.stdout;
}

function explain(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const last = lines.filter((l) => /^svn: E\d+/.test(l)).pop() ?? lines.pop() ?? "svn failed";
  if (/E170001|E170013|E215004|E230001|authoriz|credential|password|certificate/i.test(text)) {
    return `${last} — run \`svn update\` once in a terminal to save your login or accept the certificate.`;
  }
  return last;
}

const entity = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_m, e) => {
  if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return { lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'" }[e.toLowerCase()];
});
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`));
  return m ? entity(m[1]) : null;
};
const inner = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? entity(m[1]) : null;
};

// `svn status` letters, from the XML's `item`.
export const CODE = {
  modified: "M", added: "A", deleted: "D", unversioned: "?", missing: "!", conflicted: "C",
  replaced: "R", obstructed: "~", incomplete: "I", external: "X",
};

// [{ path, item, code, props, conflict }]: what is changed, unversioned or in conflict.
export function parseStatus(xml) {
  const out = [];
  for (const m of xml.matchAll(/<entry\s+path="([^"]*)"\s*>\s*<wc-status([^>]*)>/g)) {
    const item = attr(m[2], "item"), props = attr(m[2], "props");
    const conflict = attr(m[2], "tree-conflicted") === "true" || item === "conflicted" || props === "conflicted";
    if ((item === "normal" || item === "external" || item === "ignored") && props !== "modified" && !conflict) continue;
    const code = conflict ? "C" : CODE[item] ?? (props === "modified" ? "M" : "?");
    out.push({ path: entity(m[1]).replace(/\\/g, "/"), item, code, props, conflict });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

// [{ revision, author, date, msg, paths: [{ action, kind, path }] }], newest first.
export function parseLog(xml) {
  const out = [];
  for (const m of xml.matchAll(/<logentry\s+revision="(\d+)"\s*>([\s\S]*?)<\/logentry>/g)) {
    const body = m[2];
    const paths = [...body.matchAll(/<path([^>]*)>([^<]*)<\/path>/g)].map((p) => ({ action: attr(p[1], "action"), kind: attr(p[1], "kind"), path: entity(p[2]) }));
    out.push({ revision: Number(m[1]), author: inner(body, "author") ?? "", date: inner(body, "date") ?? "", msg: (inner(body, "msg") ?? "").replace(/\r/g, "").trim(), paths });
  }
  return out;
}

// [{ name, kind: "dir" | "file", size, revision, author, date }], folders first.
export function parseList(xml) {
  const out = [];
  for (const m of xml.matchAll(/<entry([^>]*)>([\s\S]*?)<\/entry>/g)) {
    const body = m[2], commit = body.match(/<commit([^>]*)>([\s\S]*?)<\/commit>/);
    out.push({
      name: inner(body, "name") ?? "", kind: attr(m[1], "kind") ?? "file", size: Number(inner(body, "size") ?? 0),
      revision: commit ? Number(attr(commit[1], "revision")) : null, author: commit ? inner(commit[2], "author") : null, date: commit ? inner(commit[2], "date") : null,
    });
  }
  return out.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1));
}

// `svn info --xml`: { url, root, revision, wcRoot }.
export function parseInfo(xml) {
  const entry = xml.match(/<entry([^>]*)>/);
  return {
    url: inner(xml, "url"), root: inner(xml, "root"), revision: entry ? Number(attr(entry[1], "revision")) : null,
    wcRoot: inner(xml, "wcroot-abspath")?.replace(/\\/g, "/") ?? null,
  };
}

// "2026-12-09T15:04:05.123456Z" -> "2026-12-09 10:04" (local time).
export function when(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return date;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// A URL with each path part escaped as svn wants it.
export const join = (url, part) => `${url.replace(/\/+$/, "")}/${part.split("/").map(encodeURIComponent).join("/")}`;
