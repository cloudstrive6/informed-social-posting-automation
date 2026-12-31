"""timeline.json -> audio/music.wav (this project's own music, cut to length) and audio/sfx.wav (made here in code).
mix.py sets the levels against the voice."""
import json, io, numpy as np, soundfile as sf
SR = 48000
START = 9.0   # seconds into the piece: past its sparse opening, so the level under the voice is steady
TL = json.load(io.open("timeline.json", encoding="utf-8")); N = int(TL["dur"] * SR)
bed, sr = sf.read("audio/music.flac", always_2d=True)
assert sr == SR and 0 < N <= 180 * SR
bed = bed[int(START * SR):]
if N > len(bed):
    # Use the channel's own active eight-bar phrase. Blend over the next beat
    # to avoid a hard seam or replaying the sparse tail while narration continues.
    phrase, overlap = round(17.76 * SR), round(.555 * SR)
    assert len(bed) >= phrase + overlap
    at = np.arange(N) % phrase
    loop = bed[at]
    phase = np.linspace(0, np.pi / 2, overlap)[:, None]
    blend = bed[phrase:phrase+overlap] * np.cos(phase) + bed[:overlap] * np.sin(phase)
    for start in range(phrase, N, phrase):
        loop[start:start+overlap] = blend[:min(overlap, N-start)]
    bed = loop
else:
    bed = bed[:N].copy()
f = min(N, int(0.05 * SR)); bed[:f] *= np.linspace(0, 1, f)[:, None]; o = min(N, int(1.6 * SR)); bed[-o:] *= np.linspace(1, 0, o)[:, None] ** 2
sf.write("audio/music.wav", bed, SR, subtype="PCM_24")
rng = np.random.default_rng(7); sfx = np.zeros((N, 2))
def put(t, x, g=1.0, pan=0.0):
    i = int(t * SR)
    if i < 0 or i >= N: return
    x = x[: N - i]; sfx[i:i + len(x), 0] += x * g * (1 - max(0, pan)); sfx[i:i + len(x), 1] += x * g * (1 + min(0, pan))
def pop(f0=1500, d=0.09):          # bead drop: short pitched blip with 1 to 3 kHz content
    t = np.arange(int(d * SR)) / SR; return np.sin(2 * np.pi * (f0 * t + 900 * t * t)) * np.exp(-t * 55)
def whoosh(d=0.32):                # cut: band-passed noise swell
    n = int(d * SR); x = rng.standard_normal(n); X = np.fft.rfft(x); fr = np.fft.rfftfreq(n, 1 / SR); X *= np.exp(-((fr - 1800) / 1400) ** 2); x = np.fft.irfft(X, n)
    return x / np.abs(x).max() * np.sin(np.linspace(0, np.pi, n)) ** 2
def thud(d=0.25):                  # big piece pushed back
    t = np.arange(int(d * SR)) / SR; return (np.sin(2 * np.pi * (140 * t - 120 * t * t)) + 0.3 * np.sin(2 * np.pi * 1300 * t) * np.exp(-t * 60)) * np.exp(-t * 16)
events = []
# cuts and sound moments come from this video's own scenes (scenes/shots.json), so nothing here belongs to one story
W = [w for sh in TL["shots"] for w in sh["words"]]
import os
SH = json.load(io.open("scenes/shots.json", encoding="utf-8")) if os.path.exists("scenes/shots.json") else {"shots": [], "sounds": []}
# Only legacy replay bundles lack a camera manifest. With it, mix.py owns all air cues.
camera = os.path.exists("scenes/camera.json")
if not camera:
    for s in SH["shots"][1:]: put(s["t0"] - 0.12, whoosh(), 0.5); events.append((round(s["t0"], 2), "cut"))
for t, kind in SH.get("sounds", [])[:40]:
    if camera and kind == "whoosh": continue
    x, g = {"pop": (pop(1400, 0.1), 0.55), "tick": (pop(2000, 0.06), 0.4), "thud": (thud(0.22), 0.7), "whoosh": (whoosh(0.4), 0.45)}.get(kind, (pop(), 0.5)); put(float(t), x, g); events.append((round(float(t), 2), kind))
for w in W:
    if w[2]: put(w[0], pop(2200, 0.12), 0.35); events.append((w[0], "key word"))
sfx *= 0.5 / max(1e-9, np.abs(sfx).max()); sf.write("audio/sfx.wav", sfx, SR, subtype="PCM_24")
json.dump(sorted(events), io.open("audio/sfx_events.json", "w", encoding="utf-8", newline="\n"))
print(len(events), "effects")
