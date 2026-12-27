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
k = 0
while True:                        # setFall(loc + 0.2): a bead leaves the funnel 0.30 s into each 0.62 s period
    t = T["c2"] + k * 0.62 + 0.30 - 0.2 + 0.16; k += 1
    if t > T["d1"] - 0.05: break
    if t > T["c2"]: put(t, pop(1400 + 120 * (k % 3)), 0.6, 0.2 * (-1) ** k); events.append((round(t, 2), "bead"))
put(0.5, pop(1100, 0.12), 0.6); events.append((0.5, "bite")); put(1.05, pop(1800, 0.14), 0.7); events.append((1.05, "window opens"))
for t0 in (0.62, 1.38, 2.1):       # crack(): the piece splits at these times into the grind shot
    put(T["d1"] + t0, thud(0.2), 0.7); put(T["d1"] + t0 + 0.03, pop(900, 0.1), 0.4); events.append((round(T["d1"] + t0, 2), "crack"))
n = 0
while True:                        # sentBack(loc + 0.05): the piece hits the closed ring 0.4 through each 1.3 s cycle
    t = T["d2"] + (n + 0.4) * 1.3 - 0.05; n += 1
    if t > T["e"] - 0.1: break
    put(t, thud(), 0.8); events.append((round(t, 2), "sent back"))
for w in W:
    if w[2]: put(w[0], pop(2200, 0.12), 0.35); events.append((w[0], "key word"))
sfx *= 0.5 / max(1e-9, np.abs(sfx).max()); sf.write("audio/sfx.wav", sfx, SR, subtype="PCM_24")
json.dump(sorted(events), io.open("audio/sfx_events.json", "w", encoding="utf-8", newline="\n"))
print(len(events), "effects")
