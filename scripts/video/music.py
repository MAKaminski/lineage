# Self-generated music bed (no samples), cut to the scene timings in scenes.json.
# Shape: soft filtered intro -> riser -> drop on "Meet Lineage" -> groove -> drums out, big final chord on the outro.
# Usage: python3 music.py <total_seconds> [lead_seconds]   (reads frames.json + scenes.json; writes music.wav, 44.1 kHz stereo)
import json, sys, wave
import numpy as np

SR = 44100
dur = float(sys.argv[1]); LEAD = float(sys.argv[2]) if len(sys.argv) > 2 else 0.3
fr = json.load(open("frames.json")); sc = json.load(open("scenes.json")); t0 = fr[0]["t"]
at = {s["id"]: s["t"] - t0 + LEAD for s in sc}
DROP, OUTRO = at["paste"], at["outro"]
BPM = 112; beat = 60 / BPM; bar = 4 * beat
N = int(SR * dur); L = np.zeros(N); R = np.zeros(N)
rng = np.random.default_rng(7)

def hz(m): return 440 * 2 ** ((m - 69) / 12)
def env(n, a, d): tt = np.arange(n) / SR; return np.minimum(1, tt / a) * np.exp(-tt / d)
def add(sig, start, pan=0.0, gain=1.0):
    s = int(round(start * SR))
    if s < 0: sig = sig[-s:]; s = 0
    e = min(N, s + len(sig))
    if e <= s: return
    L[s:e] += sig[:e - s] * gain * (1 - pan); R[s:e] += sig[:e - s] * gain * (1 + pan)
def saw(f, n, det=(-0.004, 0.0, 0.004)):
    tt = np.arange(n) / SR
    return sum(2 * ((f * (1 + d) * tt) % 1) - 1 for d in det) / len(det)
def lowpass(x, fc):  # one-pole, fc may be an array (sweeps)
    fc = np.broadcast_to(fc, x.shape); a = np.exp(-2 * np.pi * fc / SR); y = np.empty_like(x); z = 0.0
    for i in range(len(x)): z = (1 - a[i]) * x[i] + a[i] * z; y[i] = z
    return y

prog = [[48, 55, 60, 64, 67], [43, 50, 59, 62, 67], [45, 52, 57, 60, 64], [41, 48, 57, 60, 65]]  # C G Am F
arp = [[72, 76, 79, 84], [71, 74, 79, 83], [69, 72, 76, 81], [69, 72, 77, 81]]

# Bar grid anchored on the drop; negative bars are the intro.
first = int(np.floor(-DROP / bar)); last = int(np.ceil((dur - DROP) / bar))
for b in range(first, last):
    st = DROP + b * bar; ch = prog[b % 4]; n = int(bar * SR * 1.2)
    pre = st < DROP; post_outro = st >= OUTRO - 0.01
    if post_outro: break
    # pad: filtered saw stack; opens up across the intro
    p = sum(saw(hz(m), n) for m in ch) / len(ch)
    if pre:
        k = np.clip((st + np.arange(n) / SR) / DROP, 0, 1); p = lowpass(p, 300 + 2200 * k ** 2)
    else:
        p = lowpass(p, 2600)
    add(p * env(n, 0.5 if pre else 0.08, 4.0) * (0.24 if pre else 0.10), st)
    # bass: plucky saw an octave down, eighth notes after the drop
    if not pre:
        for i in range(8):
            nb = int(beat / 2 * SR); f = hz(ch[0] - 12)
            bs = lowpass(saw(f, nb, (0.0,)), 900) * env(nb, 0.004, 0.16)
            add(bs * 0.30, st + i * beat / 2)
    # arp: sparse in the intro, full sixteenths after the drop
    steps = 16 if not pre else 4
    for i in range(steps):
        m = arp[b % 4][i % 4] + (12 if (not pre and i % 8 == 7) else 0)
        na = int(0.5 * SR); ta = np.arange(na) / SR
        pl = (np.sin(2 * np.pi * hz(m) * ta) + 0.25 * np.sin(4 * np.pi * hz(m) * ta)) * env(na, 0.003, 0.12)
        add(pl * (0.055 if not pre else 0.08), st + i * (bar / steps), pan=(0.4 if i % 2 else -0.4))
    if not pre:  # drums
        for i in range(4):
            nk = int(0.4 * SR); tk = np.arange(nk) / SR
            f = 48 + 110 * np.exp(-tk / 0.025); kick = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tk / 0.16)
            add(kick * 0.42, st + i * beat)
            nh = int(0.06 * SR); hat = np.diff(rng.standard_normal(nh), prepend=0) * env(nh, 0.001, 0.015)
            add(hat * 0.05, st + (i + 0.5) * beat, pan=0.25)
            if i in (1, 3):  # clap
                nc = int(0.2 * SR); cl = lowpass(rng.standard_normal(nc), 2500) * env(nc, 0.002, 0.06)
                add(cl * 0.22, st + i * beat, pan=-0.1)

# Riser + snare roll into the drop, with a breath of silence right before it.
nr = int(min(DROP - 0.35, 2 * bar) * SR); tr = np.arange(nr) / SR; k = tr / tr[-1]
riser = lowpass(rng.standard_normal(nr), 400 + 6000 * k ** 2) * k ** 2.2
add(riser * 0.22, DROP - 0.15 - nr / SR)
for j in range(16):
    tj = DROP - bar + j * bar / 16
    if tj > DROP - 0.2: break
    nc = int(0.12 * SR); sn = lowpass(rng.standard_normal(nc), 3000) * env(nc, 0.001, 0.05)
    add(sn * (0.05 + 0.18 * j / 15), tj)
gap = slice(int((DROP - 0.12) * SR), int(DROP * SR)); L[gap] *= 0.15; R[gap] *= 0.15

# Impact on the drop: sub boom + crash.
ni = int(2.5 * SR); ti = np.arange(ni) / SR
add(np.sin(2 * np.pi * np.cumsum(40 + 60 * np.exp(-ti / 0.05)) / SR) * np.exp(-ti / 0.6) * 0.6, DROP)
add(lowpass(np.diff(rng.standard_normal(ni), prepend=0), 9000) * np.exp(-ti / 0.9) * 0.10, DROP, pan=0.1)

# Soft whoosh into each later scene so the cuts feel intentional.
for sid in ("graph", "blame", "stakes", "author", "walk"):
    nw = int(0.45 * SR); kw = np.linspace(0, 1, nw)
    wh = lowpass(rng.standard_normal(nw), 500 + 4000 * kw) * np.sin(np.pi * kw) ** 2
    add(wh * 0.07, at[sid] - 0.35, pan=0.3 * (1 if sid in ("blame", "author") else -1))

# Outro: drums out, one big held C chord with a bell on top, tail rings to the end.
no = int((dur - OUTRO + 0.5) * SR)
chord = sum(saw(hz(m), no) for m in [36, 48, 55, 60, 64, 67, 72]) / 7
add(lowpass(chord, 2200) * env(no, 0.02, 4.5) * 0.38, OUTRO)
add(np.sin(2 * np.pi * np.cumsum(40 + 60 * np.exp(-np.arange(no) / SR / 0.05)) / SR) * env(no, 0.001, 0.7) * 0.5, OUTRO)
for m, dt in ((84, 0.0), (88, 0.12), (91, 0.24), (96, 0.36)):
    nb = int(3 * SR); tb = np.arange(nb) / SR
    bell = (np.sin(2 * np.pi * hz(m) * tb) + 0.4 * np.sin(2 * np.pi * hz(m) * 2.76 * tb) * np.exp(-tb / 0.3)) * env(nb, 0.002, 1.2)
    add(bell * 0.11, OUTRO + dt, pan=(-0.3 + 0.2 * (m % 4)))

# Cheap stereo room: a few decaying taps.
for d, g in ((0.031, 0.22), (0.047, 0.18), (0.083, 0.12), (0.127, 0.08)):
    s = int(d * SR); L[s:] += R[:-s] * g; R[s:] += L[:-s] * g

fade = np.ones(N); fi = int(0.6 * SR); fo = int(1.6 * SR)
fade[:fi] = np.linspace(0, 1, fi) ** 2; fade[-fo:] = np.linspace(1, 0, fo) ** 1.5
out = np.stack([L * fade, R * fade], 1); out /= np.max(np.abs(out)) * 1.05
with wave.open("music.wav", "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out * 32767).astype("<i2").tobytes())
print(f"ok {dur:.2f}s drop@{DROP:.2f} outro@{OUTRO:.2f}")
