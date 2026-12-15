"""Spectrum bars of what Windows is playing, for the Nerds status bar.

`spectrum.py check` prints {"ok": true} when it can run, else {"ok": false, "error": ...}.
`spectrum.py run <bars.json> <deadline>` listens to the default output device (WASAPI loopback),
writes BARS levels (0-100, bass to treble) to bars.json about 30 times a second, and exits once
the deadline file holds a time (ms since 1970) in the past: the mod keeps pushing it forward
while the bars are on, so turning them off or closing the app ends this process.
"""
import json
import os
import sys
import threading
import time

BARS = 24
FFT = 2048
FPS = 30
LOW_HZ, HIGH_HZ = 40, 16000
FLOOR_DB = -60.0
FALL = 0.82


def fail(message, code=2):
    print(json.dumps({"ok": False, "error": message}), flush=True)
    sys.exit(code)


def load():
    if sys.platform != "win32":
        fail("The spectrum listens to Windows audio, so it only runs on Windows.")
    try:
        import numpy
        import pyaudiowpatch
    except ImportError as e:
        fail(f"Missing Python package {e.name}: run  python -m pip install pyaudiowpatch numpy")
    return numpy, pyaudiowpatch


def loopback_device(pa, audio):
    speakers = audio.get_device_info_by_index(audio.get_host_api_info_by_type(pa.paWASAPI)["defaultOutputDevice"])
    if speakers.get("isLoopbackDevice"):
        return speakers
    for device in audio.get_loopback_device_info_generator():
        if speakers["name"] in device["name"]:
            return device
    fail(f"No loopback device for {speakers['name']}.")


def deadline_passed(path):
    try:
        with open(path, encoding="utf-8") as f:
            return int(f.read().strip() or 0) / 1000 < time.time()
    except (OSError, ValueError):
        return True


def write_bars(path, bars):
    tmp = f"{path}.tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(json.dumps(bars))
        os.replace(tmp, path)
    except OSError:
        pass  # the app was reading it: the next frame tries again


def run(out, deadline):
    np, pa = load()
    audio = pa.PyAudio()
    device = loopback_device(pa, audio)
    rate, channels = int(device["defaultSampleRate"]), max(1, int(device["maxInputChannels"]))
    samples = np.zeros(FFT, dtype=np.float32)
    lock = threading.Lock()
    last_audio = [0.0]

    # Loopback sends nothing while Windows is silent, so a blocking read would hang: take what arrives.
    def on_audio(data, frames, _info, _status):
        mono = np.frombuffer(data, dtype=np.float32).reshape(-1, channels).mean(axis=1)
        n = min(len(mono), FFT)
        with lock:
            samples[:] = np.roll(samples, -n)
            samples[-n:] = mono[-n:]
        last_audio[0] = time.time()
        return (None, pa.paContinue)

    stream = audio.open(format=pa.paFloat32, channels=channels, rate=rate, input=True,
                        input_device_index=device["index"], frames_per_buffer=512, stream_callback=on_audio)
    window = np.hanning(FFT).astype(np.float32)
    scale = window.sum() / 2
    freqs = np.fft.rfftfreq(FFT, 1 / rate)
    edges = np.geomspace(LOW_HZ, min(HIGH_HZ, rate / 2), BARS + 1)
    bands = [np.where((freqs >= lo) & (freqs < hi))[0] for lo, hi in zip(edges[:-1], edges[1:])]
    # The lowest bands are narrower than one FFT bin: give each at least its nearest bin.
    bands = [b if len(b) else np.array([int(np.argmin(np.abs(freqs - lo)))]) for b, lo in zip(bands, edges[:-1])]
    levels = np.zeros(BARS)
    checked = 0.0
    try:
        while True:
            now = time.time()
            if now - checked > 0.5:
                checked = now
                if deadline_passed(deadline):
                    break
            if now - last_audio[0] > 0.25:
                fresh = np.zeros(BARS)
            else:
                with lock:
                    spectrum = np.abs(np.fft.rfft(samples * window)) / scale
                peaks = np.array([spectrum[b].max() for b in bands])
                db = 20 * np.log10(np.maximum(peaks, 1e-9))
                fresh = np.clip((db - FLOOR_DB) / -FLOOR_DB, 0, 1)
            levels = np.maximum(fresh, levels * FALL)
            write_bars(out, [int(round(v * 100)) for v in levels])
            time.sleep(1 / FPS)
    finally:
        write_bars(out, [0] * BARS)
        stream.stop_stream()
        stream.close()
        audio.terminate()


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "check":
        load()
        print(json.dumps({"ok": True}), flush=True)
    elif len(sys.argv) == 4 and sys.argv[1] == "run":
        run(sys.argv[2], sys.argv[3])
    else:
        fail("usage: spectrum.py check | run <bars.json> <deadline>", 1)
