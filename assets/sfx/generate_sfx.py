"""
Generate a royalty-free cinematic SFX kit (synthesized, no samples) for the
Premiere MCP intro director. Outputs 48k stereo 16-bit WAVs:
  whoosh.wav  riser.wav  impact.wav  sub_drop.wav  ambience.wav
Run:  python generate_sfx.py
"""
import os
import wave
import numpy as np

SR = 48000
OUT = os.path.dirname(os.path.abspath(__file__))
rng = np.random.default_rng(7)


def write_wav(name, stereo):
    stereo = np.clip(stereo, -1.0, 1.0)
    data = (stereo * 32767.0).astype("<i2")
    path = os.path.join(OUT, name)
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
    print(f"  {name}  {len(stereo)/SR:.2f}s")


def t(dur):
    return np.linspace(0, dur, int(SR * dur), endpoint=False)


def lowpass(x, cutoff):
    # one-pole low-pass
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


def highpass(x, cutoff):
    return x - lowpass(x, cutoff)


def norm(x, peak=0.9):
    m = np.max(np.abs(x)) + 1e-9
    return x / m * peak


def stereo(l, r):
    n = max(len(l), len(r))
    l = np.pad(l, (0, n - len(l)))
    r = np.pad(r, (0, n - len(r)))
    return np.stack([l, r], axis=1)


def reverb_tail(x, decay=0.35, n=6, spread=0.035):
    y = x.copy()
    for i in range(1, n + 1):
        d = int(SR * spread * i)
        if d < len(x):
            y[d:] += x[: len(x) - d] * (decay ** i)
    return y


# ---------------- WHOOSH ----------------
def make_whoosh(dur=0.9):
    n = int(SR * dur)
    noise = rng.standard_normal(n)
    env = np.sin(np.pi * np.linspace(0, 1, n)) ** 1.6  # swell in/out
    cutoff = np.linspace(600, 6000, n)  # opening filter -> brightness sweep
    lp = lowpass(noise, 3000)
    hp = highpass(noise, 800)
    body = lp * np.linspace(1, 0.2, n) + hp * np.linspace(0.2, 1, n)
    sig = body * env
    # stereo motion L->R
    panL = np.linspace(1.0, 0.2, n)
    panR = np.linspace(0.2, 1.0, n)
    l = norm(sig * panL, 0.8)
    r = norm(np.roll(sig, 240) * panR, 0.8)
    return stereo(l, r)


# ---------------- RISER ----------------
def make_riser(dur=2.6):
    x = t(dur)
    n = len(x)
    f = 180 * (2 ** (3.2 * x / dur))  # rising tone ~180 -> ~1700 Hz
    phase = 2 * np.pi * np.cumsum(f) / SR
    tone = np.sin(phase) * 0.5
    noise = highpass(rng.standard_normal(n), 1500) * np.linspace(0.05, 0.6, n)
    trem = 1 + 0.2 * np.sin(2 * np.pi * (4 + 16 * x / dur) * x)  # accelerating tremolo
    amp = (np.linspace(0, 1, n) ** 2.2)  # crescendo
    sig = (tone + noise) * trem * amp
    sig[-int(SR * 0.05):] *= np.linspace(1, 0, int(SR * 0.05))
    l = norm(sig, 0.7)
    r = norm(sig * (1 + 0.03 * np.sin(2 * np.pi * 0.7 * x)), 0.7)
    return stereo(l, r)


# ---------------- IMPACT ----------------
def make_impact(dur=1.8):
    x = t(dur)
    n = len(x)
    boom = np.sin(2 * np.pi * 55 * x) * np.exp(-x * 3.2)
    body = np.sin(2 * np.pi * 120 * x) * np.exp(-x * 5.0) * 0.5
    click = highpass(rng.standard_normal(n), 2000) * np.exp(-x * 60) * 0.6
    sub = np.sin(2 * np.pi * 38 * x) * np.exp(-x * 2.2) * 0.8
    sig = boom + body + click + sub
    sig = reverb_tail(sig, decay=0.4, n=7, spread=0.045)
    sig = np.tanh(sig * 1.4)
    l = norm(sig, 0.95)
    r = norm(np.roll(sig, 30), 0.95)
    return stereo(l, r)


# ---------------- SUB DROP ----------------
def make_sub(dur=1.3):
    x = t(dur)
    f = np.linspace(95, 32, len(x))
    phase = 2 * np.pi * np.cumsum(f) / SR
    sig = np.sin(phase) * np.exp(-x * 1.6)
    sig = np.tanh(sig * 1.2)
    l = norm(sig, 0.9)
    return stereo(l, l.copy())


# ---------------- AMBIENCE ----------------
def make_ambience(dur=6.5):
    x = t(dur)
    n = len(x)
    pad = np.zeros(n)
    for f in (110.0, 110.4, 164.8, 220.0, 329.6):
        pad += np.sin(2 * np.pi * f * x + rng.random() * 6.28) * 0.12
    air = lowpass(rng.standard_normal(n), 1200) * 0.06
    lfo = 0.6 + 0.4 * np.sin(2 * np.pi * 0.08 * x)
    sig = (pad + air) * lfo
    fade = int(SR * 0.5)
    sig[:fade] *= np.linspace(0, 1, fade)
    sig[-fade:] *= np.linspace(1, 0, fade)
    l = norm(sig, 0.5)
    r = norm(np.roll(sig, 500) + air * 0.5, 0.5)
    return stereo(l, r)


def _place(bed, clip, at_sec, gain=1.0):
    start = int(at_sec * SR)
    end = min(start + len(clip), len(bed))
    if start < len(bed):
        bed[start:end] += clip[: end - start] * gain


# ---------- style-specific elements ----------
def make_crowd(dur=2.2):
    x = t(dur)
    n = len(x)
    band = lowpass(highpass(rng.standard_normal(n), 250), 1900)
    swell = np.linspace(0, 1, n) ** 1.6
    mod = 1 + 0.25 * np.sin(2 * np.pi * 0.7 * x) + 0.15 * np.sin(2 * np.pi * 3.1 * x)
    sig = band * swell * mod
    return stereo(norm(sig, 0.7), norm(np.roll(sig, 600), 0.7))


def make_bleep(freq=880.0, dur=0.09):
    x = t(dur)
    env = np.exp(-x * 22) * (1 - np.exp(-x * 400))
    sig = np.sin(2 * np.pi * freq * x) * env * 0.6
    return stereo(norm(sig, 0.6), norm(sig, 0.6))


def make_chime(dur=2.2):
    x = t(dur)
    base = 660.0
    sig = np.zeros(len(x))
    for p, a in zip([1.0, 2.76, 5.40, 8.93], [1.0, 0.5, 0.3, 0.15]):
        sig += np.sin(2 * np.pi * base * p * x) * a * np.exp(-x * (2.2 + p * 0.4))
    sig = reverb_tail(sig, decay=0.3, n=5, spread=0.05)
    l = norm(sig, 0.55)
    return stereo(l, np.roll(l, 220))


def make_shimmer(dur=2.5):
    n = int(SR * dur)
    sig = np.zeros(n)
    for _ in range(7):
        f = 1800 + rng.random() * 2600
        start = int(rng.random() * dur * 0.8 * SR)
        xx = t(0.25)
        ping = np.sin(2 * np.pi * f * xx) * np.exp(-xx * 16) * 0.3
        end = min(start + len(ping), n)
        sig[start:end] += ping[: end - start]
    sig = reverb_tail(sig, decay=0.25, n=4, spread=0.04)
    l = norm(sig, 0.4)
    return stereo(l, np.roll(l, 300))


def build_bed(dur, style="neural"):
    """Pre-mixed, style-specific sound-design bed timed to the intro's reveal beats."""
    n = int(SR * dur)
    bed = np.zeros((n, 2))
    amb = make_ambience(max(dur, 1.0))
    if style == "stadium":
        _place(bed, make_crowd(min(dur, 4.5)), 0.0, 0.5)     # crowd roar building
        _place(bed, make_whoosh(), 0.5, 0.85)
        _place(bed, make_impact(), 1.0, 1.05); _place(bed, make_sub(), 1.0, 0.8)
        _place(bed, make_riser(), 1.0, 0.5)
        _place(bed, make_impact(), 3.15, 1.0); _place(bed, make_sub(), 3.15, 1.0)  # big hit
    elif style == "datagrid":
        _place(bed, amb[:n], 0.0, 0.35)
        for at, fr in [(0.40, 1320), (0.62, 1760), (0.84, 990), (1.0, 2200)]:
            _place(bed, make_bleep(fr), at, 0.5)             # UI bleeps
        _place(bed, make_riser(), 0.9, 0.45)
        _place(bed, make_impact(), 3.15, 0.55)
        _place(bed, make_bleep(660, 0.18), 3.2, 0.6)         # lock
    elif style == "glass":
        _place(bed, amb[:n], 0.0, 0.4)
        _place(bed, make_whoosh(), 0.55, 0.4)
        _place(bed, make_chime(), 1.0, 0.7)                  # soft bell on reveal
        _place(bed, make_shimmer(), 1.0, 0.6)
        _place(bed, make_impact(), 3.15, 0.45)
    else:  # neural
        _place(bed, amb[:n], 0.0, 0.45)
        _place(bed, make_whoosh(), 0.55, 0.8)
        _place(bed, make_impact(), 1.0, 0.95)
        _place(bed, make_riser(), 0.9, 0.55)
        _place(bed, make_impact(), 3.15, 0.8)
        _place(bed, make_sub(), 3.15, 0.9)
    bed = np.tanh(bed * 1.1)
    f = int(SR * 0.25)
    bed[-f:] *= np.linspace(1, 0, f)[:, None]
    return np.clip(bed, -1, 1)


if __name__ == "__main__":
    import sys
    if len(sys.argv) >= 2 and sys.argv[1] == "bed":
        dur = float(sys.argv[2]) if len(sys.argv) > 2 else 6.0
        out = sys.argv[3] if len(sys.argv) > 3 else os.path.join(OUT, "intro_bed.wav")
        style = sys.argv[4] if len(sys.argv) > 4 else "neural"
        bed = build_bed(dur, style)
        data = (bed * 32767.0).astype("<i2")
        with wave.open(out, "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(data.tobytes())
        print(f"bed[{style}] -> {out}  {dur:.2f}s")
    else:
        print("Generating SFX kit ->", OUT)
        write_wav("whoosh.wav", make_whoosh())
        write_wav("riser.wav", make_riser())
        write_wav("impact.wav", make_impact())
        write_wav("sub_drop.wav", make_sub())
        write_wav("ambience.wav", make_ambience())
        print("done.")
