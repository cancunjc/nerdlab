//! NERDLAB: the side panel (Files, Changes, Git) slides in and out. While it
//! moves it floats over its row, outside the split, so the terminals beside it
//! change size once: when the panel has arrived, or as it starts to leave. It
//! is drawn at the display's rate meanwhile; nothing else moves any faster.

use super::*;
use crate::nerdlab::motion::Motion;

/// The layout node that slides.
pub(super) const PANEL: &str = "panel";
const SLIDE: Duration = Duration::from_millis(150);

/// Where the panel is headed: 1 fully in, 0 gone.
#[derive(Clone, Copy, Debug)]
pub(super) struct Slide {
    from: f32,
    to: f32,
    start: Instant,
}

impl Slide {
    /// How far in the panel is at `now`, moving steadily.
    fn at(&self, now: Instant) -> f32 {
        let moved = now.saturating_duration_since(self.start).as_secs_f32() / SLIDE.as_secs_f32();
        if self.to > self.from { (self.from + moved).min(self.to) } else { (self.from - moved).max(self.to) }
    }

    pub(super) fn done(&self, now: Instant) -> bool {
        self.at(now) == self.to
    }

    /// Where it is drawn: soft at both ends and the same both ways, so turning
    /// back midway doesn't jump.
    fn shown(&self, now: Instant) -> f32 {
        let x = self.at(now);
        x * x * (3.0 - 2.0 * x)
    }
}

/// The panel's width, when `child` of `row` is the panel and can slide.
pub(super) fn width(row: Axis, child: &Node) -> Option<f32> {
    let Some(Span::Px { px }) = child.size else { return None };
    (row == Axis::Row && child.id == PANEL).then(|| px.max(child.min.unwrap_or(0.0)).min(child.max.unwrap_or(f32::MAX)))
}

impl AppWindow {
    /// The panel was just shown or hidden: slide it, from where it is when it
    /// was already moving. With everything still it just appears or goes.
    pub(super) fn slide_panel(&mut self, opening: bool, cx: &App) {
        if settings::get().motion == Motion::Still {
            self.slide = None;
            return;
        }
        let now = cx.background_executor().now();
        let from = self.slide.map_or(if opening { 0.0 } else { 1.0 }, |s| s.at(now));
        self.slide = Some(Slide { from, to: if opening { 1.0 } else { 0.0 }, start: now });
    }

    /// The moving panel: a point of no width where it sits in the row, with the
    /// panel hanging off it toward the row's edge.
    pub(super) fn sliding_panel(&self, body: AnyElement, width: f32, first: bool, cx: &App) -> Div {
        let shown = self.slide.map_or(1.0, |s| s.shown(cx.background_executor().now()));
        let width = settings::z(width);
        let out = width * (shown - 1.0);
        let panel = div().absolute().top_0().bottom_0().w(width).flex().occlude().bg(c("chrome"))
            .map(|d| if first { d.left(out) } else { d.right(out) })
            .child(body);
        div().relative().flex_none().w(px(0.0)).h_full().child(panel)
    }
}
