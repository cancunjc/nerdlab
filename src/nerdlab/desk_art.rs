//! The picture on NerdLab's Windows notification: the agent's nerd at its desk,
//! as the Nerds office draws it (the cut-out layers of `nerds-agents/cast`,
//! the paper chair and the desk in the space's color), against the office's
//! wall and carpet. Done, it celebrates (arms up, confetti); blocked, it raises
//! its hand under a "!" bubble, as in the office. The layers are the shipped
//! ones (built into the app), so a personal edit of the mod doesn't change it.
//!
//! The geometry copies `castFigure` and `castFurniture` in
//! `defaults/mods/nerds-agents/cutout.js`: keep them in step.

/// What happened to the agent: it picks the pose.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Pose {
    Done,
    Blocked,
}

/// The cast, in `cutout.js` order (its `hash_pick` depends on it).
const CAST: [&str; 20] = [
    "einstein", "clara", "steve", "dex", "bruno", "pina", "dario", "astro", "sam", "herme", "elon", "lana", "memo", "rocio",
    "fer", "tono", "bea", "gus", "nico", "viv",
];
const WOOD: &str = "#C8955E";
const INK: &str = "#2A1A14";

/// The character `cutout.js` gives a desk it hasn't stored one for.
pub fn hash_pick(key: &str) -> &'static str {
    let h = key.encode_utf16().fold(0u32, |h, c| h.wrapping_mul(31).wrapping_add(c as u32));
    CAST[h as usize % CAST.len()]
}

/// Whether `id` is one of the cast.
pub fn is_cast(id: &str) -> bool {
    CAST.contains(&id)
}

/// The laptop logo's color for an agent program (`LOGO` by `duck.js`'s species).
pub fn logo_color(program: &str) -> &'static str {
    let k = program.to_lowercase();
    if k.contains("hermes") {
        "#E8B04A"
    } else if k.contains("claude") {
        "#D97757"
    } else if k.contains("codex") {
        "#5B6CF0"
    } else if k.contains("opencode") {
        "#F2A33A"
    } else if k.contains("antigravity") || k == "agy" {
        "#3186FF"
    } else if k == "omp" || k.contains("oh my pi") {
        "#9B4DFF"
    } else {
        "#E8744F"
    }
}

/// The desk's color for a space's stored color (shared `space.colors`), as
/// `spaceColor` in nerds-agents: the color moved 30% toward the theme's text.
/// Theme color names aren't known here: those get wood.
pub fn desk_color(stored: Option<&str>) -> String {
    let mark = match stored.unwrap_or("") {
        "ansi6" => "#22a99a",
        "ansi3" => "#e3814f",
        "ansi4" => "#5b8def",
        "ansi5" => "#8b7cf6",
        "ansi2" => "#3fae6a",
        "ansi1" => "#d9649a",
        s => s,
    };
    let Some(c) = rgb(mark) else { return WOOD.into() };
    let b = [0xcd, 0xd6, 0xf4];
    hex(std::array::from_fn(|i| (c[i] as f64 + (b[i] as f64 - c[i] as f64) * 0.3).round() as u8))
}

/// The same for the Kawaii pets layout, whose spaces are pastels as they come (`SPACE_MARK_KW` in nerds-agents).
pub fn pastel_desk_color(stored: Option<&str>) -> String {
    match stored.unwrap_or("") {
        "ansi6" => "#8EDCC4".into(),
        "ansi3" => "#FFC8A2".into(),
        "ansi4" => "#A8CCFF".into(),
        "ansi5" => "#CDB8F5".into(),
        "ansi2" => "#B5E8A8".into(),
        "ansi1" => "#FFB3CF".into(),
        s => rgb(s).map_or_else(|| WOOD.into(), |_| s.to_uppercase()),
    }
}

fn rgb(c: &str) -> Option<[u8; 3]> {
    let h = c.strip_prefix('#').filter(|h| h.len() == 6 && h.chars().all(|ch| ch.is_ascii_hexdigit()))?;
    Some(std::array::from_fn(|i| u8::from_str_radix(&h[i * 2..i * 2 + 2], 16).unwrap_or(0)))
}

fn hex(c: [u8; 3]) -> String {
    format!("#{:02X}{:02X}{:02X}", c[0], c[1], c[2])
}

/// `shade` in cutout.js: toward white (k > 0) or black (k < 0).
fn shade(c: &str, k: f32) -> String {
    let Some(v) = rgb(c) else { return c.into() };
    hex(v.map(|v| {
        let v = v as f32;
        (if k > 0.0 { v + (255.0 - v) * k } else { v * (1.0 + k) }).round() as u8
    }))
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// A shipped layer of the cast (`cast/<path>.svg`), as a group of its
/// drawing: all layers share one canvas (viewBox 0 -12 120 116).
fn layer(path: &str) -> Option<String> {
    let want = format!("nerds-agents/cast/{path}.svg");
    let (_, bytes) = crate::mods::DEFAULT_MODS.iter().find(|(p, _)| *p == want)?;
    let text = std::str::from_utf8(bytes).ok()?;
    let start = text.find("<svg")?;
    let open = start + text[start..].find('>')? + 1;
    let close = text.rfind("</svg>")?;
    Some(format!("<g>{}</g>", &text[open..close]))
}

/// The picture as SVG, `size` px square. `desk` is the desk's color, `logo`
/// the laptop logo's, `card` the text on the card taped to the desk (the
/// space, as on the office's desk sheets). None without the shipped layers.
pub fn svg(cast: &str, pose: Pose, desk: &str, logo: &str, card: &str, size: u32) -> Option<String> {
    let id = if is_cast(cast) { cast } else { CAST[0] };
    let mine = |l: &str| layer(&format!("{id}/{l}"));
    let mut s = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -14 128 128" width="{size}" height="{size}"><defs><clipPath id="room"><rect x="-4" y="-14" width="128" height="128" rx="16"/></clipPath></defs>"##
    );
    // The office behind: indigo wall with its lighter band and rail, the skirting, the striped carpet.
    s.push_str(r##"<g clip-path="url(#room)"><rect x="-4" y="-14" width="128" height="128" fill="#3A3F6E"/><rect x="-4" y="40" width="128" height="3" fill="#5A61A0"/><rect x="-4" y="43" width="128" height="17" fill="#454B82"/><rect x="-4" y="60" width="128" height="5" fill="#23264A"/><rect x="-4" y="65" width="128" height="49" fill="#5C4A63"/><rect x="-4" y="65" width="128" height="4" fill="#00000030"/><rect x="-4" y="80" width="128" height="1.6" fill="#00000018"/><rect x="-4" y="98" width="128" height="1.6" fill="#00000018"/>"##);
    s.push_str(&layer("chair")?);
    // The body: arms behind, torso, head. Done, it hops with both arms up.
    let (back, face, front, hop): (Vec<String>, &str, Vec<String>, f32) = match pose {
        Pose::Done => (
            vec![mine("arm-cheer-l")?, format!(r#"<g transform="translate(0 -3)">{}</g>"#, mine("arm-cheer-r")?)],
            "joy",
            vec![],
            -3.0,
        ),
        Pose::Blocked => (vec![format!(r#"<g transform="translate(0 -2)">{}</g>"#, mine("arm-wave")?)], "ask", vec![mine("arm-rest-l")?], 0.0),
    };
    s.push_str(&format!(r#"<g transform="translate(0 {hop})">"#));
    for b in &back {
        s.push_str(b);
    }
    s.push_str(&mine("torso")?);
    s.push_str(&mine(&format!("head-{face}"))?);
    s.push_str("</g>");
    // The open laptop with the program's logo, then the arms in front of it.
    s.push_str(&layer("laptop")?);
    s.push_str(&format!(r#"<circle cx="60" cy="72" r="3.2" fill="{logo}"/>"#));
    for f in &front {
        s.push_str(f);
    }
    // The desk (castFurniture): the top, its lit edge, the front, its shadow line; each piece with the paper's shadow.
    let cut = |x: f32, y: f32, w: f32, h: f32, fill: &str, r: f32| {
        format!(
            r##"<rect x="{}" y="{}" width="{w}" height="{h}" rx="{r}" fill="#00000066"/><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"/>"##,
            x + 0.9,
            y + 1.2
        )
    };
    s.push_str(&cut(3.0, 83.0, 114.0, 8.0, desk, 2.0));
    s.push_str(&format!(r#"<rect x="3" y="83" width="114" height="2.4" rx="2" fill="{}"/>"#, shade(desk, 0.3)));
    s.push_str(&cut(9.0, 91.0, 102.0, 19.0, &shade(desk, -0.22), 0.0));
    s.push_str(r##"<rect x="9" y="91" width="102" height="3" fill="#00000026"/>"##);
    // The card taped to its front, the space written on it in marker (pink while it waits for you, as the office's sheets).
    let paper = if pose == Pose::Blocked { "#F6B3C2" } else { "#FFF1B8" };
    s.push_str(&cut(14.0, 94.0, 92.0, 14.0, paper, 1.0));
    s.push_str(r##"<rect x="12" y="92.5" width="9" height="4" fill="#FFFFFF99"/><rect x="99" y="92.5" width="9" height="4" fill="#FFFFFF99"/>"##);
    let label: String = {
        let up = card.trim().to_uppercase();
        if up.chars().count() > 13 { format!("{}…", up.chars().take(12).collect::<String>()) } else { up }
    };
    if !label.is_empty() {
        s.push_str(&format!(
            r#"<text x="60" y="104.6" text-anchor="middle" font-family="Comic Sans MS, sans-serif" font-weight="bold" font-size="9.5" fill="{INK}">{}</text>"#,
            esc(&label)
        ));
    }
    // Over it all: confetti raining for a finished job, or the "!" bubble of a question.
    match pose {
        Pose::Done => {
            const BITS: [(f32, f32, f32, &str); 14] = [
                (8.0, -6.0, 20.0, "#F9E2AF"), (20.0, 6.0, -30.0, "#F38BA8"), (12.0, 24.0, 45.0, "#A6E3A1"), (26.0, -10.0, 60.0, "#89B4FA"),
                (4.0, 40.0, -15.0, "#CBA6F7"), (34.0, 14.0, 10.0, "#FAB387"), (100.0, 0.0, -40.0, "#94E2D5"), (110.0, 16.0, 25.0, "#F9E2AF"),
                (90.0, -10.0, 70.0, "#F38BA8"), (106.0, 34.0, -55.0, "#89B4FA"), (84.0, 20.0, 15.0, "#A6E3A1"), (114.0, -4.0, 5.0, "#CBA6F7"),
                (56.0, -11.0, 35.0, "#FAB387"), (70.0, -6.0, -20.0, "#94E2D5"),
            ];
            for (x, y, a, c) in BITS {
                s.push_str(&format!(r#"<rect x="{x}" y="{y}" width="3.4" height="5.6" rx="0.8" fill="{c}" transform="rotate({a} {x} {y})"/>"#));
            }
        }
        Pose::Blocked => {
            s.push_str(&layer("bubble")?);
            s.push_str(&layer("bang")?);
        }
    }
    s.push_str("</g></svg>");
    Some(s)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_like_cutout_js() {
        // cutout.js hashPick("p1"): ((112 * 31) + 49) % 20 = 3521 % 20 = 1.
        assert_eq!(hash_pick("p1"), "clara");
        assert_eq!(hash_pick(""), "einstein");
    }

    #[test]
    fn desk_takes_the_space_color() {
        assert_eq!(desk_color(None), WOOD);
        assert_eq!(desk_color(Some("text")), WOOD);
        // #22a99a 30% toward #cdd6f4.
        assert_eq!(desk_color(Some("ansi6")), "#55B7B5");
        assert_eq!(desk_color(Some("#000000")), "#3E4049");
    }

    #[test]
    fn pastel_desks_keep_their_colors() {
        assert_eq!(pastel_desk_color(Some("ansi1")), "#FFB3CF");
        assert_eq!(pastel_desk_color(Some("#a8ccff")), "#A8CCFF");
        assert_eq!(pastel_desk_color(Some("text")), WOOD);
    }

    #[test]
    fn every_character_has_both_poses() {
        for id in CAST {
            for pose in [Pose::Done, Pose::Blocked] {
                let s = svg(id, pose, WOOD, "#D97757", "<b> & co", 64).unwrap_or_else(|| panic!("{id} {pose:?}"));
                assert!(s.contains("&lt;B&gt; &amp; CO"));
            }
        }
    }
}
