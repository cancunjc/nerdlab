// MusicBox: sidebar panel (Team open), bottom status button popover and right-click menu.
// The always-on "watch" block keeps the Windows media session (SMTC) helper running while
// MusicBox is on, even when the Team panel is closed.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, shared, setShared, layout, appHome, home, exec, readTextFile, writeTextFile, window, checking, props, run, closeOverlay, notify } from "herdr";

const MONO = "JetBrains Mono, Menlo, monospace";
const BARS_KEY = "nerds.spectrum";
const HIDDEN_KEY = "nerds.musicbox.hidden";
const FRAME_MS = 40;
const STATUS_MS = 250;
const BAR_COLORS = ["#89b4fa", "#f9e2af", "#f38ba8"];
// Wide: Spotify with art/controls or just bars. Rail: compact cover + play/pause or just bars.
const HEIGHT = { wide: { spotify: 132, bars: 64 }, narrow: { spotify: 96, bars: 60 } };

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

  prefix() { return this.role === "popover" ? "mbp" : "mb"; }

  active() {
    if (this.role === "popover") return Boolean(shared(BARS_KEY));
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

  syncHeight() {
    if (this.role !== "panel") return;
    const root = layout();
    const block = find(root, "musicbox");
    if (!block) return;
    const narrow = (find(root, "sidebar")?.size?.px ?? Infinity) < 160;
    const sizes = narrow ? HEIGHT.narrow : HEIGHT.wide;
    const want = this.liveStatus() ? sizes.spotify : sizes.bars;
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
              cx.notify();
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

  greenBars(maxH, count) {
    const values = Array.isArray(this.bars) && this.bars.length ? this.bars : Array(count).fill(0);
    const shown = Array.from({ length: count }, (_, i) => {
      const idx = Math.min(values.length - 1, Math.round((i / Math.max(1, count - 1)) * (values.length - 1)));
      return values[idx] ?? 0;
    });
    return h_flex().h(maxH).gap(1).items_end()
      .children(shown.map((v) => div().w(2).h(Math.max(1, Math.round((Math.min(100, Math.max(0, v)) / 100) * maxH))).bg("#a6e3a1")));
  }

  meta(status) {
    const title = String(status.title ?? "").trim() || "Spotify";
    const artist = String(status.artist ?? "").trim();
    const album = String(status.album ?? "").trim();
    const state = status.playing ? "Playing" : (String(status.status ?? "").trim() || "Paused");
    const stateColor = status.playing ? "#a6e3a1" : "#f9e2af";
    const tip = `${[title, artist, album].filter(Boolean).join(" — ")} · ${state}`;
    return { title, artist, album, state, stateColor, tip };
  }

  artElement(t, status, size, radius, tip) {
    const base = status.cover
      ? image(status.cover).w(size).h(size).rounded(radius).flex_none()
      : v_flex().w(size).h(size).rounded(radius).bg(t.raised).flex_none()
        .items_center().justify_center().child(svg("mods/nerds-music-panel/boombox.svg").size(Math.round(size * 0.46)));
    return base.id(`${this.prefix()}-open-cover`).cursor_pointer().tooltip(`${tip} · Click to open Spotify`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.sendCommand("open"));
  }

  infoElement(t, status, m, showAlbum) {
    const p = this.prefix();
    return v_flex().id(`${p}-open-info`).min_w(0).gap(1).cursor_pointer().tooltip(`${m.tip} · Click to open Spotify`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.sendCommand("open"))
      .child(div().font_family(MONO).font_bold().text_size(11).text_color(t.foreground).truncate().child(m.title))
      .child(div().font_family(MONO).text_size(9.5).text_color(t.muted).truncate().child(m.artist || m.album || "Spotify"))
      .when(showAlbum && Boolean(m.album) && m.album !== m.artist, (el) =>
        el.child(div().font_family(MONO).text_size(8.5).text_color(t.dim).truncate().child(m.album)));
  }

  progressElement(t, status, stateColor) {
    const p = this.prefix();
    const duration = Number(status.duration) || 0;
    const elapsed = Number(status.position) || 0;
    const extra = status.playing ? Math.max(0, Date.now() - (Number(status.updated) || 0)) : 0;
    const pos = duration > 0 ? Math.min(duration, elapsed + extra) : elapsed + extra;
    const pct = duration > 0 ? Math.min(100, Math.max(0, (pos / duration) * 100)) : 0;
    return h_flex().w_full().items_center().gap(5)
      .child(h_flex().id(`${p}-progress`).relative().flex_1().h(12).items_center().cursor_pointer().tooltip("Click to seek")
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          const width = this.progressWidth;
          if (width > 0 && duration > 0) {
            const ratio = Math.max(0, Math.min(1, (e.local_position?.x ?? 0) / width));
            this.sendCommand(`seek:${Math.round(duration * ratio)}`);
          }
        })
        .on_size_change((size) => { this.progressWidth = size.width; })
        .child(div().w_full().h(3).bg(t.raised).overflow_hidden().child(div().h_full().w(`${pct}%`).bg(stateColor))))
      .child(div().font_family(MONO).text_size(8).text_color(t.dim).flex_none().child(`${fmtTime(pos)} / ${fmtTime(duration)}`));
  }

  controls(t, status, narrow) {
    const ctl = { playPause: true, next: true, prev: true, ...(status.controls ?? {}) };
    const p = this.prefix();
    const button = (id, icon, tip, action, enabled, primary) => {
      const size = narrow ? 20 : primary ? 28 : 24;
      const width = narrow ? 28 : primary ? 34 : 28;
      return h_flex().id(`${p}-${id}`).relative().h(size).w(width).flex_none().items_center().justify_center().cursor_pointer()
        .rounded(3).bg(primary ? t.raised : t.chrome)
        .when(primary, (e) => e.border(1).border_color(t.surface))
        .when(!enabled, (e) => e.opacity(0.35).cursor_default())
        .when(enabled, (e) => e.hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => this.sendCommand(action)))
        .tooltip(tip)
        .child(svg(`mods/nerds-music-panel/${icon}.svg`).size(narrow ? 10 : primary ? 13 : 11).text_color(primary ? t.foreground : t.muted));
    };
    const toggleIcon = status.playing ? "pause" : "play";
    const toggle = button("toggle", toggleIcon, status.playing ? "Pause" : "Play", "toggle", ctl.playPause !== false, true);
    if (narrow) return h_flex().w_full().items_center().justify_center().child(toggle);
    return h_flex().w_full().items_center().justify_center().gap(10)
      .child(button("prev", "prev", "Previous", "prev", ctl.prev !== false, false))
      .child(toggle)
      .child(button("next", "next", "Next", "next", ctl.next !== false, false));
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
        .child(this.greenBars(12, 10))
        .child(div().size(5).bg(m.stateColor))
        .child(div().font_family(MONO).font_bold().text_size(8.5).text_color(m.stateColor).child("SPOTIFY"))));
  }

  renderSpotify(t, status, narrow) {
    const m = this.meta(status);
    const coverSize = narrow ? 28 : 48;
    const art = this.artElement(t, status, coverSize, narrow ? 3 : 4, m.tip);
    if (narrow) {
      return v_flex().id("musicbox-panel").relative().size_full().bg(t.chrome).border_t(1).border_color(t.surface)
        .items_center().justify_center().gap(4).tooltip(m.tip)
        .child(art)
        .child(this.greenBars(10, 6))
        .child(this.controls(t, status, true));
    }
    return v_flex().id("musicbox-panel").size_full().bg(t.chrome).border_t(1).border_color(t.surface).px(10).pt(6).pb(8).gap(5)
      .child(this.renderHeader(t, m))
      .child(h_flex().w_full().gap(8).items_center()
        .child(art)
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(this.infoElement(t, status, m, false))
          .child(this.progressElement(t, status, m.stateColor))))
      .child(this.controls(t, status, false));
  }

  renderPopover() {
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
          .child(this.artElement(t, status, 54, 4, m.tip))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(this.infoElement(t, status, m, true))
            .child(this.progressElement(t, status, m.stateColor))))
        .child(this.controls(t, status, false))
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
    return v_flex().id("musicbox-context").size_full().bg(t.popover).border(1).border_color(t.surface).rounded(6).p(6).gap(2)
      .child(row("mb-ctx-toggle", on ? "Turn MusicBox off" : "Turn MusicBox on",
        on ? "Stop the bars and Spotify controls" : "Start MusicBox", () => {
          setShared(BARS_KEY, !on);
          close();
        }))
      .child(row("mb-ctx-hide", "Hide from status bar", "Bring it back with Ctrl+Shift+M", () => {
        setShared(HIDDEN_KEY, true);
        setShared(BARS_KEY, false);
        close();
        notify({ title: "MusicBox hidden", body: "Press Ctrl+Shift+M to bring it back.", level: "info", timeout: 3500 });
      }));
  }

  render() {
    if (checking()) return div();
    if (this.role === "watch") return div();
    if (this.role === "context") return this.renderContext();
    if (this.role === "popover") return this.renderPopover();
    if (!panelWanted()) return div();
    const t = theme();
    const narrow = (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
    const status = this.liveStatus();
    if (status) return this.renderSpotify(t, status, narrow);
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
