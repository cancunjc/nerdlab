//! NerdLab: privacy switches for the upstream services.
//!
//! NerdLab never sends anonymous usage reports to Herdr's telemetry server
//! and never checks or downloads Herdr's updates (which would install the
//! official app over the fork). NerdLab updates itself through its own
//! updater mod (`nerdlab-updater`), which reads the fork's GitHub releases.

/// True: never send reports to telemetry.herdr.dev (not even when built with
/// `HERDR_APP_RELEASE`).
pub fn telemetry_off() -> bool {
    true
}

/// True: never check or download app/core updates from releases.herdr.dev,
/// nor the release notes' images from media.herdr.dev.
pub fn upstream_updates_off() -> bool {
    true
}
