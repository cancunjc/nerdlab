// NerdLab: its own updater, read from the GitHub releases of the repository
// (not releases.herdr.dev). `<app home>/updater.json` can point it at another
// release list (`{ "api": "https://gitlab.example/api/v4/projects/.../releases" }`).
//
// The watcher block (size 0, in main and nerds) checks a little after opening
// and every 10 minutes for the newest release tag `vX.Y.Z` newer than
// nerdlab-version.json (written by the app). A release is only installed when
// its manifest `nerdlab-update.txt` carries a valid signature
// (`nerdlab-update.txt.sig`, checked by verify.ps1 against PUBLIC_KEY; made by
// nerdlab/sign-update.ps1): the manifest names the version and the SHA-256 of
// nerdlab.exe and NerdLab-setup.exe. A copy installed by NerdLab-setup.exe
// updates through the installer (the app and its bundled herdr-core); any other
// copy only replaces nerdlab.exe.
//
// Once an update is downloaded and checked it is staged (`<app home>/update`).
// While no agent is working or waiting on you, a small window counts down 10 s
// and then installs it and restarts NerdLab (apply.ps1 waits for the window to
// close; terminals keep running in herdr-core). "Later" leaves it staged: it
// installs the next time NerdLab starts (src/nerdlab/selfupdate.rs). After an
// update, the new version shows its release notes once.
//
// Linux and macOS: only looks. A newer release is announced once and the dialog
// opens the download page; installing it is up to the person.
//
// Privacy: the dialog's "Auto-check" switch turns the automatic checks off
// (shared "nerdlab.privacy".autoUpdates = false); then the update server is
// only asked when the person opens the dialog or clicks Check now, and nothing
// restarts on its own.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, appHome, readTextFile, writeTextFile, exec,
  run, shared, setShared, checking, nextCommand, agents, notify, window } from "nerdlab";

const SELF = "nerdlab-updater";
const STATE = "nerdlab.updater";
const PRIVACY = "nerdlab.privacy";
// The public half of the key that signs NerdLab's releases (nerdlab/update-key.ps1).
const PUBLIC_KEY = { x: "15KO3lGLE1Fu++d48ESYAsPQkiABSY5bCdc65wjZzHg=", y: "IjQZ/YUidvqDnXxddf+mL21R0m10fNiZczJ1y2QuTaY=" };
const autoChecks = () => (shared(PRIVACY) ?? {}).autoUpdates !== false;
const setAutoChecks = (on) => setShared(PRIVACY, { ...(shared(PRIVACY) ?? {}), autoUpdates: on });
const DEFAULT_API = "https://api.github.com/repos/cancunjc/nerdlab/releases";
const DOWNLOADS = "https://cancunjc.github.io/nerdlab/download.html";
const installs = () => window()?.platform === "windows";
const CHECK_EVERY = 10 * 60 * 1000;
// How long the restart window counts down, and how often a staged update looks for a quiet moment.
const COUNTDOWN = 10;
const QUIET_EVERY = 30 * 1000;

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
// One Start-Process -ArgumentList item that reaches the child as one argument, spaces and all.
const arg = (s) => q(`"${s}"`);
const message = (e) => String(e?.message ?? e).trim();
const parse = (v) => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v ?? "").trim());
  return m ? m.slice(1).map(Number) : null;
};
const newer = (a, b) => {
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};
const json = (raw) => { try { return raw ? JSON.parse(raw.replace(/^\uFEFF/, "")) : null; } catch { return null; } };
const stageDir = () => `${appHome()}/update`;
const readyFile = () => `${stageDir()}/ready.json`;
const failedFile = () => `${stageDir()}/failed.json`;
const modFile = (name) => `${appHome()}/mods/${SELF}/${name}`;
// An agent working or waiting on the person: not the moment to restart.
const busy = () => agents().some((a) => a.status === "working" || a.status === "blocked");
// Shared by the copies in this VM: the restart window, whether the helper is
// already being started, and a version the person put off with "Later".
const bus = globalThis[Symbol.for("nerdlab.updater")] ??= { popup: null, applying: false, later: null, check: null, told: null };

function setState(cx, patch) {
  setShared(STATE, { ...(shared(STATE) ?? {}), ...patch });
  cx?.notify?.();
}

// writeTextFile replaces a file only from its current text.
async function writeFile(path, text) {
  await writeTextFile(path, text, await readTextFile(path).catch(() => null));
}

async function apiUrl() {
  const cfg = json(await readTextFile(`${appHome()}/updater.json`).catch(() => null));
  return cfg?.api ? String(cfg.api) : DEFAULT_API;
}

async function localInfo() {
  const info = json(await readTextFile(`${appHome()}/nerdlab-version.json`).catch(() => null));
  return info?.version ? info : { version: "0.0.0", pid: null, exe: null, installer: false };
}

async function readReady() {
  const ready = json(await readTextFile(readyFile()).catch(() => null));
  return ready?.version && ready?.path ? ready : null;
}

async function ps(command, timeout = 30000) {
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", command], { timeout });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "PowerShell failed").trim().split(/\r?\n/)[0]);
  return r.stdout;
}

async function download(url, dest, timeout = 600) {
  const r = await exec("curl.exe", ["-fsSL", "--max-time", String(timeout), "-o", dest, url], { timeout: timeout * 1000 + 20000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "download failed").trim().split(/\r?\n/)[0]);
}

// The newest release, with what this copy installs from it (the installer if
// NerdLab-setup.exe put it here, else nerdlab.exe) and its signed manifest.
async function fetchLatest(info) {
  const api = await apiUrl();
  // GitHub answers 403 to a request without a User-Agent, and fetch sends none of its own.
  const r = await fetch(`${api}${api.includes("?") ? "&" : "?"}per_page=30`, { headers: { "User-Agent": "NerdLab" } });
  if (!r.ok) throw new Error(`Update server answered ${r.status}`);
  const releases = await r.json();
  if (!Array.isArray(releases)) throw new Error("Update server: unexpected response");
  let best = null;
  for (const rel of releases) {
    if (rel.draft || rel.prerelease || rel.upcoming_release || !parse(rel.tag_name)) continue;
    if (!best || newer(rel.tag_name, best.tag_name)) best = rel;
  }
  if (!best) throw new Error("No releases found");
  // GitHub: assets [{ name, browser_download_url }]; GitLab: assets.links [{ name, url }].
  const links = best.assets?.links ?? (best.assets ?? []).map((a) => ({ name: a.name, url: a.browser_download_url }));
  const link = (name) => {
    const l = links.find((l) => String(l.name ?? "").toLowerCase() === name.toLowerCase());
    return l ? l.direct_asset_url || l.url : null;
  };
  const setup = link("NerdLab-setup.exe");
  const kind = info.installer && setup ? "setup" : "exe";
  const file = kind === "setup" ? "NerdLab-setup.exe" : "nerdlab.exe";
  return {
    version: String(best.tag_name).replace(/^v/i, ""), notes: best.body ?? best.description ?? "",
    kind, file, url: link(file), manifest: link("nerdlab-update.txt"), signature: link("nerdlab-update.txt.sig"),
  };
}

// Downloads the manifest and its signature, checks the signature, and returns
// the SHA-256 it gives for `latest.file`. Refuses anything not signed by NerdLab.
async function signedHash(latest) {
  if (!latest.manifest || !latest.signature) throw new Error(`Release v${latest.version} isn't signed; not installing it`);
  const manifest = `${stageDir()}/nerdlab-update.txt`;
  await download(latest.manifest, manifest, 60);
  await download(latest.signature, `${manifest}.sig`, 60);
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", modFile("verify.ps1"),
    "-Manifest", manifest, "-Signature", `${manifest}.sig`, "-X", PUBLIC_KEY.x, "-Y", PUBLIC_KEY.y], { timeout: 30000 });
  if (r.code !== 0) throw new Error((r.stderr || "The update's signature didn't check out").trim().split(/\r?\n/)[0]);
  const lines = ((await readTextFile(manifest)) ?? "").split("\n").map((l) => l.trim().split(/\s+/));
  const field = (name) => lines.find((l) => l[0] === name)?.[1];
  if (field("version") !== latest.version) throw new Error(`The signed manifest is for v${field("version")}, not v${latest.version}`);
  const sha = field(latest.file)?.toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha ?? "")) throw new Error(`The signed manifest has no SHA-256 for ${latest.file}`);
  return sha;
}

async function downloadRelease(latest) {
  if (!latest.url) throw new Error(`Release v${latest.version} has no ${latest.file}`);
  await ps(`New-Item -ItemType Directory -Force -Path ${q(stageDir())} | Out-Null`);
  const sha = await signedHash(latest);
  const dest = `${stageDir()}/${latest.kind === "setup" ? "NerdLab-setup" : "nerdlab"}-${latest.version}.exe`;
  await download(latest.url, dest);
  const hash = (await ps(`(Get-FileHash -LiteralPath ${q(dest)} -Algorithm SHA256).Hash`)).trim().toLowerCase();
  if (hash !== sha) {
    await ps(`Remove-Item -LiteralPath ${q(dest)} -Force -ErrorAction SilentlyContinue`);
    throw new Error("The downloaded update failed its checksum");
  }
  const ready = { version: latest.version, path: dest, sha, kind: latest.kind, notes: latest.notes };
  await writeFile(readyFile(), JSON.stringify(ready));
  // Kept apart from ready.json (gone once installed): the new version shows them once.
  setState(null, { notesFor: { version: latest.version, notes: latest.notes } });
  return ready;
}

// Looks for a newer release; if there is one, downloads and checks it (once).
// Whether one is under way is asked of its task, not of the shared flags: a dialog
// closed half-way leaves those on, and nothing would look for updates again.
async function checkForUpdate(cx) {
  if (!bus.check || bus.check.is_done()) {
    bus.check = cx.spawn((cx) => lookForUpdate(cx));
  }
  while (!bus.check.is_done()) await cx.sleep(200);
}

async function lookForUpdate(cx) {
  const info = await localInfo();
  setState(cx, { checking: true, current: info.version, error: null });
  try {
    const latest = await fetchLatest(info);
    const staged = await readReady();
    const ready = staged && newer(staged.version, info.version) && !newer(latest.version, staged.version) ? staged : null;
    if (!newer(latest.version, info.version)) {
      setState(cx, { checking: false, current: info.version, latest: null, ready, upToDate: true, checkedAt: Date.now() });
      return;
    }
    if (!installs()) {
      setState(cx, { checking: false, current: info.version, latest, ready: null, upToDate: false, checkedAt: Date.now() });
      if (bus.told !== latest.version) {
        bus.told = latest.version;
        notify({ title: `NerdLab v${latest.version} is available`, body: "Get it from “Check for NerdLab updates…” in the palette.", timeout: 8000 });
      }
      return;
    }
    setState(cx, { checking: false, downloading: !ready, current: info.version, latest, ready,
      upToDate: false, checkedAt: Date.now() });
    setState(cx, { downloading: false, ready: ready ?? await downloadRelease(latest) });
  } catch (e) {
    setState(cx, { checking: false, downloading: false, error: message(e), checkedAt: Date.now() });
  }
}

function openDialog(extra = {}) {
  openOverlay({ mod: SELF, kind: "dialog", width: 560, height: 420, props: { ui: true, ...extra } });
}

// The restart window: a staged update, automatic checks on, not put off, and a quiet moment.
function maybeOfferRestart() {
  const ready = shared(STATE)?.ready;
  if (!ready || !autoChecks() || bus.later === ready.version || bus.popup || bus.applying || checking() || busy()) return;
  bus.popup = openOverlay({ mod: SELF, kind: "window", key: `${SELF}-restart`, width: 380, height: 190, props: { restart: true } });
}

async function applyUpdate(cx) {
  bus.applying = true;
  const ready = (await readReady()) ?? shared(STATE)?.ready;
  const info = await localInfo();
  if (!ready || !info.pid || !info.exe) {
    bus.applying = false;
    setState(cx, { error: "No update is ready to install" });
    return false;
  }
  try {
    const launch = "Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList "
      + `'-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',${arg(modFile("apply.ps1"))},`
      + `'-WaitPid',${Number(info.pid)},'-Exe',${arg(info.exe)},'-Staged',${arg(ready.path)},`
      + `'-Kind',${q(ready.kind === "setup" ? "setup" : "exe")},'-Ready',${arg(readyFile())},'-Version',${q(ready.version)}`;
    await ps(launch, 15000);
    if (props()?.overlay) closeOverlay(props().overlay);
    run("window.close");
    return true;
  } catch (e) {
    bus.applying = false;
    setState(cx, { error: message(e) });
    return false;
  }
}

// On start: forget a check or download the last run didn't finish, take the
// staged update from disk, report an update that failed, and show the notes
// of the version just installed.
async function startUp(cx) {
  const info = await localInfo();
  const staged = await readReady();
  const st = shared(STATE) ?? {};
  setState(cx, { checking: false, downloading: false, current: info.version,
    ready: staged && newer(staged.version, info.version) ? staged : null });
  const failed = json(await readTextFile(failedFile()).catch(() => null));
  setState(cx, { failure: failed ? `Updating to v${failed.version} failed: ${failed.error}` : null });
  if (failed) {
    await ps(`Remove-Item -LiteralPath ${q(failedFile())} -Force -ErrorAction SilentlyContinue`).catch(() => {});
    openDialog();
  } else if (st.notesFor?.version && st.notesFor.version === info.version) {
    setState(cx, { notesFor: null });
    openDialog({ installed: st.notesFor });
  }
}

export default class Updater extends View {
  init(_props, cx) {
    this.ui = Boolean(props()?.ui);
    this.restart = Boolean(props()?.restart);
    this.handle = cx.focus_handle();
    if (checking()) return;
    if (this.restart) {
      // A window that doesn't take the keyboard: typing goes on where it was.
      this.count = COUNTDOWN;
      this.failed = false;
      cx.timer.every(1000, (cx) => this.tick(cx));
      return;
    }
    if (this.ui) {
      this.installed = props()?.installed ?? null;
      this.handle.focus();
      if (this.installed) return;
      // Show what is known right away, then ask the update server.
      cx.spawn(async (cx) => {
        const info = await localInfo(), ready = await readReady();
        const st = shared(STATE) ?? {};
        if (!st.current) setState(cx, { current: info.version, ready: ready && newer(ready.version, info.version) ? ready : null });
        await checkForUpdate(cx);
      });
      cx.timer.after(60, () => this.handle.focus());
      return;
    }
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "check") openDialog();
      }
    });
    cx.spawn(async (cx) => { await startUp(cx); });
    cx.timer.after(15000, (cx) => { cx.spawn(async (cx) => { if (autoChecks()) await checkForUpdate(cx); }); });
    cx.timer.every(CHECK_EVERY, (cx) => { cx.spawn(async (cx) => { if (autoChecks()) await checkForUpdate(cx); }); });
    cx.timer.every(QUIET_EVERY, () => maybeOfferRestart());
  }

  close() {
    if (this.restart && bus.popup === props()?.overlay) bus.popup = null;
  }

  later() {
    bus.later = shared(STATE)?.ready?.version ?? null;
    closeOverlay(props().overlay);
  }

  // 10 → 1, then install the checked update, close the window and open the new version.
  // An agent that starts working (or asks for you) meanwhile puts it off until the next quiet moment.
  tick(cx) {
    if (this.failed || bus.applying) return;
    if (!shared(STATE)?.ready || busy()) { closeOverlay(props().overlay); return; }
    if (this.count > 1) { this.count--; cx.notify(); return; }
    this.count = 0;
    cx.notify();
    this.install(cx);
  }

  install(cx) {
    if (bus.applying) return;
    cx.spawn(async (cx) => {
      const ok = await applyUpdate(cx);
      if (!ok) { this.failed = true; cx.notify(); }
    });
  }

  button(t, id, label, primary, action) {
    return h_flex().id(id).h(28).px(12).items_center().rounded(7).text_size(12).cursor_pointer()
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .hover((h) => h.opacity(0.88))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => action(cx)).child(label);
  }

  renderRestart() {
    const t = theme(), s = shared(STATE) ?? {};
    const version = s.ready?.version ?? "";
    return v_flex().id("nerdlab-updater-restart").size_full().p(16).gap(8).bg(t.popover).text_color(t.foreground)
      .child(div().font_semibold().text_size(14).child(`NerdLab v${version} is ready`))
      .child(div().text_size(12.5).text_color(t.muted).child(this.failed
        ? "The update could not be installed. Open “Check for NerdLab updates…” to try again."
        : `Restarting to install it in ${Math.max(0, this.count)} s. Your terminals keep running in herdr-core.`))
      .when(Boolean(s.error), (el) => el.child(div().text_size(11.5).text_color(t.ansi1).child(s.error)))
      .child(div().flex_1())
      .child(h_flex().gap(8).justify_end()
        .child(this.button(t, "nu-later", "Later", false, () => this.later()))
        .when(!this.failed, (el) => el.child(this.button(t, "nu-now", "Restart now", true, (cx) => this.install(cx)))))
      .child(div().text_size(11).text_color(t.dim).child("Later installs it the next time NerdLab starts."));
  }

  render(cx) {
    const t = theme();
    if (this.restart) return this.renderRestart();
    if (!this.ui) return div().size(0);
    const s = shared(STATE) ?? {};
    const current = s.current ?? "…";
    const toolbar = (id, label, primary, action, disabled = false) => h_flex().id(id).h(30).px(12).items_center().rounded(7)
      .text_size(12).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : disabled ? t.dim : t.foreground)
      .when(!disabled, (el) => el.cursor_pointer().hover((h) => h.opacity(0.88)))
      .on_click((_e, cx) => { if (!disabled) action(cx); }).child(label);
    const status = this.installed ? `NerdLab was updated to v${this.installed.version}. What's new:`
      : s.error ? s.error
      : s.checking ? "Checking for updates…"
      : s.downloading ? "Downloading and checking the update…"
      : s.ready ? `NerdLab v${s.ready.version} is ready. It installs the next time NerdLab starts, or now with Restart to update.`
      : s.latest ? `NerdLab v${s.latest.version} is available.`
      : s.upToDate ? "You're up to date." : "Ready.";
    const notes = this.installed?.notes ?? s.ready?.notes ?? s.latest?.notes ?? "";
    return v_flex().id("nerdlab-updater").track_focus(this.handle).size_full().p(14).gap(10).bg(t.popover)
      .text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().font_semibold().child(this.installed ? "What's new in NerdLab" : "NerdLab updates"))
        .child(div().text_size(11.5).text_color(t.dim).child(`v${current}`)))
      .when(Boolean(s.failure) && !this.installed, (el) => el.child(div().text_size(12).text_color(t.ansi1).child(s.failure)))
      .child(div().text_size(12).text_color(s.error && !this.installed ? t.ansi1 : s.ready || this.installed ? t.ansi2 : t.muted).child(status))
      .child(v_flex().flex_1().min_h(0).rounded(6).border(1).border_color(t.border).bg(t.background)
        .when(Boolean(notes), (el) => el.child(TextView.markdown("nu-notes", notes).selectable().scrollable().flex_1().min_h(0).px(12).py(8)))
        .when(!notes, (el) => el.child(div().p(12).text_size(12).text_color(t.dim)
          .child(s.ready || s.latest || this.installed ? "No notes for this version." : "Updates come from NerdLab's releases."))))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child("Signed GitHub releases · esc close"))
        .when(!this.installed, (el) => el
          .child(toolbar("nu-auto", autoChecks() ? "Auto-check: On" : "Auto-check: Off", false,
            (cx) => { setAutoChecks(!autoChecks()); cx.notify(); }))
          .child(toolbar("nu-check", s.checking || s.downloading ? "Checking…" : "Check now", false,
            (cx) => { cx.spawn(async (cx) => { await checkForUpdate(cx); }); }, s.checking || s.downloading))
          .when(!installs() && Boolean(s.latest), (el) => el.child(toolbar("nu-page", "Open download page", true, (cx) => cx.open_url(DOWNLOADS))))
          .when(Boolean(s.ready), (el) => el.child(toolbar("nu-apply", "Restart to update", true,
            (cx) => { cx.spawn(async () => { await applyUpdate(cx); }); }))))
        .child(toolbar("nu-close", "Close", false, () => closeOverlay(props().overlay))));
  }
}
