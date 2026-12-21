//! NERDLAB: colour images turned and scaled by `rotate` and `scale` loops or
//! sequences.
//!
//! GPUI transforms only one-colour sprites (an `svg`): its colour sprites carry
//! no transform on any renderer. So an `image` is posed here instead: the
//! picture GPUI would show is taken once from its image cache, then turned
//! (whole-degree steps) and scaled (steps of 1/200) on the CPU with tiny-skia,
//! drawn at the size it is shown (`size`, in logical pixels, times the
//! window's scale) so a step costs little memory. What leaves the box is cut.
//! Give a posed image a width and height. Steps are cached (least recently
//! used go first), and at most a few new ones are made per frame; until a step
//! is made the closest cached one (or the still picture) shows, so a cold
//! start never stalls a frame.

use std::{cell::RefCell, collections::HashMap, rc::Rc, sync::Arc};

use gpui::{App, ImageAssetLoader, ImageId, ImageSource, RenderImage, Resource, Window};
use smallvec::SmallVec;
use tiny_skia::{FilterQuality, Pixmap, PixmapPaint, Transform};

/// Scale steps per unit.
const SCALE_STEPS: f32 = 200.0;
/// Turned pictures kept. At about 120 x 120 device pixels a step is ~56 KB.
const MAX_TURNED: usize = 600;
/// New steps made per frame, at most.
const NEW_PER_FRAME: u32 = 8;

/// A picture to turn: premultiplied RGBA, as tiny-skia draws it.
struct Still {
    pixmap: Pixmap,
}

/// How a picture is posed: turned by `degrees` (clockwise) about `turn_pivot`
/// after being scaled by `scale` about `scale_pivot` (pivots are fractions of
/// its box).
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Pose {
    pub degrees: f32,
    pub turn_pivot: (f32, f32),
    pub scale: (f32, f32),
    pub scale_pivot: (f32, f32),
}

impl Default for Pose {
    fn default() -> Self {
        Self { degrees: 0.0, turn_pivot: (0.5, 0.5), scale: (1.0, 1.0), scale_pivot: (0.5, 0.5) }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
struct Key {
    image: ImageId,
    degrees: i32,
    scale: (i32, i32),
    pivots: [i32; 4],
    size: (u32, u32),
}

#[derive(Default)]
struct Cache {
    stills: HashMap<ImageId, Rc<Still>>,
    turned: HashMap<Key, (Arc<RenderImage>, u64)>,
    uses: u64,
    /// The frame (on the loop clock) new steps were last made in, and how many.
    budget: (u64, u32),
}

thread_local! {
    static CACHE: RefCell<Cache> = RefCell::new(Cache::default());
}

/// `resource` in `pose`, drawn for a box of `size` logical pixels when known.
pub(crate) fn turned(resource: Resource, pose: Pose, size: (Option<f32>, Option<f32>)) -> ImageSource {
    ImageSource::Custom(Arc::new(move |window: &mut Window, cx: &mut App| {
        let still = match window.use_asset::<ImageAssetLoader>(&resource, cx)? {
            Ok(image) => image,
            Err(error) => return Some(Err(error)),
        };
        let scale = window.scale_factor();
        Some(Ok(turn(&still, pose, size, scale).unwrap_or(still)))
    }))
}

fn turn(still: &Arc<RenderImage>, pose: Pose, size: (Option<f32>, Option<f32>), scale: f32) -> Option<Arc<RenderImage>> {
    let degrees = (pose.degrees.round() as i32).rem_euclid(360);
    let steps = |v: f32| (v.clamp(0.0, 8.0) * SCALE_STEPS).round() as i32;
    let scaled = (steps(pose.scale.0), steps(pose.scale.1));
    if degrees == 0 && scaled == (SCALE_STEPS as i32, SCALE_STEPS as i32) {
        return Some(still.clone());
    }
    let milli = |v: f32| (v * 1000.0) as i32;
    let full = still.size(0);
    let (full_w, full_h) = (i32::from(full.width).max(1) as u32, i32::from(full.height).max(1) as u32);
    // The size it's shown at, in device pixels (never above the still picture's).
    let out = match size {
        (Some(w), Some(h)) => (((w * scale).ceil() as u32).clamp(1, full_w), ((h * scale).ceil() as u32).clamp(1, full_h)),
        _ => (full_w, full_h),
    };
    let key = Key {
        image: still.id,
        degrees,
        scale: scaled,
        pivots: [milli(pose.turn_pivot.0), milli(pose.turn_pivot.1), milli(pose.scale_pivot.0), milli(pose.scale_pivot.1)],
        size: out,
    };
    CACHE.with(|cache| {
        let mut cache = cache.borrow_mut();
        cache.uses += 1;
        let uses = cache.uses;
        if let Some((image, used)) = cache.turned.get_mut(&key) {
            *used = uses;
            return Some(image.clone());
        }
        let frame = (crate::materialize::loop_clock_ms() / 16.0) as u64;
        if cache.budget.0 != frame {
            cache.budget = (frame, 0);
        }
        if cache.budget.1 >= NEW_PER_FRAME {
            return closest(&cache, key);
        }
        cache.budget.1 += 1;
        let source = match cache.stills.get(&still.id) {
            Some(source) => source.clone(),
            None => {
                let source = Rc::new(premultiplied(still)?);
                cache.stills.insert(still.id, source.clone());
                source
            }
        };
        let image = Arc::new(draw_turned(&source, key, pose)?);
        if cache.turned.len() >= MAX_TURNED {
            forget_oldest(&mut cache);
        }
        cache.turned.insert(key, (image.clone(), uses));
        Some(image)
    })
}

/// The cached step of the same picture nearest to `key`'s pose (a degree
/// counts as much as a scale step of 1/100).
fn closest(cache: &Cache, key: Key) -> Option<Arc<RenderImage>> {
    cache
        .turned
        .iter()
        .filter(|(k, _)| k.image == key.image && k.pivots == key.pivots && k.size == key.size)
        .min_by_key(|(k, _)| {
            let d = (k.degrees - key.degrees).rem_euclid(360);
            2 * d.min(360 - d) + (k.scale.0 - key.scale.0).abs() + (k.scale.1 - key.scale.1).abs()
        })
        .map(|(_, (image, _))| image.clone())
}

/// Drops the least recently used quarter of the steps.
fn forget_oldest(cache: &mut Cache) {
    let mut uses: Vec<u64> = cache.turned.values().map(|(_, used)| *used).collect();
    uses.sort_unstable();
    let cut = uses[uses.len() / 4];
    cache.turned.retain(|_, (_, used)| *used > cut);
    let live: std::collections::HashSet<ImageId> = cache.turned.keys().map(|k| k.image).collect();
    cache.stills.retain(|id, _| live.contains(id));
}

/// GPUI keeps pictures as straight-alpha BGRA; tiny-skia draws premultiplied RGBA.
fn premultiplied(still: &RenderImage) -> Option<Still> {
    let size = still.size(0);
    let mut pixmap = Pixmap::new(i32::from(size.width) as u32, i32::from(size.height) as u32)?;
    let bytes = still.as_bytes(0)?;
    for (out, px) in pixmap.data_mut().chunks_exact_mut(4).zip(bytes.chunks_exact(4)) {
        let a = px[3] as u32;
        let pre = |c: u8| ((c as u32 * a + 127) / 255) as u8;
        out.copy_from_slice(&[pre(px[2]), pre(px[1]), pre(px[0]), px[3]]);
    }
    Some(Still { pixmap })
}

fn draw_turned(still: &Still, key: Key, pose: Pose) -> Option<RenderImage> {
    let (w, h) = key.size;
    let (wf, hf) = (w as f32, h as f32);
    let mut pixmap = Pixmap::new(w, h)?;
    let (fit_x, fit_y) = (wf / still.pixmap.width() as f32, hf / still.pixmap.height() as f32);
    let (sx, sy) = (key.scale.0 as f32 / SCALE_STEPS, key.scale.1 as f32 / SCALE_STEPS);
    let (spx, spy) = (pose.scale_pivot.0 * wf, pose.scale_pivot.1 * hf);
    let transform = Transform::from_scale(fit_x, fit_y)
        .post_translate(-spx, -spy)
        .post_scale(sx, sy)
        .post_translate(spx, spy)
        .post_rotate_at(key.degrees as f32, pose.turn_pivot.0 * wf, pose.turn_pivot.1 * hf);
    let paint = PixmapPaint { quality: FilterQuality::Bicubic, ..PixmapPaint::default() };
    pixmap.draw_pixmap(0, 0, still.pixmap.as_ref(), &paint, transform, None);
    let mut bytes = pixmap.take();
    for px in bytes.chunks_exact_mut(4) {
        let a = px[3] as u32;
        if a > 0 && a < 255 {
            for c in &mut px[..3] {
                *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
            }
        }
        px.swap(0, 2);
    }
    let buffer = image::ImageBuffer::from_raw(w, h, bytes)?;
    // GPUI keeps an image's scale private, so a turned one's natural size is its
    // pixels: turning is for images given a width and height (as the size shown).
    Some(RenderImage::new(SmallVec::from_const([image::Frame::new(buffer)])))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(w: u32, h: u32, paint: impl Fn(u32, u32) -> [u8; 4]) -> Arc<RenderImage> {
        let mut bytes = Vec::with_capacity((w * h * 4) as usize);
        for y in 0..h {
            for x in 0..w {
                bytes.extend_from_slice(&paint(x, y));
            }
        }
        let buffer = image::ImageBuffer::from_raw(w, h, bytes).unwrap();
        Arc::new(RenderImage::new(SmallVec::from_const([image::Frame::new(buffer)])))
    }

    fn turned_by(degrees: f32, turn_pivot: (f32, f32)) -> Pose {
        Pose { degrees, turn_pivot, ..Pose::default() }
    }

    fn at(image: &RenderImage, x: u32, y: u32) -> [u8; 4] {
        let w = i32::from(image.size(0).width) as u32;
        let i = ((y * w + x) * 4) as usize;
        image.as_bytes(0).unwrap()[i..i + 4].try_into().unwrap()
    }

    #[test]
    fn a_quarter_turn_moves_the_top_edge_to_the_right() {
        // A red bar along the top of a 20 x 20 picture (BGRA).
        let still = picture(20, 20, |_, y| if y < 4 { [0, 0, 255, 255] } else { [0, 0, 0, 0] });
        let turned = turn(&still, turned_by(90.0, (0.5, 0.5)), (None, None), 1.0).unwrap();
        assert_eq!(at(&turned, 18, 10), [0, 0, 255, 255], "the bar is now on the right");
        assert_eq!(at(&turned, 10, 1)[3], 0, "and gone from the top");
        assert_eq!(turned.size(0), still.size(0));
    }

    #[test]
    fn a_turn_about_a_corner_and_a_smaller_box() {
        let still = picture(40, 40, |x, y| if x < 8 && y < 8 { [255, 0, 0, 255] } else { [0, 0, 0, 0] });
        // Shown at 10 x 10 logical pixels on a 2x screen: drawn at 20 x 20.
        let turned = turn(&still, turned_by(180.0, (0.0, 0.0)), (Some(10.0), Some(10.0)), 2.0).unwrap();
        assert_eq!(i32::from(turned.size(0).width), 20);
        // Half a turn about the top-left corner takes the picture off its box.
        assert!((0..20).all(|x| (0..20).all(|y| at(&turned, x, y)[3] == 0)));
    }

    #[test]
    fn a_squash_about_the_bottom_keeps_the_feet_down() {
        // A blue column filling the picture's lower half (BGRA).
        let still = picture(20, 20, |_, y| if y >= 10 { [255, 0, 0, 255] } else { [0, 0, 0, 0] });
        let pose = Pose { scale: (1.0, 0.5), scale_pivot: (0.5, 1.0), ..Pose::default() };
        let squashed = turn(&still, pose, (None, None), 1.0).unwrap();
        assert_eq!(at(&squashed, 10, 18), [255, 0, 0, 255], "the bottom stays");
        assert_eq!(at(&squashed, 10, 13)[3], 0, "the top comes down to y 15");
        assert!(Arc::ptr_eq(&still, &turn(&still, Pose::default(), (None, None), 1.0).unwrap()), "no pose shows the still");
    }

    #[test]
    fn steps_are_cached_and_the_budget_falls_back_to_the_closest() {
        let still = picture(8, 8, |_, _| [10, 20, 30, 255]);
        let a = turn(&still, turned_by(10.0, (0.5, 0.5)), (None, None), 1.0).unwrap();
        assert!(Arc::ptr_eq(&a, &turn(&still, turned_by(10.0, (0.5, 0.5)), (None, None), 1.0).unwrap()));
        // The budget is per 16 ms frame of the clock: retry if one ended in between.
        let fell_back = (0..20).any(|_| {
            CACHE.with(|c| c.borrow_mut().budget = ((crate::materialize::loop_clock_ms() / 16.0) as u64, NEW_PER_FRAME));
            Arc::ptr_eq(&a, &turn(&still, turned_by(12.0, (0.5, 0.5)), (None, None), 1.0).unwrap())
        });
        assert!(fell_back, "over budget, the nearest cached step shows");
    }
}
