// NerdLab: its own updater, read from the GitHub releases of the repository
// (not releases.herdr.dev). It also accepts GitLab releases if pointed there
// in `<app home>/updater.json` (`{ "api": "https://gitlab.example/api/v4/projects/..." }`).
//
// The watcher block (size 0, in main and nerds) checks GitHub a little after
// opening and every 10 minutes: the newest release tag `vX.Y.Z` newer than
// nerdlab-version.json (written by the app) whose assets include `nerdlab.exe`
// and `nerdlab.exe.sha256`. In auto mode it downloads the exe to
// `<app home>/update`, checks its SHA-256, shows a popup with a 3, 2, 1
// countdown, then installs it and restarts NerdLab (a helper waits for this
// window to close, copies the checked exe over nerdlab.exe and opens it again;
// terminals keep running in herdr-core). The dialog (palette "Check for
// NerdLab updates…", props { ui: true }) shows the version, notes and buttons.
// Privacy: the dialog's "Auto-check" switch turns the automatic checks off
// (shared "nerdlab.privacy".autoUpdates = false); then the update server is
// only asked when the person opens the dialog or clicks Check now (and that
// manual check does not auto-restart).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextView, Scrollbar } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, appHome, readTextFile, writeTextFile, exec,
  run, shared, setShared, checking, nextCommand } from "herdr";

const SELF = "nerdlab-updater";
const STATE = "nerdlab.updater";
const PRIVACY = "nerdlab.privacy";
const autoChecks = () => (shared(PRIVACY) ?? {}).autoUpdates !== false;
const setAutoChecks = (on) => setShared(PRIVACY, { ...(shared(PRIVACY) ?? {}), autoUpdates: on });
const DEFAULT_API = "https://api.github.com/repos/cancunjc/nerdlab/releases";
const CHECK_EVERY = 10 * 60 * 1000;

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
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
const stageDir = () => `${appHome()}/update`;
const readyFile = () => `${stageDir()}/ready.json`;
// Shared by the copies in this VM: the countdown popup, whether the helper is
// already being started, and a version the person dismissed with Escape.
const bus = globalThis[Symbol.for("nerdlab.updater")] ??= { popup: null, applying: false, dismissed: null };

function setState(cx, patch) {
  setShared(STATE, { ...(shared(STATE) ?? {}), ...patch });
  cx?.notify?.();
}

async function apiUrl() {
  try {
    const raw = await readTextFile(`${appHome()}/updater.json`);
    const cfg = raw ? JSON.parse(raw) : null;
    if (cfg?.api) return String(cfg.api);
  } catch {}
  return DEFAULT_API;
}

async function localInfo() {
  try {
    const raw = await readTextFile(`${appHome()}/nerdlab-version.json`);
    const info = raw ? JSON.parse(raw) : null;
    if (info?.version) return info;
  } catch {}
  return { version: "0.0.0", pid: null, exe: null };
}

async function readReady() {
  try {
    const raw = await readTextFile(readyFile());
    const ready = raw ? JSON.parse(raw) : null;
    if (ready?.version && ready?.path) return ready;
  } catch {}
  return null;
}

async function fetchLatest() {
  const api = await apiUrl();
  const r = await fetch(`${api}${api.includes("?") ? "&" : "?"}per_page=30`);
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
  const link = (name) => links.find((l) => String(l.name ?? "").toLowerCase() === name);
  const exe = link("nerdlab.exe"), sum = link("nerdlab.exe.sha256");
  if (!exe) throw new Error(`Release ${best.tag_name} has no nerdlab.exe asset`);
  let sha = null;
  if (sum) {
    const sr = await fetch(sum.direct_asset_url || sum.url);
    if (sr.ok) sha = ((await sr.text()).trim().match(/[0-9a-fA-F]{64}/) ?? [null])[0]?.toLowerCase() ?? null;
  }
  if (!sha) {
    const m = /sha-?256[^0-9a-f]{0,24}([0-9a-f]{64})/i.exec(best.description ?? "");
    if (m) sha = m[1].toLowerCase();
  }
  if (!sha) throw new Error("The release has no SHA-256 for nerdlab.exe");
  return { version: String(best.tag_name).replace(/^v/i, ""), notes: best.description ?? "",
    url: exe.direct_asset_url || exe.url, sha };
}

async function ps(command, timeout = 30000) {
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", command], { timeout });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "PowerShell failed").trim().split(/\r?\n/)[0]);
  return r.stdout;
}

async function downloadRelease(latest) {
  await ps(`New-Item -ItemType Directory -Force -Path ${q(stageDir())} | Out-Null`);
  const dest = `${stageDir()}/nerdlab-${latest.version}.exe`;
  const r = await exec("curl.exe", ["-fsSL", "--max-time", "600", "-o", dest, latest.url], { timeout: 620000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "download failed").trim().split(/\r?\n/)[0]);
  const hash = (await ps(`(Get-FileHash -LiteralPath ${q(dest)} -Algorithm SHA256).Hash`)).trim().toLowerCase();
  if (hash !== latest.sha.toLowerCase()) {
    await ps(`Remove-Item -LiteralPath ${q(dest)} -Force -ErrorAction SilentlyContinue`);
    throw new Error("The downloaded update failed its checksum");
  }
  const ready = { version: latest.version, path: dest, sha: latest.sha, notes: latest.notes };
  await writeTextFile(readyFile(), JSON.stringify(ready), null);
  return ready;
}

// Looks at GitLab; if a newer version exists, downloads and verifies it (once).
async function checkForUpdate(cx, quiet) {
  const info = await localInfo();
  const st = shared(STATE) ?? {};
  if (st.checking || st.downloading) return;
  setState(cx, { checking: true, current: info.version, error: null });
  try {
    const latest = await fetchLatest();
    const haveReady = await readReady();
    const ready = haveReady && newer(haveReady.version, info.version) ? haveReady : null;
    if (!newer(latest.version, info.version)) {
      setState(cx, { checking: false, current: info.version, latest: null, ready, upToDate: true, checkedAt: Date.now() });
      return;
    }
    setState(cx, { checking: false, downloading: !ready, current: info.version, latest, ready,
      upToDate: false, checkedAt: Date.now() });
    if (!ready) {
      const made = await downloadRelease(latest);
      setState(cx, { downloading: false, ready: made });
      if (quiet && autoChecks()) openRestartPopup();
    } else {
      setState(cx, { downloading: false });
      if (quiet && autoChecks() && bus.dismissed !== ready.version) openRestartPopup();
    }
  } catch (e) {
    setState(cx, { checking: false, downloading: false, error: message(e), checkedAt: Date.now() });
  }
}

function openDialog() {
  openOverlay({ mod: SELF, kind: "dialog", width: 560, height: 420, props: { ui: true } });
}

// The automatic popup (props { restart: true }): 3, 2, 1, then install and restart.
function openRestartPopup() {
  if (bus.popup || bus.applying || checking()) return;
  bus.popup = openOverlay({ mod: SELF, kind: "dialog", width: 400, height: 240, props: { restart: true } });
}

async function applyUpdate(cx) {
  bus.applying = true;
  const st = shared(STATE) ?? {};
  const ready = st.ready ?? (await readReady());
  const info = await localInfo();
  if (!ready || !info.pid || !info.exe) {
    bus.applying = false;
    setState(cx, { error: "No update is ready to install" });
    return false;
  }
  const script = `${stageDir()}/apply-update.ps1`;
  const lines = [
    "param([int]$WaitPid, [string]$Exe, [string]$Staged, [string]$Ready)",
    "Wait-Process -Id $WaitPid -ErrorAction SilentlyContinue",
    "Start-Sleep -Milliseconds 300",
    "for ($i = 0; $i -lt 120; $i++) {",
    "  try { Copy-Item -LiteralPath $Staged -Destination $Exe -Force -ErrorAction Stop; break } catch { Start-Sleep -Milliseconds 500 }",
    "}",
    "Remove-Item -LiteralPath $Staged -Force -ErrorAction SilentlyContinue",
    "Remove-Item -LiteralPath $Ready -Force -ErrorAction SilentlyContinue",
    "Start-Process -FilePath $Exe",
  ];
  try {
    await ps(`New-Item -ItemType Directory -Force -Path ${q(stageDir())} | Out-Null`);
    await writeTextFile(script, lines.join("\n"), null);
    const launch = "Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList "
      + `'-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',${q(script)},`
      + `'-WaitPid',${Number(info.pid)},'-Exe',${q(info.exe)},'-Staged',${q(ready.path)},'-Ready',${q(readyFile())}`;
    await ps(launch, 15000);
    closeOverlay(props().overlay);
    run("window.close");
    return true;
  } catch (e) {
    bus.applying = false;
    setState(cx, { error: message(e) });
    return false;
  }
}

export default class Updater extends View {
  init(_props, cx) {
    this.ui = Boolean(props()?.ui);
    this.restart = Boolean(props()?.restart);
    this.handle = cx.focus_handle();
    if (this.restart) {
      this.overlay = props().overlay;
      this.count = 3;
      this.failed = false;
      if (checking()) return;
      this.handle.focus();
      cx.timer.every(1000, (cx) => this.tick(cx));
      cx.timer.after(60, () => this.handle.focus());
      return;
    }
    if (checking()) return;
    if (this.ui) {
      this.handle.focus();
      // Show what is known right away, then ask GitLab.
      cx.spawn(async (cx) => {
        const info = await localInfo(), ready = await readReady();
        const current = info.version;
        const st = shared(STATE) ?? {};
        if (!st.current) setState(cx, { current, ready: ready && newer(ready.version, current) ? ready : null });
        await checkForUpdate(cx, false);
      });
      cx.timer.after(60, () => this.handle.focus());
    } else {
      cx.spawn(async (cx) => {
        for (;;) {
          const c = await nextCommand();
          if (c === "check") openDialog();
        }
      });
      cx.timer.after(15000, (cx) => { cx.spawn(async (cx) => { if (autoChecks()) await checkForUpdate(cx, true); }); });
      cx.timer.every(CHECK_EVERY, (cx) => { cx.spawn(async (cx) => { if (autoChecks()) await checkForUpdate(cx, true); }); });
    }
  }

  close() {
    if (!this.restart) return;
    if (bus.popup === this.overlay) bus.popup = null;
    if (!bus.applying) {
      const version = shared(STATE)?.ready?.version;
      if (version) bus.dismissed = version;
    }
  }

  // 3 → 2 → 1, then install the checked exe, close the window and open the new version.
  tick(cx) {
    if (this.failed || bus.applying) return;
    const st = shared(STATE) ?? {};
    if (!st.ready) return;
    if (this.count > 1) { this.count--; cx.notify(); return; }
    this.count = 0;
    cx.notify();
    bus.applying = true;
    cx.spawn(async (cx) => {
      const ok = await applyUpdate(cx);
      if (!ok) { bus.applying = false; this.failed = true; cx.notify(); }
    });
  }

  renderRestart() {
    const t = theme(), s = shared(STATE) ?? {};
    const version = s.ready?.version ?? s.latest?.version ?? "";
    return v_flex().id("nerdlab-updater-restart").track_focus(this.handle).size_full().p(18).gap(8).items_center()
      .bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stopPropagation(); } })
      .child(div().font_semibold().text_size(15).child(`NerdLab v${version} is ready`))
      .child(div().text_size(12.5).text_color(t.muted).child(this.failed
        ? "The update could not be installed. Open “Check for NerdLab updates…” to try again."
        : "Installing and restarting in"))
      .when(!this.failed, (el) => el.child(div().font_semibold().text_size(64).text_color(t.accent).child(String(Math.max(0, this.count)))))
      .when(Boolean(s.error), (el) => el.child(div().text_size(11.5).text_color(t.ansi1).child(s.error)))
      .child(div().text_size(11).text_color(t.dim).child("Your terminals keep running in herdr-core."));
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
    const status = s.error ? s.error
      : s.checking ? "Checking for updates…"
      : s.downloading ? "Downloading and checking the update…"
      : s.ready ? `NerdLab v${s.ready.version} is ready to install.`
      : s.latest ? `NerdLab v${s.latest.version} is available.`
      : s.upToDate ? "You're up to date." : "Ready.";
    const notes = s.ready?.notes ?? s.latest?.notes ?? "";
    return v_flex().id("nerdlab-updater").track_focus(this.handle).size_full().p(14).gap(10).bg(t.popover)
      .text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stopPropagation(); } })
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().font_semibold().child("NerdLab updates"))
        .child(div().text_size(11.5).text_color(t.dim).child(`v${current}`)))
      .child(div().text_size(12).text_color(s.error ? t.ansi1 : s.ready ? t.ansi2 : t.muted).child(status))
      .child(v_flex().flex_1().min_h(0).rounded(6).border(1).border_color(t.border).bg(t.background)
        .when(Boolean(notes), (el) => el.child(TextView.markdown("nu-notes", notes).selectable().scrollable().flex_1().min_h(0).px(12).py(8)))
        .when(!notes, (el) => el.child(div().p(12).text_size(12).text_color(t.dim)
          .child(s.ready || s.latest ? "No notes for this version." : "Updates come from NerdLab's releases."))))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child("GitHub releases · esc close"))
        .child(toolbar("nu-auto", autoChecks() ? "Auto-check: On" : "Auto-check: Off", false,
          (cx) => { setAutoChecks(!autoChecks()); cx.notify(); }))
        .child(toolbar("nu-check", s.checking || s.downloading ? "Checking…" : "Check now", false,
          (cx) => { cx.spawn(async (cx) => { await checkForUpdate(cx, false); }); }, s.checking || s.downloading))
        .when(Boolean(s.ready), (el) => el.child(toolbar("nu-apply", "Restart to update", true,
          (cx) => { cx.spawn(async () => { await applyUpdate(cx); }); })))
        .child(toolbar("nu-close", "Close", false, () => closeOverlay(props().overlay))));
  }
}
