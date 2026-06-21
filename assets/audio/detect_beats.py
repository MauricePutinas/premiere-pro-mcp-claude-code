"""
Beat / onset detector for the Premiere MCP. Decodes any audio with ffmpeg, then
does numpy spectral-flux onset detection + adaptive peak picking + BPM estimate.
No librosa/scipy needed.

Usage:  python detect_beats.py "<audio>" [sensitivity 0..1] [outJson]
Prints JSON: { ok, bpm, durationSec, beatCount, beats:[sec,...], strength:[0..1,...] }
"""
import json
import subprocess
import sys
import numpy as np

SR = 22050
HOP = 512
WIN = 1024


def decode(path):
    p = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
        capture_output=True,
    )
    if p.returncode != 0:
        raise RuntimeError("ffmpeg decode failed: " + p.stderr.decode("utf-8", "ignore")[:300])
    x = np.frombuffer(p.stdout, dtype="<i2").astype(np.float32) / 32768.0
    return x


def onset_envelope(x):
    win = np.hanning(WIN).astype(np.float32)
    n = 1 + max(0, (len(x) - WIN) // HOP)
    flux = np.zeros(n, dtype=np.float32)
    prev = np.zeros(WIN // 2 + 1, dtype=np.float32)
    for i in range(n):
        frame = x[i * HOP : i * HOP + WIN]
        if len(frame) < WIN:
            frame = np.pad(frame, (0, WIN - len(frame)))
        mag = np.abs(np.fft.rfft(frame * win))
        diff = mag - prev
        diff[diff < 0] = 0.0
        flux[i] = diff.sum()
        prev = mag
    # smooth + normalize
    if flux.max() > 0:
        flux = flux / flux.max()
    k = np.ones(3, dtype=np.float32) / 3.0
    flux = np.convolve(flux, k, mode="same")
    return flux


def pick_peaks(env, sensitivity):
    # adaptive threshold = local mean over a window + delta
    w = 16
    delta = float(np.interp(sensitivity, [0, 1], [0.18, 0.04]))
    local = np.convolve(env, np.ones(w) / w, mode="same")
    thr = local + delta
    peaks = []
    min_gap = int(0.12 * SR / HOP)  # >= 120 ms apart
    last = -10_000
    for i in range(1, len(env) - 1):
        if env[i] > thr[i] and env[i] >= env[i - 1] and env[i] > env[i + 1] and (i - last) >= min_gap:
            peaks.append(i)
            last = i
    return peaks


def estimate_bpm(env):
    e = env - env.mean()
    ac = np.correlate(e, e, mode="full")[len(e) - 1 :]
    lag_min = int(60.0 / 180 * SR / HOP)  # 180 BPM
    lag_max = int(60.0 / 60 * SR / HOP)   # 60 BPM
    if lag_max >= len(ac):
        return None
    seg = ac[lag_min:lag_max]
    if len(seg) == 0 or seg.max() <= 0:
        return None
    lag = lag_min + int(np.argmax(seg))
    bpm = 60.0 * SR / HOP / lag
    return round(float(bpm), 1)


def main():
    path = sys.argv[1]
    sens = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
    out = sys.argv[3] if len(sys.argv) > 3 else None
    x = decode(path)
    dur = len(x) / SR
    env = onset_envelope(x)
    peaks = pick_peaks(env, sens)
    beats = [round(p * HOP / SR, 3) for p in peaks]
    strength = [round(float(env[p]), 3) for p in peaks]
    result = {
        "ok": True,
        "bpm": estimate_bpm(env),
        "durationSec": round(dur, 3),
        "beatCount": len(beats),
        "beats": beats,
        "strength": strength,
    }
    s = json.dumps(result)
    if out:
        with open(out, "w") as f:
            f.write(s)
    print(s)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        sys.exit(1)
