"""timeline.json -> audio/music.wav (this project's own music, cut to length) and audio/sfx.wav (made here in code).
mix.py sets the levels against the voice."""
import json, io, numpy as np, soundfile as sf
SR = 48000
START = 9.0   # seconds into the piece: past its sparse opening, so the level under the voice is steady
TL = json.load(io.open("timeline.json", encoding="utf-8")); N = int(TL["dur"] * SR)
bed, sr = sf.read("audio/music.flac", always_2d=True); assert sr == SR and len(bed) >= N + int(START * SR), "the music file is too short"
bed = bed[int(START * SR):int(START * SR) + N].copy(); f = int(0.05 * SR); bed[:f] *= np.linspace(0, 1, f)[:, None]; o = int(1.6 * SR); bed[-o:] *= np.linspace(1, 0, o)[:, None] ** 2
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
# cut 2: the same clocks as cut2() in main.js (shot starts come from word times)
W = [w for sh in TL["shots"] for w in sh["words"]]
at = lambda word: [w[0] for w in W if w[1].lower() == word][0]
S = TL["shots"]; T = dict(b=S[1]["t0"], c1=S[2]["t0"], c2=at("funnel") - 0.1, d1=S[3]["t0"], d1b=at("two") - 0.1, d2=at("most") - 0.1, e=S[4]["t0"], end=TL["dur"])
for k in ("b", "c1", "c2", "d1", "d1b", "d2", "e"): put(T[k] - 0.12, whoosh(), 0.5); events.append((round(T[k], 2), "cut"))
for i in range(6):                 # build_video.py scene_c: one crumb drips every 0.36 s from 0.3 s into the funnel shot
    t = T["c2"] + 0.3 + i * 0.36 + 0.2
    if t < T["d1"] - 0.05: put(t, pop(1400 + 120 * (i % 3)), 0.55, 0.2 * (-1) ** i); events.append((round(t, 2), "crumb"))
put(0.5, pop(1100, 0.12), 0.6); events.append((0.5, "bite")); put(at("stomach") - 0.05, pop(1800, 0.14), 0.7); events.append((round(at("stomach") - 0.05, 2), "window opens"))
put(at("exit") + 0.12, thud(0.2), 0.7); events.append((round(at("exit") + 0.12, 2), "bite meets the exit"))
for w0, d in (("grinds", 0.1), ("solid", 0.12), ("down", 0.08)):       # scene_d: the wall squeezes the bite on these words
    put(at(w0) + d, thud(0.2), 0.7); put(at(w0) + d + 0.03, pop(900, 0.1), 0.4); events.append((round(at(w0) + d, 2), "squeeze"))
put(at("pushed") - 0.05, thud(), 0.8); events.append((round(at("pushed") - 0.05, 2), "exit closes, sent back"))
for w in W:
    if w[2]: put(w[0], pop(2200, 0.12), 0.35); events.append((w[0], "key word"))
sfx *= 0.5 / max(1e-9, np.abs(sfx).max()); sf.write("audio/sfx.wav", sfx, SR, subtype="PCM_24")
json.dump(sorted(events), io.open("audio/sfx_events.json", "w", encoding="utf-8", newline="\n"))
print(len(events), "effects")
