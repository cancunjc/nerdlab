//! Painting the grid: a row's drawing operations, the padding around it and `paint_grid`, moved from terminal.rs as they were.

use super::*;

/// One piece of a row's drawing, in cells from the row's start.
pub(super) enum RowOp {
    Bg { from: usize, to: usize, color: Hsla, selected: bool },
    Sprite { x: usize, text: String, color: Hsla },
    Icon { x: usize, offset: Point<Pixels>, font: FontId, glyph: GlyphId, size: Pixels, color: Hsla },
    Text { x: usize, line: ShapedLine },
    /// An underline in its style and color, a strikethrough in the text's color.
    Decoration { from: usize, to: usize, underline: Option<(vt::Underline, Hsla)>, strike: Option<Hsla> },
}

/// A row's drawing: its backgrounds, merged into runs of one color, then its
/// text in runs of one style (wide characters, sprites and icons on their own),
/// then its underlines and strikethroughs.
pub(super) fn row_ops(row: &[vt::Cell], cell: Size<Pixels>, cursor: Option<usize>, window: &mut Window) -> Vec<RowOp> {
    crate::bench::count(&crate::bench::ROWS);
    // Right-to-left text is drawn in visual order; the cursor follows its cell.
    let settings = crate::settings::get();
    let visual = if settings.terminal_rtl { bidi_row(row) } else { None };
    let (row, cursor) = match &visual {
        Some(BidiRow { cells, map, .. }) => (cells.as_slice(), cursor.and_then(|c| map.iter().position(|&l| l == c))),
        None => (row, cursor),
    };
    let map = visual.as_ref().map(|visual| visual.map.as_slice());
    let ligatures = settings.font_ligatures;
    let mut ops = Vec::new();
    let mut x = 0;
    while x < row.len() {
        let Some(bg) = row[x].painted_bg() else {
            x += 1;
            continue;
        };
        let start = x;
        let selected = row[x].selection_bg.is_some();
        while x < row.len() && row[x].painted_bg() == Some(bg) && row[x].selection_bg.is_some() == selected {
            x += 1;
        }
        ops.push(RowOp::Bg { from: start, to: x, color: hsla(bg), selected });
    }
    let mut x = 0;
    while x < row.len() {
        let start = x;
        let c = &row[start];
        // Consume the first cell before dispatch: every path must make progress,
        // even when a private-use character has no bundled icon glyph.
        x += 1;
        if c.text.is_empty() && c.underline.is_none() && !c.strike {
            continue;
        }
        let color = cell_color(c);
        if crate::sprites::is_sprite(&c.text) {
            ops.push(RowOp::Sprite { x: start, text: c.text.clone(), color });
            continue;
        }
        let mut text_font = cell_font(c.bold, c.italic);
        if let Some(icon) = fallback_icon(&c.text, &text_font, window.text_system()) {
            // Fit missing icons from the bundled font by their outlines:
            // centered, as tall as fits, two cells wide when a space
            // follows (prompts, statuslines, file trees).
            let room = if row.get(x).is_none_or(|d| d.text.trim().is_empty()) { 2.0 } else { 1.0 };
            let (w, h) = (f32::from(cell.width) * room, f32::from(cell.height));
            let (gw, gh) = ((icon.x1 - icon.x0).max(1.0), (icon.y1 - icon.y0).max(1.0));
            // Up to ~1.5 cells of two, so it doesn't touch the next word.
            let scale = (w * if room > 1.0 { 0.75 } else { 0.9 } / gw).min(h * 0.72 / gh);
            // Centered in its own cell; a wider icon starts at the cell
            // and spills into the space after it.
            let cw = f32::from(cell.width);
            let left = ((cw - gw * scale) / 2.0).max(0.0) - icon.x0 * scale;
            let baseline = (h - gh * scale) / 2.0 + icon.y1 * scale;
            let font = window.text_system().resolve_font(&font(crate::settings::SYMBOLS_FONT));
            let size = px(scale * icon.units_per_em);
            ops.push(RowOp::Icon { x: start, offset: point(px(left), px(baseline)), font, glyph: GlyphId(icon.id), size, color });
            continue;
        }
        let fitted_size = fallback_size(c, &text_font, cell.width, window.text_system());
        let mut text = if c.text.is_empty() { " ".to_owned() } else { c.text.clone() };
        let mut positions = vec![(0, px(0.0))];
        // Shape the cursor cell separately, so its plain glyph doesn't cover a ligature.
        if !c.wide && fitted_size.is_none() && cursor != Some(start) {
            while x < row.len() {
                let d = &row[x];
                let same = !d.wide
                    && (!ligatures || d.painted_bg() == c.painted_bg())
                    && d.fg == c.fg
                    && d.bold == c.bold
                    && d.italic == c.italic
                    && d.faint == c.faint
                    && d.underline == c.underline
                    && d.strike == c.strike;
                // Bundled fallback icons are fitted separately from the text run.
                if !same || cursor == Some(x) || (d.text.is_empty() && d.underline.is_none() && !d.strike) || crate::sprites::is_sprite(&d.text) || fallback_icon(&d.text, &text_font, window.text_system()).is_some() || fallback_size(d, &text_font, cell.width, window.text_system()).is_some() {
                    break;
                }
                positions.push((text.len(), cell.width * (x - start) as f32));
                text.push_str(if d.text.is_empty() { " " } else { &d.text });
                x += 1;
            }
        }
        // Right-to-left letters are shaped in reading order (Arabic joining) and each
        // glyph is placed in the cell where its letter shows.
        if map.is_some() && x - start > 1 {
            let order = bidi_shaping_order(row, start..x, map);
            if order.iter().zip(start..x).any(|(a, b)| *a != b) {
                text.clear();
                positions.clear();
                for index in order {
                    positions.push((text.len(), cell.width * (index - start) as f32));
                    text.push_str(if row[index].text.is_empty() { " " } else { &row[index].text });
                }
            }
        }
        if text.trim_matches(' ').is_empty() && c.underline.is_none() && !c.strike {
            continue;
        }
        if ligatures && needs_ligatures(&text, &text_font) {
            text_font.features = ligature_features(true);
        }
        let run = TextRun {
            len: text.len(),
            font: text_font,
            color,
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let width = cell.width * if c.wide { 2.0 } else { (x - start) as f32 };
        let line = window.text_system().shape_line(text.into(), fitted_size.unwrap_or_else(|| px(crate::settings::font_size())), &[run], None)
            .with_cell_positions(&positions, width);
        ops.push(RowOp::Text { x: start, line });
    }
    row_decorations(row, &mut ops);
    ops
}

/// A cell's text color, dimmed when faint.
pub(super) fn cell_color(c: &vt::Cell) -> Hsla {
    hsla(c.fg).opacity(if c.faint { 0.6 } else { 1.0 })
}

/// A row's underlines and strikethroughs, from its cells alone, so sprites,
/// icons and blanks get them too. Neighbours that look the same share one.
pub(super) fn row_decorations(row: &[vt::Cell], ops: &mut Vec<RowOp>) {
    let mut x = 0;
    while x < row.len() {
        let c = &row[x];
        let start = x;
        x += if c.wide { 2 } else { 1 };
        if c.underline.is_none() && !c.strike {
            continue;
        }
        let color = cell_color(c);
        let underline = c.underline.map(|s| (s, c.underline_color.map_or(color, |u| hsla(u).opacity(color.a))));
        let strike = c.strike.then_some(color);
        match ops.last_mut() {
            Some(RowOp::Decoration { to, underline: u, strike: s, .. }) if *to == start && *u == underline && *s == strike => *to = x,
            _ => ops.push(RowOp::Decoration { from: start, to: x, underline, strike }),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum GridEdge {
    Top,
    Bottom,
    Left,
    Right,
}

pub(super) const BAND_CELLS: usize = 4;

pub(super) fn padding_background(frame: &vt::Frame, previous: Option<Option<Rgb>>) -> Option<Option<Rgb>> {
    let (top, rest) = frame.rows.split_first()?;
    if let Some(previous) = previous {
        let (bottom, middle) = rest.split_last().map_or((&[][..], rest), |(row, rest)| (row.as_slice(), rest));
        let perimeter = top.iter().chain(bottom).chain(middle.iter().flat_map(|row| {
            row.first().into_iter().chain(row.last().filter(|_| row.len() > 1))
        }));
        let (matches, total) = perimeter.fold((0, 0), |(matches, total), cell| {
            (matches + usize::from(cell.bg == previous), total + 1)
        });
        // A popup can cover the interior without changing the surrounding surface.
        if matches >= BAND_CELLS && matches * 5 >= total * 4 {
            return Some(previous);
        }
    }

    let cells = || frame.rows.iter().flat_map(|row| row.iter());
    let (mut candidate, mut votes, mut retained, mut total) = (None, 0, 0, 0);
    for cell in cells() {
        total += 1;
        retained += usize::from(Some(cell.bg) == previous);
        if votes == 0 {
            (candidate, votes) = (cell.bg, 1);
        } else if cell.bg == candidate {
            votes += 1;
        } else {
            votes -= 1;
        }
    }
    if retained >= BAND_CELLS && retained * 10 >= total * 7 {
        return previous;
    }
    let matches = cells().filter(|cell| cell.bg == candidate).count();
    (matches >= BAND_CELLS && matches * 5 >= total * 4).then_some(candidate)
}

pub(super) fn padding_edge_band(len: usize, background: impl Fn(usize) -> Option<Rgb>, base: Option<Rgb>) -> Option<Option<Rgb>> {
    let mut band = None;
    let mut previous_accent = false;
    let mut from = 0;
    while from < len {
        let color = background(from);
        let mut end = from + 1;
        while end < len && background(end) == color {
            end += 1;
        }
        let accent = end - from < BAND_CELLS;
        if accent {
            // Gaps in an edge row separate controls, even if the controls share a color.
            if color.is_none() || color == base || previous_accent {
                return None;
            }
        } else if band.is_some_and(|band| band != color) {
            return None;
        } else {
            band = Some(color);
        }
        previous_accent = accent;
        from = end;
    }
    band
}

pub(super) fn padding_runs(frame: &vt::Frame, base: Option<Rgb>, mut paint: impl FnMut(GridEdge, std::ops::Range<usize>, Hsla)) {
    use GridEdge::*;
    let Some(first) = frame.rows.first().filter(|row| !row.is_empty()) else { return };
    let rows = frame.rows.len();
    let cols = first.len();
    let top = padding_edge_band(cols, |x| first[x].bg, base).unwrap_or(base);
    let bottom = padding_edge_band(cols, |x| frame.rows[rows - 1].get(x).and_then(|cell| cell.bg), base).unwrap_or(base);
    if let Some(color) = top {
        paint(Top, 0..cols, hsla(color));
    }
    if let Some(color) = bottom {
        paint(Bottom, 0..cols, hsla(color));
    }
    for (edge, x) in [(Left, 0), (Right, cols - 1)] {
        // A full-width bar also covers the side margins beside its first or last row.
        let start = usize::from(top != base);
        let end = rows.saturating_sub(usize::from(bottom != base)).max(start);
        let side = padding_edge_band(end - start, |y| frame.rows[start + y].get(x).and_then(|cell| cell.bg), base).unwrap_or(base);
        if let Some(color) = top.filter(|_| start > 0) {
            paint(edge, 0..start, hsla(color));
        }
        if let Some(color) = side.filter(|_| start < end) {
            paint(edge, start..end, hsla(color));
        }
        if let Some(color) = bottom.filter(|_| end < rows) {
            paint(edge, end..rows, hsla(color));
        }
    }
}

pub(super) fn paint_size_hatch(pane: Bounds<Pixels>, content: Bounds<Pixels>, window: &mut Window) {
    let border = crate::settings::color("border");
    let hatch = |bounds: Bounds<Pixels>, window: &mut Window| {
        let mut path = PathBuilder::stroke(px(0.75));
        let mut x = bounds.left() - bounds.size.height;
        // Keep the diagonal phase constant across both clipped strips.
        x -= px(f32::from(x + bounds.bottom() - pane.left() - pane.top()).rem_euclid(10.0));
        while x < bounds.right() {
            path.move_to(point(x, bounds.bottom()));
            path.line_to(point(x + bounds.size.height, bounds.top()));
            x += px(10.0);
        }
        if let Ok(path) = path.build() {
            window.with_content_mask(Some(ContentMask { bounds }), |window| {
                window.paint_path(path, border.opacity(0.42));
            });
        }
    };
    if content.right() < pane.right() {
        let unused = Bounds::from_corners(point(content.right(), pane.top()), point(pane.right(), content.bottom()));
        hatch(unused, window);
        window.paint_quad(fill(Bounds::new(unused.origin, size(px(1.0), unused.size.height)), border));
    }
    if content.bottom() < pane.bottom() {
        let unused = Bounds::from_corners(point(pane.left(), content.bottom()), pane.bottom_right());
        hatch(unused, window);
        let edge_width = (content.size.width + px(1.0)).min(unused.size.width);
        window.paint_quad(fill(Bounds::new(unused.origin, size(edge_width, px(1.0))), border));
    }
}

pub(super) fn paint_grid(bounds: Bounds<Pixels>, grid: &Rc<RefCell<Grid>>, focused: bool, frame: Option<vt::Frame>, window: &mut Window, cx: &mut App) {
    #[derive(PartialEq)]
    enum ImageLayer {
        BelowBackground,
        BelowText,
        AboveText,
    }

    crate::bench::count(&crate::bench::GRID);
    let mut g = grid.borrow_mut();
    let cell = g.cell;
    let metrics = cell_metrics(window);
    let (pad_x, pad_y) = pad();
    // Rows rarely fill the height exactly: split what's left above and below.
    let spare = (f32::from(bounds.size.height) - 2.0 * pad_y - f32::from(cell.height) * g.vt.rows as f32).max(0.0);
    let scale = window.scale_factor();
    let frame = frame.unwrap_or_else(|| g.vt.frame());
    let padding = g.padding.as_ref().filter(|_| frame.alt_screen).map(|padding| padding.choice.flatten());
    let snap = |v: Pixels| px((f32::from(v) * scale).round() / scale);
    let origin = bounds.origin + point(px(pad_x), px(pad_y + (spare / 2.0).floor()));
    let origin = point(snap(origin.x), snap(origin.y));
    g.origin = origin;
    let placements = g.vt.placements();
    let mut images = Vec::new();
    let mut keep = std::collections::HashSet::new();
    for p in &placements {
        let key = (p.image, p.generation, p.source);
        keep.insert(key);
        if !g.images.contains_key(&key)
            && let Some((w, h, bgra)) = g.vt.image_bgra(p.image, p.source)
            && let Some(buf) = image::RgbaImage::from_raw(w, h, bgra)
        {
            g.images.insert(key, Arc::new(RenderImage::new(smallvec::smallvec![image::Frame::new(buf)])));
        }
        if let Some(img) = g.images.get(&key) {
            let [x, y, width, height] = p.pixel_geometry(f32::from(cell.width), f32::from(cell.height), scale);
            let pos = origin + point(px(x), px(y));
            // Placeholder runs contain no text and keep their fixed layer.
            let layer = if p.cell_pixels.is_some() || p.z >= 0 {
                ImageLayer::AboveText
            } else if p.z < i32::MIN / 2 {
                ImageLayer::BelowBackground
            } else {
                ImageLayer::BelowText
            };
            images.push((layer, Bounds::new(pos, size(px(width), px(height))), img.clone()));
        }
    }
    g.images.retain(|k, _| keep.contains(k));
    let link_spans = g.link_spans.clone();
    let marked = g.marked.clone();
    drop(g);

    window.paint_quad(fill(bounds, hsla(frame.bg).opacity(crate::settings::get().terminal_opacity)));
    let at = |x: usize, y: usize| origin + point(cell.width * x as f32, cell.height * y as f32);
    // Edges round to device pixels, so cells side by side meet without seams.
    let snap_box = |b: Bounds<Pixels>| {
        let (x0, x1) = (snap(b.origin.x), snap(b.origin.x + b.size.width));
        let (y0, y1) = (snap(b.origin.y), snap(b.origin.y + b.size.height));
        Bounds::new(point(x0, y0), size(x1 - x0, y1 - y0))
    };
    let paint_images = |layer: ImageLayer, window: &mut Window| {
        for (image_layer, b, img) in &images {
            if *image_layer == layer {
                let _ = window.paint_image(*b, *b, Corners::default(), img.clone(), 0, false);
            }
        }
    };
    paint_images(ImageLayer::BelowBackground, window);
    if let Some(padding_base) = padding {
        // Match the base quad at the pane edges and the cell quads at the grid edges.
        let snap_outer = |v: Pixels| {
            let device = f32::from(v) * scale;
            px((device.abs() - 0.5).ceil().copysign(device) / scale)
        };
        let pane = Bounds::from_corners(
            point(snap_outer(bounds.left()), snap_outer(bounds.top())),
            point(snap_outer(bounds.right()), snap_outer(bounds.bottom())),
        );
        let cols = frame.rows.first().map_or(0, |row| row.len());
        let grid_end = at(cols, frame.rows.len());
        let (left, right, top, bottom) = (pane.left(), pane.right(), pane.top(), pane.bottom());
        padding_runs(&frame, padding_base, |edge, run, color| {
            let (start, end) = (run.start, run.end);
            let (a, b) = match edge {
                GridEdge::Top | GridEdge::Bottom => {
                    let x0 = if start == 0 { left } else { at(start, 0).x };
                    let x1 = if end == cols { right } else { at(end, 0).x };
                    let (y0, y1) = if edge == GridEdge::Top { (top, origin.y) } else { (grid_end.y, bottom) };
                    (point(x0, y0), point(x1, y1))
                }
                GridEdge::Left => (point(left, at(0, start).y), point(origin.x, at(0, end).y)),
                GridEdge::Right => (point(grid_end.x, at(0, start).y), point(right, at(0, end).y)),
            };
            if a.x < b.x && a.y < b.y {
                let b = snap_box(Bounds::from_corners(a, b)).intersect(&pane);
                window.paint_quad(fill(b, color));
            }
        });
    }

    // Each row's drawing is built once and painted again while the row is the
    // same (`Vt::frame` keeps a row libghostty didn't change): an agent's spinner
    // line rebuilds one row, not the whole screen.
    let settings = crate::settings::get();
    let ligatures = settings.font_ligatures;
    let cursor = frame.cursor_cell.filter(|_| ligatures);
    // The whole cell font and the bold weight, so a weight change redraws kept rows too.
    let with = (crate::settings::font_size().to_bits(), cell, cell_font(false, false), settings.font_weight_bold, crate::settings::fonts_added(), ligatures, settings.terminal_rtl);
    // When every row changed (output scrolling), nothing is kept: the next
    // frame would find none of them the same.
    let mut painted = std::mem::take(&mut grid.borrow_mut().painted);
    if grid.borrow().painted_with != with || frame.all {
        painted.clear();
    }
    painted.truncate(frame.rows.len());
    for (y, row) in frame.rows.iter().enumerate() {
        let column = cursor.filter(|(_, cy)| *cy as usize == y).map(|(x, _)| x as usize);
        if frame.all || painted.get(y).is_none_or(|(r, _, c)| !Rc::ptr_eq(r, row) || *c != column) {
            let ops = row_ops(row, cell, column, window);
            if y < painted.len() {
                painted[y] = (row.clone(), ops, column);
            } else {
                painted.push((row.clone(), ops, column));
            }
        }
    }

    let mut selection = Vec::new();
    for (y, (_, ops, _)) in painted.iter().enumerate() {
        for op in ops {
            if let RowOp::Bg { from, to, color, selected } = op {
                let b = Bounds::new(at(*from, y), size(cell.width * (to - from) as f32, cell.height));
                let quad = fill(snap_box(b), *color);
                if *selected {
                    selection.push(quad);
                } else {
                    window.paint_quad(quad);
                }
            }
        }
    }
    paint_images(ImageLayer::BelowText, window);

    // Keep selection and search highlights visible over negative-z images.
    for quad in selection {
        window.paint_quad(quad);
    }
    // Cells and columns in the frame are logical; a right-to-left row shows them reordered.
    let visual_row = |y: usize| {
        if settings.terminal_rtl { frame.rows.get(y).and_then(|row| bidi_row(row)) } else { None }
    };
    let visual_column = |x: u16, y: u16| visual_row(y as usize).and_then(|visual| visual.map.iter().position(|&l| l == x as usize)).unwrap_or(x as usize);
    for selected in [false, true] {
        for span in frame.search_spans.iter().filter(|span| span.selected == selected) {
            let y = span.row as usize;
            let Some(row) = frame.rows.get(y) else { continue };
            let start = span.start as usize;
            let end = (span.end as usize + 1).min(row.len());
            if start >= end {
                continue;
            }
            let opacity = if selected { 0.55 } else { 0.28 };
            let highlight = crate::settings::color("accent").opacity(opacity);
            let runs = visual_row(y).map(|visual| bidi_visual_runs(&visual.map, start, end - 1));
            for &(from, to) in runs.as_deref().unwrap_or(&[(start, end - 1)]) {
                let b = Bounds::new(at(from, y), size(cell.width * (to + 1 - from) as f32, cell.height));
                window.paint_quad(fill(snap_box(b), highlight));
            }
        }
    }
    for (y, (_, ops, _)) in painted.iter().enumerate() {
        for op in ops {
            match op {
                RowOp::Bg { .. } => {}
                RowOp::Sprite { x, text, color } => crate::sprites::paint(text, Bounds::new(at(*x, y), cell), *color, window),
                RowOp::Icon { x, offset, font, glyph, size, color } => {
                    let _ = window.paint_glyph(at(*x, y) + *offset, *font, *glyph, *size, *color);
                }
                RowOp::Text { x, line } => {
                    paint_cell_text(line, at(*x, y), metrics, window, cx);
                }
                RowOp::Decoration { from, to, underline, strike } => {
                    let width = cell.width * (to - from) as f32;
                    let line = |offset: Pixels, thickness: Pixels| snap_box(Bounds::new(at(*from, y) + point(px(0.0), offset), size(width, thickness)));
                    let (top, thick) = (metrics.underline, metrics.underline_thickness);
                    match *underline {
                        None => {}
                        Some((vt::Underline::Single, color)) => window.paint_quad(fill(line(top, thick), color)),
                        Some((vt::Underline::Double, color)) => {
                            // A line above and a line below where the single one is, as Ghostty draws it.
                            let top = top.min(cell.height - thick * 2.0);
                            window.paint_quad(fill(line(top - thick, thick), color));
                            window.paint_quad(fill(line(top + thick, thick), color));
                        }
                        Some((vt::Underline::Curly, color)) => {
                            // GPUI's wave is three thicknesses tall, around its middle.
                            let offset = (top - thick).min(cell.height - thick * 3.0);
                            let style = UnderlineStyle { thickness: thick, color: Some(color), wavy: true };
                            window.paint_underline(at(*from, y) + point(px(0.0), offset), width, &style);
                        }
                        Some((vt::Underline::Dotted, color)) => {
                            // Dots wider than the line and about a dot apart, at least one a cell, as Ghostty draws them.
                            let (width, radius) = (f32::from(cell.width) * scale, std::f32::consts::FRAC_1_SQRT_2 * f32::from(thick) * scale);
                            let count = (width / (4.0 * radius)).ceil().min((width / (3.0 * radius)).floor()).min((width / (2.0 * radius + 1.0)).floor()).max(1.0);
                            let (step, dot) = (cell.width / count, px(2.0 * radius / scale));
                            let offset = (top + (thick - dot) / 2.0).min(cell.height - dot);
                            for i in 0..(to - from) * count as usize {
                                let b = Bounds::new(at(*from, y) + point(step * (i as f32 + 0.5) - dot / 2.0, offset), size(dot, dot));
                                window.paint_quad(fill(b, color).corner_radii(dot / 2.0));
                            }
                        }
                        Some((vt::Underline::Dashed, color)) => {
                            // In every cell a dash, a gap, and the start of the next dash, as Ghostty draws it.
                            let width = f32::from(cell.width) * scale;
                            let dash = (width / 3.0).floor() + 1.0;
                            for x in *from..*to {
                                for (start, len) in [(0.0, dash.min(width)), (2.0 * dash, (width - 2.0 * dash).max(0.0))] {
                                    let b = Bounds::new(at(x, y) + point(px(start / scale), top), size(px(len / scale), thick));
                                    window.paint_quad(fill(snap_box(b), color));
                                }
                            }
                        }
                    }
                    if let Some(color) = *strike {
                        window.paint_quad(fill(line(metrics.strike, metrics.strike_thickness), color));
                    }
                }
            }
        }
    }
    {
        let mut g = grid.borrow_mut();
        (g.painted, g.painted_with) = (painted, with);
    }

    for &(y, x0, x1) in &link_spans {
        let Some(row) = frame.rows.get(y as usize) else { continue };
        let color = row.get(x0 as usize).map_or(hsla(vt::theme().fg), |c| hsla(c.fg));
        let (x0, x1) = (x0 as usize, (x1 as usize + 1).min(row.len()));
        if x0 >= x1 {
            continue;
        }
        let runs = visual_row(y as usize).map(|visual| bidi_visual_runs(&visual.map, x0, x1 - 1));
        for &(from, to) in runs.as_deref().unwrap_or(&[(x0, x1 - 1)]) {
            let line = Bounds::new(at(from, y as usize) + point(px(0.0), metrics.underline), size(cell.width * (to + 1 - from) as f32, metrics.underline_thickness));
            window.paint_quad(fill(snap_box(line), color));
        }
    }

    paint_images(ImageLayer::AboveText, window);

    if let Some(cur) = frame.cursor {
        let (x, y) = (cur.x as usize, cur.y as usize);
        // The cursor stays on its logical cell, wherever that shows.
        let shown = visual_row(y);
        let (x, row) = match &shown {
            Some(BidiRow { cells, map, .. }) => (map.iter().position(|&l| l == x).unwrap_or(x), Some(cells.as_slice())),
            None => (x, frame.rows.get(y).map(|r| r.as_slice())),
        };
        let wide = row.and_then(|r| r.get(x)).is_some_and(|c| c.wide);
        let w = cell.width * if wide { 2.0 } else { 1.0 };
        let color = hsla(cur.color);
        let p = at(x, y);
        match (focused, cur.shape) {
            (true, CursorShape::Block) => {
                window.paint_quad(fill(snap_box(Bounds::new(p, size(w, cell.height))), color));
                if let Some(c) = row.and_then(|r| r.get(x)).filter(|c| !c.text.is_empty()) {
                    let run = TextRun {
                        len: c.text.len(),
                        font: cell_font(c.bold, c.italic),
                        color: hsla(frame.bg),
                        background_color: None,
                        underline: None,
                        strikethrough: None,
                    };
                    let line = window.text_system().shape_line(c.text.clone().into(), px(crate::settings::font_size()), &[run], None);
                    paint_cell_text(&line, p, metrics, window, cx);
                }
            }
            (true, CursorShape::Bar) => window.paint_quad(fill(snap_box(Bounds::new(p, size(px(2.0), cell.height))), color)),
            (true, CursorShape::Underline) => window.paint_quad(fill(
                snap_box(Bounds::new(p + point(px(0.0), cell.height - px(2.0)), size(w, px(2.0)))),
                color,
            )),
            _ => window.paint_quad(outline(snap_box(Bounds::new(p, size(w, cell.height))), color, BorderStyle::Solid)),
        }
    }
    // What an input method is composing, at the cursor (hidden or not):
    // underlined, on the terminal's background so the cells under it don't
    // show through.
    if let (Some((cx_, cy_)), Some(text)) = (frame.cursor_cell, marked.filter(|t| !t.is_empty())) {
        let p = at(visual_column(cx_, cy_), cy_ as usize);
        let fg = hsla(vt::theme().fg);
        let run = TextRun {
            len: text.len(),
            font: cell_font(false, false),
            color: fg,
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let line = window.text_system().shape_line(text.into(), px(crate::settings::font_size()), &[run], None);
        window.paint_quad(fill(snap_box(Bounds::new(p, size(line.width, cell.height))), hsla(frame.bg)));
        paint_cell_text(&line, p, metrics, window, cx);
        let underline = Bounds::new(p + point(px(0.0), metrics.underline), size(line.width, metrics.underline_thickness));
        window.paint_quad(fill(snap_box(underline), fg));
    }
    {
        let mut g = grid.borrow_mut();
        g.cursor_at = frame.cursor_cell.map(|(x, y)| Bounds::new(at(visual_column(x, y), y as usize), cell));
        // As in Herdr, hide on the alternate screen and below five columns.
        g.thumb = None;
        g.track = None;
        let sb = g.vt.scrollbar();
        let track = f32::from(cell.height) * f32::from(g.vt.rows);
        if crate::settings::get().pane_scrollbars
            && !g.vt.alt_screen()
            && g.vt.cols > 4
            && let Some((top, len)) = scrollbar_thumb(sb.total, sb.offset, sb.len, track, f32::from(cell.height))
        {
            let lane = scrollbar_lane(bounds, origin, cell.width * f32::from(g.vt.cols), px(track));
            let w = px(4.0);
            let x = lane.origin.x + lane.size.width - w - px(2.0);
            let color = crate::settings::color("muted");
            let rail = Bounds::new(point(x + w / 2.0 - px(0.5), origin.y), size(px(1.0), px(track)));
            window.paint_quad(fill(snap_box(rail), color.opacity(0.35)));
            let thumb = Bounds::new(point(x, origin.y + px(top)), size(w, px(len)));
            window.paint_quad(fill(snap_box(thumb), color).corner_radii(w / 2.0));
            g.thumb = Some(Bounds::new(point(lane.origin.x, thumb.origin.y), size(lane.size.width, thumb.size.height)));
            g.track = Some(lane);
        }
    }
}
