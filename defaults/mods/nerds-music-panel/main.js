// MusicBox: sidebar panel (Team open), bottom status button popover and right-click menu.
// The always-on "watch" block keeps the Windows media session (SMTC) helper running while
// MusicBox is on, even when the Team panel is closed.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, shared, setShared, layout, appHome, home, exec, readTextFile, writeTextFile, window, checking, props, run, closeOverlay, notify, openOverlay, settings, layoutOptions } from "nerdlab";
// NERDLAB: theme() once per turn (a call costs ~0.1 ms); a new turn reads it again, so a theme change shows at the next render.
let _themeNow = null;
const th = () => _themeNow ?? (Promise.resolve().then(() => { _themeNow = null; }), (_themeNow = theme()));

const MONO = "JetBrains Mono"; // one family: a CSS list is no font's name
const BARS_KEY = "nerds.spectrum";
const HIDDEN_KEY = "nerds.musicbox.hidden";
const NOTIFY_KEY = "nerds.musicbox.notifyTrack";
const FRAME_MS = 1000 / 12; // the app's animation rate: this timer runs on the same ticks
const STATUS_MS = 250;
const BAR_COLORS = { get 0() { return th().ansi4; }, get 1() { return th().ansi3; }, get 2() { return th().ansi1; } };
// Wide: Spotify with art/controls or just bars. Rail: compact cover + play/pause or just bars.
const HEIGHT = { wide: { spotify: 148, cover: 126, bars: 64 }, narrow: { spotify: 96, bars: 60 } };
const isSpotifyStatus = (s) => s?.isSpotify === true || (s?.isSpotify === undefined && /spotify/i.test(String(s?.app ?? "")));

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const lastJson = (text) => {
  try { return JSON.parse(String(text ?? "").trim().split("\n").pop()); } catch { return null; }
};

function paths() {
  const dir = `${home()}/.cache/nerds/musicbox`;
  return {
    script: `${appHome()}/mods/nerds-music-panel/smtc.ps1`,
    status: `${dir}/status.json`,
    command: `${dir}/command.txt`,
    deadline: `${dir}/deadline`,
    preview: `${appHome()}/mods/nerds-music-panel/.preview`,
    bars: `${home()}/.cache/nerds/spectrum/bars.json`,
  };
}

function panelWanted() {
  const team = find(layout(), "team");
  return Boolean(team && !team.hidden && shared(BARS_KEY));
}

const barColor = (v) => (v > 85 ? BAR_COLORS[2] : v > 60 ? BAR_COLORS[1] : BAR_COLORS[0]);
const fmtTime = (ms) => {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export default class MusicBoxSidebar extends View {
  init(_props, cx) {
    this.role = props()?.role ?? "panel";
    if (checking()) return;
    if (this.role === "context") return;

    this.bars = null;
    this.barsText = null;
    this.status = null;
    this.statusText = null;
    this.readingBars = false;
    this.readingStatus = false;
    this.lastStatusRead = 0;
    this.capturing = false;
    this.pushing = false;
    this.pushedAt = 0;
    this.deadlineText = undefined;
    this.seq = 0;
    this.progressWidth = 0;
    this.seeking = false;
    this.seekMs = null;
    this.hoverMs = null;
    this.seekPreview = null;
    this.volumeWidth = 0;
    this.volumeHeight = 0;
    this.lastVolumePointer = null;
    this.draggingVolume = false;
    this.volumePreview = null;
    this.volumePreviewAt = 0;
    this.pendingVolume = null;
    this.volumeTimer = false;
    this.lastVolumeSent = null;
    this.lastVolumeSentAt = 0;
    this.mutePreview = null;
    this.mutePreviewAt = 0;
    this.resizeBusyUntil = 0;
    this.lastHeightCheck = 0;
    this.liveSig = undefined;

    if (this.role === "watch") {
      cx.timer.every(250, (cx) => this.watchTick(cx));
      this.sync();
      this.watchTick(cx);
      return;
    }
    cx.timer.every(FRAME_MS, (cx) => this.tick(cx));
  }

  prefix() { return this.role === "popover" ? "mbp" : this.role === "volume" ? "mbv" : "mb"; }

  active() {
    if (this.role === "popover" || this.role === "volume") return Boolean(shared(BARS_KEY));
    return panelWanted();
  }

  sync() {
    const root = layout();
    const block = find(root, "musicbox"), team = find(root, "team");
    if (!block || !team) return;
    const want = !team.hidden && Boolean(shared(BARS_KEY));
    if (Boolean(!block.hidden) === want) return;
    if (this.busyUntil && Date.now() < this.busyUntil) return;
    this.busyUntil = Date.now() + 400;
    run(want ? "layout.show" : "layout.hide", { id: "musicbox" });
  }

  watchTick(cx) {
    this.sync();
    if (!shared(BARS_KEY)) return;
    if (!this.capturing && window()?.platform === "windows") this.startSmtc(cx);
    if (Date.now() - this.pushedAt > 1000) this.pushDeadline(cx);
  }

  liveStatus() {
    const s = this.status;
    if (!s || !s.ok || !s.spotify) return null;
    if (Date.now() - (s.updated ?? 0) > 6000) return null;
    return s;
  }

  liveError() {
    const s = this.status;
    if (!s || s.ok || !s.error) return null;
    if (Date.now() - (s.updated ?? 0) > 6000) return null;
    return String(s.error);
  }

  musicboxMode() {
    const mode = layoutOptions()?.musicbox_mode;
    return mode === "cover" || mode === "eq" ? mode : "full";
  }

  syncHeight() {
    if (this.role !== "panel") return;
    const root = layout();
    const block = find(root, "musicbox");
    if (!block) return;
    const narrow = (find(root, "sidebar")?.size?.px ?? Infinity) < 160;
    const status = this.liveStatus();
    const mode = this.musicboxMode();
    let want;
    if (narrow) want = (status && mode !== "eq") ? HEIGHT.narrow.spotify : HEIGHT.narrow.bars;
    else if (!status || mode === "eq") want = HEIGHT.wide.bars;
    else if (mode === "cover") want = HEIGHT.wide.cover;
    else want = HEIGHT.wide.spotify;
    if (Number(block.size?.px) === want) return;
    const now = Date.now();
    if (now < this.resizeBusyUntil) return;
    this.resizeBusyUntil = now + 350;
    run("layout.resize", { id: "musicbox", px: want });
  }

  tick(cx) {
    if (!this.active()) {
      if (this.bars || this.status || this.liveError()) {
        this.bars = null;
        this.barsText = null;
        this.status = null;
        this.statusText = null;
        cx.notify();
      }
      return;
    }
    const liveSig = this.liveStatus() ? "spotify" : this.liveError() ? "error" : "bars";
    if (liveSig !== this.liveSig) {
      this.liveSig = liveSig;
      if (this.role === "panel") this.syncHeight();
      cx.notify();
    }
    if (this.role === "panel" && Date.now() - this.lastHeightCheck >= 200) {
      this.lastHeightCheck = Date.now();
      this.syncHeight();
    }
    // Drawn on the tick after they're read, in the same frame as the animations.
    // NERDLAB: reduced motion holds the bars still.
    if (this.barsFresh) { this.barsFresh = false; if (settings().motion === "full") cx.notify(); }
    if (!this.readingBars) {
      this.readingBars = true;
      cx.spawn(async (cx) => {
        try {
          const text = await readTextFile(paths().bars).catch(() => null);
          if (text && text !== this.barsText && this.active()) {
            this.barsText = text;
            const bars = lastJson(text);
            if (Array.isArray(bars)) {
              this.bars = bars;
              this.barsFresh = true;
            }
          }
        } finally {
          this.readingBars = false;
        }
      });
    }
    const now = Date.now();
    if (now - this.lastStatusRead >= STATUS_MS && !this.readingStatus) {
      this.lastStatusRead = now;
      this.readingStatus = true;
      cx.spawn(async (cx) => {
        try {
          const text = await readTextFile(paths().status).catch(() => null);
          if (text && text !== this.statusText && this.active()) {
            this.statusText = text;
            const status = lastJson(text);
            if (status && typeof status === "object") {
              this.status = status;
              if (this.role === "panel") this.syncHeight();
              cx.notify();
            }
          }
        } finally {
          this.readingStatus = false;
        }
      });
    }
  }

  async writeDeadline() {
    this.pushing = true;
    this.pushedAt = Date.now();
    const path = paths().deadline, text = String(Date.now() + 4000);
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

  startSmtc(cx) {
    this.capturing = true;
    cx.spawn(async (cx) => {
      try {
        const p = paths();
        while (Boolean(shared(BARS_KEY))) {
          while (this.pushing) await cx.sleep(20);
          await this.writeDeadline();
          const started = Date.now();
          // exec stops a program after 10 minutes: start it again while MusicBox stays on.
          const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
            "-File", p.script, "run", p.status, p.command, p.deadline, p.preview], { timeout: 600000 }).catch(() => null);
          if (!shared(BARS_KEY)) break;
          if (!r || Date.now() - started < 1000) await cx.sleep(1000);
        }
      } finally {
        this.capturing = false;
        cx.notify();
      }
    });
  }

  sendCommand(action) {
    const text = `${Date.now()}-${++this.seq}|${action}`;
    const path = paths().command;
    (async () => {
      try {
        const expected = await readTextFile(path).catch(() => null);
        await writeTextFile(path, text, expected);
      } catch {}
    })();
  }

  barsRow(t, maxH, narrow) {
    const values = Array.isArray(this.bars) && this.bars.length ? this.bars : Array(24).fill(0);
    const shown = narrow ? values.filter((_, i) => i % 3 === 0) : values;
    return h_flex().w_full().h(maxH).gap(2).items_end()
      .children(shown.map((v) => div().flex_1().h(Math.max(1, Math.round((Math.min(100, Math.max(0, v)) / 100) * maxH))).bg(barColor(v))));
  }

  greenLevel(v, cells) {
    const x = Math.min(100, Math.max(0, Number(v) || 0));
    if (x <= 0) return 0;
    return Math.min(cells, Math.max(1, Math.ceil(Math.pow(x / 100, 0.45) * cells)));
  }

  greenBars(maxH, count, accent = th().ansi2) {
    const values = Array.isArray(this.bars) && this.bars.length ? this.bars : Array(count).fill(0);
    const shown = Array.from({ length: count }, (_, i) => {
      const idx = Math.min(values.length - 1, Math.round((i / Math.max(1, count - 1)) * (values.length - 1)));
      return values[idx] ?? 0;
    });
    const levels = 4;
    const top = accent === th().ansi2 ? "#c9f5c0" : "#b9cdff";
    return h_flex().h(maxH).gap(2).items_end()
      .children(shown.map((v) => {
        const lit = this.greenLevel(v, levels);
        return v_flex().gap(1).items_end()
          .children(Array.from({ length: levels }, (_, i) => {
            const row = levels - 1 - i;
            const on = row < lit;
            return div().w(2).h(Math.max(1, Math.floor((maxH - (levels - 1)) / levels)))
              .bg(on ? (row === levels - 1 ? top : accent) : (row === 0 ? `${accent}55` : `${accent}22`));
          }));
      }));
  }

  greenEqualizer(accent = th().ansi2) {
    const count = 24, cells = 4, cellH = 4;
    const values = Array.isArray(this.bars) && this.bars.length ? this.bars : Array(count).fill(0);
    const top = accent === th().ansi2 ? "#c9f5c0" : "#b9cdff";
    return h_flex().w_full().h(cells * cellH + (cells - 1)).gap(2).items_end()
      .children(values.map((v) => {
        const lit = this.greenLevel(v, cells);
        return v_flex().flex_1().gap(1).items_center()
          .children(Array.from({ length: cells }, (_, i) => {
            const row = cells - 1 - i;
            const on = row < lit;
            const color = on ? (row === cells - 1 ? top : accent) : (row === 0 ? `${accent}3a` : `${accent}14`);
            return div().w_full().h(cellH).bg(color);
          }));
      }));
  }

  meta(status) {
    const isSpotify = isSpotifyStatus(status);
    const appName = String(status.appName ?? (isSpotify ? "Spotify" : "Media")).trim() || "Media";
    const title = String(status.title ?? "").trim() || appName;
    const artist = String(status.artist ?? "").trim();
    const album = String(status.album ?? "").trim();
    const state = status.playing ? "Playing" : (String(status.status ?? "").trim() || "Paused");
    const accent = isSpotify ? th().ansi2 : th().ansi4;
    const stateColor = status.playing ? accent : th().ansi3;
    const label = isSpotify ? "SPOTIFY" : appName.toUpperCase();
    const tip = `${[title, artist, album].filter(Boolean).join(" — ")} · ${state}${isSpotify ? "" : ` · ${appName}`}`;
    return { title, artist, album, state, accent, stateColor, label, tip, isSpotify, appName };
  }

  artElement(t, status, size, radius, m) {
    const base = status.cover
      ? image(status.cover).w(size).h(size).rounded(radius).flex_none()
      : v_flex().w(size).h(size).rounded(radius).bg(t.raised).flex_none()
        .items_center().justify_center().child(svg("mods/nerds-music-panel/boombox.svg").size(Math.round(size * 0.46)));
    const tip = `${m.tip}${m.isSpotify ? " · Click to open Spotify" : ""} · Double-click to play/pause`;
    return base.id(`${this.prefix()}-open-cover`).cursor_pointer().tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((e) => {
        if ((e?.click_count ?? 1) >= 2) this.sendCommand("toggle");
        else if (m.isSpotify) this.sendCommand("open");
      });
  }

  infoElement(t, status, m, showAlbum) {
    const p = this.prefix();
    const tip = `${m.tip}${m.isSpotify ? " · Click to open Spotify" : ""} · Double-click to play/pause`;
    return v_flex().id(`${p}-open-info`).min_w(0).gap(1).cursor_pointer().tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((e) => {
        if ((e?.click_count ?? 1) >= 2) this.sendCommand("toggle");
        else if (m.isSpotify) this.sendCommand("open");
      })
      .child(div().font_family(MONO).font_bold().text_size(11).text_color(t.foreground).truncate().child(m.title))
      .child(div().font_family(MONO).text_size(9.5).text_color(t.muted).truncate().child(m.artist || m.album || m.appName))
      .when(showAlbum && Boolean(m.album) && m.album !== m.artist, (el) =>
        el.child(div().font_family(MONO).text_size(8.5).text_color(t.dim).truncate().child(m.album)));
  }

  finishSeek(duration) {
    if (!this.seeking) return;
    const target = this.seekMs;
    this.seeking = false;
    this.seekMs = null;
    if (target != null && duration > 0) {
      this.seekPreview = { pos: target, at: Date.now() };
      this.sendCommand(`seek:${Math.round(target)}`);
    }
  }

  progressElement(t, status, stateColor, cx) {
    const p = this.prefix();
    const duration = Number(status.duration) || 0;
    const elapsed = Number(status.position) || 0;
    const extra = status.playing ? Math.max(0, Date.now() - (Number(status.updated) || 0)) : 0;
    let pos = duration > 0 ? Math.min(duration, elapsed + extra) : elapsed + extra;
    if (this.seekPreview) {
      const stale = Date.now() - this.seekPreview.at > 1500;
      const caught = Math.abs(elapsed - this.seekPreview.pos) < 1500;
      if (stale || caught) this.seekPreview = null;
      else pos = Math.min(duration || this.seekPreview.pos, this.seekPreview.pos + (status.playing ? Date.now() - this.seekPreview.at : 0));
    }
    const previewMs = this.seeking && this.seekMs != null ? this.seekMs : null;
    const hoverMs = !this.seeking && this.hoverMs != null ? this.hoverMs : null;
    const shownMs = previewMs != null ? previewMs : pos;
    const pct = duration > 0 ? Math.min(100, Math.max(0, (shownMs / duration) * 100)) : 0;
    const timeText = previewMs != null
      ? `${fmtTime(previewMs)} / ${fmtTime(duration)}`
      : hoverMs != null
        ? `${fmtTime(hoverMs)} / -${fmtTime(Math.max(0, duration - hoverMs))}`
        : `${fmtTime(shownMs)} / ${fmtTime(duration)}`;
    const msAtX = (x) => {
      const width = this.progressWidth;
      if (!(width > 0) || !(duration > 0)) return null;
      return Math.max(0, Math.min(duration, ((x ?? 0) / width) * duration));
    };
    return h_flex().w_full().items_center().gap(5)
      .child(h_flex().id(`${p}-progress`).relative().flex_1().h(12).items_center().cursor_pointer().tooltip("Click or drag to seek")
        .on_hover((hovered, c) => {
          if (!hovered) this.hoverMs = null;
          c.notify();
        })
        .on_mouse_down("left", (e, c) => {
          c.stop_propagation();
          const ms = msAtX(e.local_position?.x ?? 0);
          if (ms == null) return;
          this.seeking = true;
          this.seekMs = ms;
          this.seekPreview = null;
          c.notify();
        })
        .on_mouse_move((e, c) => {
          const ms = msAtX(e.local_position?.x ?? 0);
          if (ms == null) return;
          this.hoverMs = ms;
          if (this.seeking) this.seekMs = ms;
          c.notify();
        })
        .on_window_mouse_move((e, c) => {
          if (!this.seeking) return;
          if (e.pressed_button !== "left") { this.finishSeek(duration); c.notify(); return; }
          const ms = msAtX(e.local_position?.x ?? 0);
          if (ms == null) return;
          this.seekMs = ms;
          c.notify();
        })
        .on_window_mouse_up("left", (_e, c) => {
          if (!this.seeking) return;
          this.finishSeek(duration);
          c.notify();
        })
        .on_size_change((size) => { this.progressWidth = size.width; })
        .child(div().w_full().h(3).bg(t.raised).overflow_hidden().child(div().h_full().w(`${pct}%`).bg(stateColor))))
      .child(div().font_family(MONO).text_size(8).text_color(t.dim).flex_none().child(timeText));
  }

  setVolumePreview(pct, cx) {
    this.volumePreview = pct;
    this.volumePreviewAt = Date.now();
    this.mutePreview = null;
    cx.notify();
    if (pct === this.lastVolumeSent && Date.now() - this.lastVolumeSentAt < 250) return;
    this.pendingVolume = pct;
    if (!this.volumeTimer) {
      this.volumeTimer = true;
      cx.timer.after(55, () => { this.volumeTimer = false; this.flushVolume(); });
    }
  }

  volumeFromY(y, cx) {
    const height = this.volumeHeight;
    if (!(height > 0)) return;
    const pct = Math.max(0, Math.min(100, Math.round((1 - y / height) * 100)));
    this.setVolumePreview(pct, cx);
  }

  effectiveVolume(status) {
    let volume = Math.max(0, Math.min(100, Number(status?.volume ?? 100)));
    let muted = Boolean(status?.muted);
    if (this.mutePreview != null) {
      if (Date.now() - this.mutePreviewAt > 1200 || muted === this.mutePreview) this.mutePreview = null;
      else muted = this.mutePreview;
    }
    if (this.volumePreview != null) {
      if (Date.now() - this.volumePreviewAt > 1200 || (volume === this.volumePreview && !muted)) this.volumePreview = null;
      else { volume = this.volumePreview; muted = false; }
    }
    return { volume, muted };
  }

  volumeButton(t, status, cx) {
    const p = this.prefix();
    const { volume, muted } = this.effectiveVolume(status);
    return h_flex().id(`${p}-volume-btn`).relative().h(24).w(28).flex_none().items_center().justify_center().rounded(3)
      .cursor_pointer().bg(t.chrome).hover((s) => s.bg(t.hover))
      .tooltip(`${muted ? "Muted" : `Spotify volume: ${volume}%`} · Click for the volume bar`)
      .on_mouse_down("left", (e, c) => { c.stop_propagation(); this.lastVolumePointer = e.position; })
      .on_click(() => this.openVolumePopup())
      .child(svg(`mods/nerds-music-panel/${muted ? "mute" : "volume"}.svg`).size(12).text_color(muted ? t.dim : t.muted));
  }

  openVolumePopup() {
    const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
    const point = this.lastVolumePointer;
    const width = 60, height = 176;
    const px = (point?.x ?? 100) / z;
    const py = (point?.y ?? 0) / z;
    const at = { x: Math.max(8, px - width / 2), y: Math.max(8, py - height - 10) };
    openOverlay({ mod: "nerds-music-panel", kind: "popup", frame: "none", width, height, at, props: { role: "volume" } });
  }

  flushVolume() {
    if (this.pendingVolume == null) return;
    const pct = this.pendingVolume;
    this.pendingVolume = null;
    if (pct === this.lastVolumeSent && Date.now() - this.lastVolumeSentAt < 250) return;
    this.lastVolumeSent = pct;
    this.lastVolumeSentAt = Date.now();
    this.sendCommand(`vol:${pct}`);
  }

  renderVolume() {
    const t = theme();
    const status = this.liveStatus() ?? { volume: 0, muted: false };
    const { volume, muted } = this.effectiveVolume(status);
    const pct = muted ? 0 : volume;
    const toggleMute = () => {
      this.mutePreview = !muted;
      this.mutePreviewAt = Date.now();
      this.volumePreview = null;
      this.sendCommand("mute");
    };
    const dropVolume = () => {
      if (!this.draggingVolume) return;
      this.draggingVolume = false;
      this.flushVolume();
    };
    return v_flex().id("musicbox-volume").size_full().bg(t.popover).border(1).border_color(t.surface).rounded(8).p(8).gap(5).items_center()
      .child(div().font_family(MONO).font_bold().text_size(8.5).text_color(muted ? t.dim : th().ansi2).child(muted ? "MUTE" : `${volume}%`))
      .child(h_flex().id("mbv-bar").relative().w(26).h(110).items_center().justify_center().cursor_pointer().tooltip(`Spotify volume: ${volume}%`)
        .on_mouse_down("left", (e, c) => {
          c.stop_propagation();
          this.draggingVolume = true;
          this.volumeFromY(e.local_position?.y ?? 0, c);
        })
        .on_window_mouse_move((e, c) => {
          if (!this.draggingVolume) return;
          if (e.pressed_button !== "left") { dropVolume(); return; }
          this.volumeFromY(e.local_position?.y ?? 0, c);
        })
        .on_window_mouse_up("left", (_e, c) => { dropVolume(); c.notify(); })
        .on_size_change((size) => { this.volumeHeight = size.height; })
        .child(v_flex().relative().w(14).h_full().bg(t.raised).rounded(3).overflow_hidden().justify_end()
          .child(div().w_full().h(`${pct}%`).bg(muted ? t.dim : th().ansi2))))
      .child(h_flex().id("mbv-mute").size(20).flex_none().items_center().justify_center().rounded(3).cursor_pointer()
        .hover((s) => s.bg(t.hover)).tooltip(muted ? "Unmute Spotify" : "Mute Spotify")
        .on_mouse_down("left", (_e, c) => c.stop_propagation())
        .on_click(toggleMute)
        .child(svg(`mods/nerds-music-panel/${muted ? "mute" : "volume"}.svg`).size(12).text_color(muted ? t.dim : t.muted)));
  }

  controls(t, status, m, narrow, volumeButton = null) {
    const ctl = { playPause: true, next: true, prev: true, shuffle: true, repeat: true, ...(status.controls ?? {}) };
    const p = this.prefix();
    const button = (id, icon, tip, action, enabled, primary, activeColor = null) => {
      const size = narrow ? 20 : primary ? 28 : 24;
      const width = narrow ? 28 : primary ? 34 : 24;
      const isActive = Boolean(activeColor);
      return h_flex().id(`${p}-${id}`).relative().h(size).w(primary ? (narrow ? 28 : 34) : width).flex_none().items_center().justify_center().cursor_pointer()
        .rounded(3).bg(primary ? t.raised : t.chrome)
        .when(primary, (e) => e.border(1).border_color(t.surface))
        .when(!enabled, (e) => e.opacity(0.35).cursor_default())
        .when(enabled, (e) => e.hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => this.sendCommand(action)))
        .tooltip(tip)
        .child(svg(`mods/nerds-music-panel/${icon}.svg`).size(narrow ? 10 : primary ? 13 : 11)
          .text_color(isActive ? activeColor : (primary ? t.foreground : t.muted)));
    };
    const toggleIcon = status.playing ? "pause" : "play";
    const toggle = button("toggle", toggleIcon, status.playing ? "Pause" : "Play", "toggle", ctl.playPause !== false, true);
    if (narrow) return h_flex().w_full().items_center().justify_center().child(toggle);
    const repeatVal = String(status.repeat ?? "None");
    const repeatOn = repeatVal === "List" || repeatVal === "Track";
    const shuffleOn = status.shuffle === true;
    const shuffle = button("shuffle", "shuffle", shuffleOn ? "Shuffle: on" : "Shuffle: off", "shuffle", ctl.shuffle !== false, false, shuffleOn ? m.accent : null);
    const repeat = button("repeat", repeatVal === "Track" ? "repeat-one" : "repeat",
      repeatVal === "Track" ? "Repeat one track" : repeatVal === "List" ? "Repeat queue" : "Repeat: off",
      "repeat", ctl.repeat !== false, false, repeatOn ? m.accent : null);
    const transport = h_flex().flex_1().items_center().justify_center().gap(8)
      .child(shuffle)
      .child(button("prev", "prev", "Previous", "prev", ctl.prev !== false, false))
      .child(toggle)
      .child(button("next", "next", "Next", "next", ctl.next !== false, false))
      .child(repeat);
    if (!volumeButton) return h_flex().w_full().items_center().justify_center().child(transport);
    return h_flex().w_full().items_center().gap(4)
      .child(transport)
      .child(volumeButton);
  }

  subtleButton(t, id, label, action, primary) {
    return h_flex().id(id).h(22).px(8).flex_none().items_center().justify_center().rounded(4).cursor_pointer()
      .bg(primary ? t.accent : t.raised).border(1).border_color(primary ? t.accent : t.surface)
      .font_family(MONO).font_bold().text_size(8.5).text_color(primary ? t.accent_foreground : t.muted)
      .hover((s) => s.opacity(0.88))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(action).child(label);
  }

  renderHeader(t, m) {
    return h_flex().w_full().h(13).items_center().gap(6).flex_none()
      .child(svg("mods/nerds-music-panel/boombox.svg").size(12))
      .child(div().font_family(MONO).font_bold().text_size(9.5).text_color(t.muted).child("MUSICBOX"))
      .child(div().flex_1())
      .when(Boolean(m), (el) => el.child(h_flex().items_center().gap(4).tooltip(m.state)
        .child(div().size(5).bg(m.stateColor))
        .child(div().font_family(MONO).font_bold().text_size(8.5).text_color(m.stateColor).child(m.label))));
  }

  renderSpotify(t, status, narrow, cx, mode = "full") {
    const m = this.meta(status);
    const coverSize = narrow ? 28 : 48;
    const art = this.artElement(t, status, coverSize, narrow ? 3 : 4, m);
    if (narrow) {
      return v_flex().id("musicbox-panel").relative().size_full().bg(t.chrome).border_t(1).border_color(t.surface)
        .items_center().justify_center().gap(4).tooltip(m.tip)
        .child(art)
        .child(this.greenBars(10, 6, m.accent))
        .child(this.controls(t, status, m, true));
    }
    const volumeButton = m.isSpotify ? this.volumeButton(t, status, cx) : null;
    return v_flex().id("musicbox-panel").size_full().bg(t.chrome).border_t(1).border_color(t.surface).px(10).pt(7).pb(8).gap(5)
      .child(this.renderHeader(t, m))
      .child(h_flex().w_full().gap(8).items_center()
        .child(art)
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(this.infoElement(t, status, m, false))
          .child(this.progressElement(t, status, m.stateColor, cx))))
      .when(mode !== "cover", (el) => el.child(this.greenEqualizer(m.accent)))
      .child(this.controls(t, status, m, false, volumeButton));
  }

  renderPopover(cx) {
    const t = theme();
    const on = Boolean(shared(BARS_KEY));
    const overlay = props()?.overlay;
    const root = () => v_flex().id("musicbox-popover").size_full().bg(t.popover).border(1).border_color(t.surface).rounded(8).p(12).gap(8);
    const offButton = () => this.subtleButton(t, "mbp-off", "TURN OFF", () => {
      setShared(BARS_KEY, false);
      closeOverlay(overlay);
    }, false);
    if (!on) {
      return root()
        .child(this.renderHeader(t, null))
        .child(v_flex().w_full().flex_1().items_center().justify_center().gap(8)
          .child(div().font_family(MONO).text_size(10.5).text_color(t.muted).child("MusicBox is off"))
          .child(this.subtleButton(t, "mbp-on", "TURN ON MUSICBOX", () => setShared(BARS_KEY, true), true)));
    }
    const status = this.liveStatus();
    if (status) {
      const m = this.meta(status);
      return root()
        .child(this.renderHeader(t, m))
        .child(h_flex().w_full().gap(10).items_center()
          .child(this.artElement(t, status, 54, 4, m))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(this.infoElement(t, status, m, true))
            .child(this.progressElement(t, status, m.stateColor, cx))))
        .child(this.greenEqualizer(m.accent))
        .child(this.controls(t, status, m, false, m.isSpotify ? this.volumeButton(t, status, cx) : null))
        .child(h_flex().w_full().items_center().gap(6)
          .child(offButton())
          .child(div().flex_1())
          .child(div().font_family(MONO).text_size(8.5).text_color(t.dim).child("Right-click the bar button for options")));
    }
    const error = this.liveError();
    return root()
      .child(this.renderHeader(t, null))
      .child(v_flex().w_full().flex_1().justify_center()
        .child(this.barsRow(t, 44, false)))
      .child(h_flex().w_full().items_center().gap(6)
        .child(offButton())
        .child(div().flex_1())
        .child(div().min_w(0).truncate().font_family(MONO).text_size(8.5).text_color(t.dim)
          .when(Boolean(error), (el) => el.tooltip(`Spotify controls unavailable: ${error}`))
          .child(error ? `! ${error}` : "Spotify controls appear when Spotify is playing")));
  }

  renderContext() {
    const t = theme();
    const on = Boolean(shared(BARS_KEY));
    const overlay = props()?.overlay;
    const close = () => closeOverlay(overlay);
    const row = (id, label, tip, action) => h_flex().id(id).relative().h(26).px(8).items_center().rounded(4).cursor_pointer()
      .font_family(MONO).text_size(10).text_color(t.foreground).tooltip(tip)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(action)
      .child(label);
    const notifyOn = Boolean(shared(NOTIFY_KEY));
    return v_flex().id("musicbox-context").size_full().bg(t.popover).border(1).border_color(t.surface).rounded(6).p(6).gap(2)
      .child(row("mb-ctx-toggle", on ? "Turn MusicBox off" : "Turn MusicBox on",
        on ? "Stop the bars and media controls" : "Start MusicBox", () => {
          setShared(BARS_KEY, !on);
          close();
        }))
      .child(row("mb-ctx-notify", notifyOn ? "✓ Track-change notices" : "Track-change notices",
        "Show a toast when the song changes", () => {
          setShared(NOTIFY_KEY, !notifyOn);
          close();
        }))
      .child(row("mb-ctx-hide", "Hide from status bar", "Bring it back with Ctrl+Shift+M", () => {
        setShared(HIDDEN_KEY, true);
        setShared(BARS_KEY, false);
        close();
        notify({ title: "MusicBox hidden", body: "Press Ctrl+Shift+M to bring it back.", level: "info", timeout: 3500 });
      }));
  }

  render(cx) {
    if (checking()) return div();
    if (this.role === "watch") return div();
    if (this.role === "context") return this.renderContext();
    if (this.role === "volume") return this.renderVolume();
    if (this.role === "popover") return this.renderPopover(cx);
    if (!panelWanted()) return div();
    const t = theme();
    const narrow = (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
    const status = this.liveStatus();
    const mode = this.musicboxMode();
    if (status) {
      if (mode === "eq") {
        const m = this.meta(status);
        return v_flex().id("musicbox-panel").size_full().bg(t.chrome).border_t(1).border_color(t.surface).px(narrow ? 6 : 10)
          .items_center().justify_center()
          .child(narrow ? this.greenBars(40, 6, m.accent) : this.greenEqualizer(m.accent));
      }
      return this.renderSpotify(t, status, narrow, cx, mode);
    }
    const error = this.liveError();
    const errorTip = error ? `Spotify controls unavailable: ${error}` : undefined;
    if (narrow) {
      return v_flex().id("musicbox-panel").relative().size_full().bg(t.chrome).border_t(1).border_color(t.surface).px(6)
        .items_center().justify_center()
        .when(Boolean(error), (el) => el.tooltip(errorTip))
        .child(this.barsRow(t, 40, true))
        .when(Boolean(error), (el) => el.child(div().absolute().right(3).top(3).font_family(MONO).font_bold().text_size(8).text_color(t.dim).child("!")));
    }
    return v_flex().id("musicbox-panel").relative().size_full().bg(t.chrome).border_t(1).border_color(t.surface).px(10)
      .items_center().justify_center()
      .when(Boolean(error), (el) => el.tooltip(errorTip))
      .child(this.barsRow(t, 42, false))
      .when(Boolean(error), (el) => el.child(div().absolute().right(6).top(5).font_family(MONO).font_bold().text_size(9).text_color(t.dim).child("!")));
  }
}
