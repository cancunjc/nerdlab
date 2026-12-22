import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, focused, agents, terminals, theme, run, window, keys, setBadge, openOverlay, shared, setShared, home, appHome, exec, checking, readTextFile, writeTextFile, settings, layoutOptions, notify } from "nerdlab";
// NERDLAB: theme() once per turn (a call costs ~0.1 ms); a new turn reads it again, so a theme change shows at the next render.
let _themeNow = null;
const th = () => _themeNow ?? (Promise.resolve().then(() => { _themeNow = null; }), (_themeNow = theme()));

const MONO = "JetBrains Mono, Menlo, monospace";

const terminalLabel = (term, key) => {
  const labels = term?.labels;
  if (!labels) return undefined;
  if (Array.isArray(labels)) return labels.find((s) => String(s).startsWith(`${key}=`))?.slice(key.length + 1);
  return labels[key];
};

async function ensureMusicHotkey(cx) {
  try {
    if (cx && typeof cx.bind_keys === "function") {
      cx.bind_keys([{ keystroke: "ctrl-shift-m", action: "mod.open:nerds-music" }]);
    }
  } catch {}
  try {
    const home = appHome();
    if (!home) return;
    const path = `${home}/keys.json`;
    const raw = await readTextFile(path).catch(() => null);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    let changed = false;
    // Nerds: Pixel HQ's MusicBox binding counts too, so the two layouts never fight over keys.json.
    const ok = (v) => v === "mod.open:nerds-music" || v === "mod.open:company-music";
    if (parsed.global && !ok(parsed.global["ctrl-shift-m"])) {
      parsed.global["ctrl-shift-m"] = "mod.open:nerds-music";
      changed = true;
    }
    if (parsed.terminal && !ok(parsed.terminal["ctrl-shift-m"])) {
      parsed.terminal["ctrl-shift-m"] = "mod.open:nerds-music";
      changed = true;
    }
    if (changed) {
      await writeTextFile(path, JSON.stringify(parsed, null, 2), raw);
    }
  } catch {}
}


// MUSICBOX: spectrum bars of what Windows is playing. spectrum.py listens to the default output (WASAPI loopback) and
// writes the bars to a file while its deadline keeps moving: turning the bars off or closing the app ends it.
const SPECTRUM_KEY = "nerds.spectrum";
const SPECTRUM_FRAME_MS = 1000 / 12; // the app's animation rate
const SPECTRUM_BAR_H = 14;
const SPOTIFY_STATUS_MS = 250;
const SPOTIFY_FRESH_MS = 6000;
const TRACK_NOTIFY_KEY = "nerds.musicbox.notifyTrack";
const AUTOHIDE_MS = 5 * 60 * 1000;
const spectrumOn = () => Boolean(shared(SPECTRUM_KEY));
const isSpotifyStatus = (s) => s?.isSpotify === true || (s?.isSpotify === undefined && /spotify/i.test(String(s?.app ?? "")));
const musicboxHidden = () => Boolean(shared("nerds.musicbox.hidden"));
const spectrumFiles = () => {
  const dir = `${home()}/.cache/nerds/spectrum`;
  return { script: `${appHome()}/mods/nerds-status/spectrum.py`, bars: `${dir}/bars.json`, deadline: `${dir}/deadline` };
};
const spotifyStatusFile = () => `${home()}/.cache/nerds/musicbox/status.json`;
const lastJson = (text) => { try { return JSON.parse(String(text ?? "").trim().split("\n").pop()); } catch { return null; } };

let pythonBin = null;
// The first Python that can run spectrum.py, or why none can.
async function findPython(script) {
  if (pythonBin) return { bin: pythonBin };
  let error = "Python was not found.";
  for (const bin of ["python", "py", "python3"]) {
    const r = await exec(bin, [script, "check"], { timeout: 10000 }).catch(() => null);
    const res = lastJson(r?.stdout);
    if (res?.ok) return { bin: (pythonBin = bin) };
    if (res?.error) error = res.error;
  }
  return { error };
}

const notch = (c, [l, r, t, b]) => [
  div().absolute().left(l + 2).right(r + 2).top(t).bottom(b).bg(c),
  div().absolute().left(l).right(r).top(t + 2).bottom(b + 2).bg(c),
];
const box = (frame, fill, shadow) => [
  ...notch(shadow, [2, 0, 2, 0]),
  ...notch(frame, [0, 2, 0, 2]),
  ...notch(fill, [2, 4, 2, 4]),
];
// A pixel button: a framed, hard-shadowed chip with mono text.
const chip = (el, t) => el.relative().h(24).pl(9).pr(11).pt(4).pb(6).items_center().cursor_pointer()
  .children(box(t.raised, t.chrome, t.surface)).font_family(MONO).font_bold().text_size(10).text_color(t.muted)
  .hover(s => s.text_color(t.foreground));

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    if (checking()) return;
    // NerdLab: MusicBox starts on with the app (Auto-hide can still turn it off after a quiet spell).
    setShared(SPECTRUM_KEY, true);
    cx.spawn(async (cx) => {
      await ensureMusicHotkey(cx);
    });
    cx.timer.every(SPECTRUM_FRAME_MS, (cx) => this.spectrumTick(cx));
  }

  liveSpotify() {
    const s = this.spotifyStatus;
    if (!s || !s.ok || !s.spotify) return null;
    if (Date.now() - (s.updated ?? 0) > SPOTIFY_FRESH_MS) return null;
    return s;
  }

  liveSpotifyError() {
    const s = this.spotifyStatus;
    if (!s || s.ok || !s.error) return null;
    if (Date.now() - (s.updated ?? 0) > SPOTIFY_FRESH_MS) return null;
    return String(s.error);
  }

  readSpotify(cx) {
    if (this.readingSpotify || Date.now() - (this.lastSpotifyRead ?? 0) < SPOTIFY_STATUS_MS) return;
    this.lastSpotifyRead = Date.now();
    this.readingSpotify = true;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(spotifyStatusFile()).catch(() => null);
        if (text !== this.spotifyStatusText && spectrumOn()) {
          this.spotifyStatusText = text;
          const status = text ? lastJson(text) : null;
          this.spotifyStatus = status && typeof status === "object" ? status : null;
          const s = this.spotifyStatus;
          if (s?.ok && s.spotify) {
            const title = String(s.title ?? "").trim();
            const key = `${s.app ?? ""}|${title}|${String(s.artist ?? "").trim()}`;
            if (this.trackKey && this.trackKey !== key && title && shared(TRACK_NOTIFY_KEY)) {
              const artist = String(s.artist ?? "").trim();
              const appName = String(s.appName ?? (isSpotifyStatus(s) ? "Spotify" : "")).trim();
              const body = [artist, appName && appName !== title ? appName : ""].filter(Boolean).join(" · ");
              notify({ title: `♪ ${title}`, body, level: "info", timeout: 3500 });
            }
            this.trackKey = key;
          } else if (!s) {
            this.trackKey = null;
          }
          cx.notify();
        }
      } finally {
        this.readingSpotify = false;
      }
    });
  }

  popupAt(point, width, height) {
    const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
    const px = (point?.x ?? (this.barWidth ?? 1000)) / z;
    const py = (point?.y ?? 0) / z;
    const maxX = Math.max(8, (this.barWidth ?? 1000) - width - 8);
    const x = Math.min(maxX, Math.max(8, px - width + 28));
    const y = Math.max(8, py - height - 12);
    return { x, y };
  }

  openMusicboxPopover() {
    const on = spectrumOn();
    const spotify = on ? this.liveSpotify() : null;
    const height = !on ? 108 : spotify ? 200 : 132;
    const width = 340;
    openOverlay({ mod: "nerds-music-panel", kind: "popup", frame: "none", width, height, at: this.popupAt(this.lastMusicPointer, width, height), props: { role: "popover" } });
  }

  openMusicboxMenu(point) {
    const width = 232, height = 102;
    openOverlay({ mod: "nerds-music-panel", kind: "popup", frame: "none", width, height, at: this.popupAt(point ?? this.lastMusicPointer, width, height), props: { role: "context" } });
  }

  musicboxChip(el) {
    return el.id("btn-music")
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.lastMusicPointer = e.position; })
      .on_click(() => this.openMusicboxPopover())
      .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.openMusicboxMenu(e.position); });
  }

  spectrumTick(cx) {
    if (!spectrumOn()) {
      this.wasOn = false;
      this.lastSoundAt = null;
      if (this.bars || this.spectrumError || this.spotifyStatus || this.spotifyError) {
        this.bars = null;
        this.barsText = null;
        this.spectrumError = null;
        this.spotifyStatus = null;
        this.spotifyStatusText = null;
        this.spotifyError = null;
        this.trackKey = null;
        cx.notify();
      }
      return;
    }
    if (!this.wasOn) {
      this.wasOn = true;
      this.lastSoundAt = Date.now();
    }
    this.readSpotify(cx);
    const spotifySig = `${this.liveSpotify() ? "s" : this.liveSpotifyError() ? "e" : ""}`;
    if (spotifySig !== this.spotifySig) {
      this.spotifySig = spotifySig;
      cx.notify();
    }
    if (this.spectrumError) return;
    if (!this.capturing) this.startCapture(cx);
    if (Date.now() - (this.pushedAt ?? 0) > 1000) this.pushDeadline(cx);
    if (layoutOptions()?.musicbox_autohide === true && this.bars && this.lastSoundAt && Date.now() - this.lastSoundAt > AUTOHIDE_MS) {
      setShared(SPECTRUM_KEY, false);
      return;
    }
    if (this.reading) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(spectrumFiles().bars).catch(() => null);
        if (text && text !== this.barsText && spectrumOn()) {
          this.barsText = text;
          const bars = lastJson(text);
          if (Array.isArray(bars)) {
            const first = !this.bars;
            this.bars = bars;
            if (bars.some((v) => Number(v) > 2)) this.lastSoundAt = Date.now();
            // With a track on, the chip shows its title instead of the bars: nothing to draw.
            // NERDLAB: reduced motion keeps the first picture of the bars.
            if (first || (!this.liveSpotify() && settings().motion === "full")) cx.notify();
          }
        }
      } finally {
        this.reading = false;
      }
    });
  }

  // Moves spectrum.py's deadline 4 s ahead; it stops by itself once the deadline passes.
  async writeDeadline() {
    this.pushing = true;
    this.pushedAt = Date.now();
    const path = spectrumFiles().deadline, text = String(Date.now() + 4000);
    try {
      const expected = this.deadlineText !== undefined ? this.deadlineText : await readTextFile(path).catch(() => null);
      await writeTextFile(path, text, expected);
      this.deadlineText = text;
    } catch {
      this.deadlineText = undefined;
    } finally {
      this.pushing = false;
    }
  }

  pushDeadline(cx) {
    if (!this.pushing) cx.spawn(() => this.writeDeadline());
  }

  startCapture(cx) {
    this.capturing = true;
    cx.spawn(async (cx) => {
      try {
        const files = spectrumFiles();
        const found = await findPython(files.script);
        if (found.error) {
          this.spectrumError = found.error;
          return;
        }
        // exec stops a program after 10 minutes: start it again while the bars stay on.
        while (spectrumOn() && !this.spectrumError) {
          while (this.pushing) await cx.sleep(20);
          await this.writeDeadline();
          const started = Date.now();
          const r = await exec(found.bin, [files.script, "run", files.bars, files.deadline], { timeout: 600000 }).catch(() => null);
          const res = lastJson(r?.stdout);
          if (res?.error) this.spectrumError = res.error;
          else if (r && r.code !== 0 && Date.now() - started < 5000) this.spectrumError = r.stderr.trim().split("\n").pop() || "spectrum.py stopped.";
        }
      } finally {
        this.capturing = false;
        cx.notify();
      }
    });
  }

  switcherHint() {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const all = keys().filter((k) => k.section === "global" && (k.action === "mod.open:nerds-switcher" || k.action === "mod.open:nerds-keymap"));
    const b = all.find((k) => k.keys === "ctrl-p" || k.keys === "cmd-p") ?? all[0];
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts ? parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("") : (mac ? "⌘P" : "Ctrl+P");
    return `${key} Switcher`;
  }

  hint(t) {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    const activeTab = (space?.tabs ?? []).find(t => t.active) ?? space?.tabs?.[0];
    const leadPane = panes().find(p => p.tab === activeTab?.id && p.terminal) ?? focused();
    const currentBranch = space?.branch || leadPane?.branch;
    const list = agents();
    const n = (k) => list.filter(a => a.status === k).length;
    const wants = n("blocked") > 0 ? String(n("blocked")) : null;
    if (window()?.platform === "macos" && this.badge !== wants) {
      this.badge = wants;
      try { setBadge(wants); } catch { this.badge = undefined; }
    }
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/nerds-status/${icon}.svg`).size(13)).child(text.toUpperCase());
    const pill = (color, text) => h_flex().gap(6).items_center().child(div().size(6).bg(color)).child(text.toUpperCase());
    const acctStore = shared("nerdlab.claude.accounts");
    const acctName = acctStore?.list?.find((x) => x.id === acctStore.active)?.name ?? "System default";
    const autos = Array.isArray(shared("nerdlab.automations")) ? shared("nerdlab.automations") : [];
    const running = autos.reduce((sum, a) => sum + (a.runs ?? []).filter((r) => r.result === "running").length, 0);
    const waiting = autos.some((a) => (a.runs ?? []).some((r) => r.result === "running" && r.waiting));
    const enabled = autos.filter((a) => a.enabled).length;
    const failed = autos.some((a) => { const last = (a.runs ?? [])[0]; return last?.result === "failed"; });
    const requests = Array.isArray(shared("nerdlab.watch.requests")) ? shared("nerdlab.watch.requests").length : 0;
    const resumes = Array.isArray(shared("nerdlab.watch.resume")) ? shared("nerdlab.watch.resume").length : 0;
    const parked = terminals().filter((term) => terminalLabel(term, "nerdlab.closed") && !terminalLabel(term, "herdr.space")).length;
    const sleepRecords = shared("nerdlab.sleep.records");
    const sleeping = Array.isArray(sleepRecords) ? sleepRecords.length : 0;
    return h_flex().size_full().px(14).gap(14).items_center().bg(t.chrome).border_t(1).border_color(t.surface).font_family(MONO).text_size(11).text_color(t.muted)
      .on_size_change((size) => {
        const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
        this.barWidth = size.width / z;
      })
      .child(div().font_bold().text_size(11).text_color(["kawaii", "hq"].includes(shared("nerds.style")?.scene) ? th().accent : "#b4befe").child("NERDS"))
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(currentBranch), el => el.child(label("branch", currentBranch)))
      .child(div().text_color(t.dim).child(`${list.length} ON THE TEAM`))
      .when(n("working") > 0, el => el.child(pill(t.working ?? th().ansi4, `${n("working")} typing`)))
      .when(n("blocked") > 0, el => el.child(div().id("needs-you-pill").cursor_pointer().px(4).hover(s => s.bg(t.hover))
        .tooltip("Open the needs-you list")
        .on_click(() => openOverlay({ mod: "nerds-agents", kind: "popup", frame: "none", width: 340, height: Math.min(440, Math.max(150, 52 + n("blocked") * 56)), props: { needsYou: true } }))
        .child(pill(t.blocked ?? "#e8744f", `${n("blocked")} ${n("blocked") === 1 ? "needs" : "need"} you`))))
      .when(n("done") > 0, el => el.child(pill(t.done ?? "#8ec07c", `${n("done")} shipped`)))
      .when(list.length - n("working") - n("blocked") - n("done") > 0, el => el.child(pill(t.dim ?? "#9a8f86", `${list.length - n("working") - n("blocked") - n("done")} on break`)))
      .child(div().flex_1())
      .when(requests > 0, el => el.child(chip(h_flex().id("btn-requests"), t)
        .tooltip(`${requests} agent${requests === 1 ? "" : "s"} waiting for an answer`)
        .on_click(() => run("nerdlab-watch.requests")).child(`REQUESTS ${requests}`)))
      .when(resumes > 0, el => el.child(chip(h_flex().id("btn-resume"), t)
        .tooltip(`${resumes} Claude Code session${resumes === 1 ? "" : "s"} to resume`)
        .on_click(() => run("nerdlab-watch.resume")).child(`RESUME ${resumes}`)))
      .when(parked > 0, el => el.child(chip(h_flex().id("btn-undo-close"), t)
        .tooltip("Reopen the terminals closed last (kept for a minute)")
        .on_click(() => run("nerdlab.reopen")).child("UNDO CLOSE")))
      .child(chip(h_flex().id("btn-accounts"), t)
        .tooltip(`Claude accounts: ${acctName} (which one new agents use)`)
        .on_click(() => run("mod.open", { name: "nerdlab-accounts" }))
        .child(div().max_w(120).truncate().child(`ACCOUNT ${acctName.toUpperCase()}`)))
      .child(chip(h_flex().id("btn-automations"), t)
        .tooltip(autos.length
          ? `${enabled} on${running ? `, ${running} running` : ""}${waiting ? ", waiting for you" : ""}${failed ? ", last run failed" : ""}`
          : "Automations: scheduled prompts")
        .on_click(() => run("mod.open", { name: "nerdlab-automations" }))
        .when(running > 0 || waiting || failed, el => el.child(div().size(5).bg(waiting || failed ? (t.blocked ?? "#e8744f") : (t.working ?? th().ansi4))))
        .child(running > 0 ? `AUTOMATIONS ${running}` : "AUTOMATIONS"))
      .child(chip(h_flex().id("btn-sleeping"), t)
        .tooltip(sleeping
          ? `${sleeping} sleeping agent${sleeping === 1 ? "" : "s"} (closed to free memory; their desks are empty) · click to wake one`
          : "Sleeping agents: none. Right-click an agent (or use Resources) to sleep it.")
        .on_click(() => run("nerdlab-sleep.open"))
        .when(sleeping > 0, el => el.child(div().size(5).bg("#cba6f7")))
        .child(sleeping > 0 ? `SLEEPING ${sleeping}` : "SLEEPING"))
      .when(!musicboxHidden(), el => el.child((() => {
        const on = spectrumOn();
        const spotify = on ? this.liveSpotify() : null;
        const smtcError = on ? this.liveSpotifyError() : null;
        const icon = () => svg("mods/nerds-status/boombox.svg").size(13);
        if (!on) {
          return this.musicboxChip(chip(h_flex().gap(6), t))
            .tooltip("Open MusicBox · Right-click for options")
            .child(icon())
            .child("MUSICBOX");
        }
        if (this.spectrumError) {
          return this.musicboxChip(chip(h_flex().gap(6), t))
            .tooltip(`MusicBox can't listen: ${this.spectrumError} · Click for controls · Right-click for options`)
            .child(icon())
            .child("MUSICBOX !");
        }
        if (!this.bars && !spotify && !smtcError) {
          return this.musicboxChip(chip(h_flex().gap(6), t))
            .tooltip("Starting MusicBox…")
            .child(icon())
            .child(div().frames(["MUSICBOX", "MUSICBOX.", "MUSICBOX..", "MUSICBOX..."], 420));
        }
        if (spotify) {
          const isSpot = isSpotifyStatus(spotify);
          const appName = String(spotify.appName ?? (isSpot ? "Spotify" : "Media")).trim() || "Media";
          const title = String(spotify.title ?? "").trim() || appName;
          const artist = String(spotify.artist ?? "").trim();
          const album = String(spotify.album ?? "").trim();
          const state = spotify.playing ? "Playing" : (String(spotify.status ?? "").trim() || "Paused");
          const accent = isSpot ? th().ansi2 : th().ansi4;
          const stateColor = spotify.playing ? accent : th().ansi3;
          const track = artist ? `${title} — ${artist}` : title;
          const tip = `${[title, artist, album].filter(Boolean).join(" — ")} · ${state}${isSpot ? "" : ` · ${appName}`} · Click for controls · Right-click for options`;
          return this.musicboxChip(chip(h_flex().gap(6), t))
            .tooltip(tip)
            .child(icon())
            .child(div().size(5).bg(stateColor))
            .child(div().max_w(210).truncate().child(track));
        }
        if (!this.bars) {
          return this.musicboxChip(chip(h_flex().gap(6), t))
            .tooltip(smtcError ? `MusicBox is listening · Spotify controls unavailable: ${smtcError}` : "Starting MusicBox…")
            .child(icon())
            .when(Boolean(smtcError), (el) => el.child("MUSICBOX !"))
            .when(!smtcError, (el) => el.child(div().frames(["MUSICBOX", "MUSICBOX.", "MUSICBOX..", "MUSICBOX..."], 420)));
        }
        const color = (v) => (v > 85 ? th().ansi1 : v > 60 ? th().ansi3 : th().ansi4);
        const tip = `MusicBox: what Windows is playing${smtcError ? ` · Spotify controls unavailable: ${smtcError}` : ""} · Click for controls · Right-click for options`;
        return this.musicboxChip(chip(h_flex().gap(6), t))
          .tooltip(tip)
          .child(icon())
          .child(h_flex().h(SPECTRUM_BAR_H).gap(1).items_end()
            .children(this.bars.map((v) => div().w(3).h(Math.max(1, Math.round((Math.min(100, v) / 100) * SPECTRUM_BAR_H))).bg(color(v)))));
      })()))
      .child(
        chip(h_flex(), t)
          .id("btn-switcher")
          .tooltip("Open Floor Switcher")
          .on_click(() => run("mod.open", { name: "nerds-switcher" }))
          .child(this.switcherHint().toUpperCase())
      )
      .child(
        chip(h_flex(), t)
          .id("btn-hotkeys")
          .tooltip("Configure Hotkeys")
          .on_click(() => run("mod.open", { name: "nerds-hotkeys" }))
          .child("HOTKEYS")
      )
      .child(
        chip(h_flex().id("palette"), t)
          .on_click(() => run("app.palette"))
          .child(this.hint(t).replace("  commands", " COMMANDS").replace(/^commands$/, "COMMANDS"))
      );
  }
}
