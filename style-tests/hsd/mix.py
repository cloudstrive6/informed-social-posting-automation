"""narration.wav + audio/music.wav + audio/sfx.wav -> audio/mix.wav.
Levels: music about 22 dB under the voice in the phone band (300 to 3400 Hz) by the music team's check, effects 10 dB under it at their loudest, voice untouched.
The final level is one fixed gain to about -14 LUFS with a limiter (set by ffmpeg in the workflow)."""
import sys, json, numpy as np, soundfile as sf
from scipy import signal
SR = 48000
GAP = 28.5     # by this measure; the music team's own check then reads about 22 dB under the voice in the phone band
v, sr = sf.read(sys.argv[1], always_2d=True); assert sr == SR
m, _ = sf.read("audio/music.wav", always_2d=True); x, _ = sf.read("audio/sfx.wav", always_2d=True)
n = min(len(m), len(x)); v = np.pad(v[:n], ((0, max(0, n - len(v))), (0, 0))); v = np.repeat(v[:, :1], 2, 1); m, x = m[:n], x[:n]
sos = signal.butter(4, [300, 3400], "band", fs=SR, output="sos")
def frames(y, w=0.1):
    p = signal.sosfiltfilt(sos, y.mean(1)) ** 2; k = int(w * SR); p = p[: len(p) // k * k].reshape(-1, k).mean(1); return 10 * np.log10(p + 1e-12)
fv, fm, fx = frames(v), frames(m), frames(x)
talk = fv > fv.max() - 30
voice_db = 10 * np.log10(np.mean(10 ** (fv[talk] / 10)))
music_db = 10 * np.log10(np.mean(10 ** (fm[talk] / 10)))
gm = (voice_db - GAP) - music_db
gx = (voice_db - 10) - np.percentile(fx[fx > fx.max() - 20], 90)
mix = v + m * 10 ** (gm / 20) + x * 10 ** (gx / 20)
sf.write("audio/mix.wav", mix, SR, subtype="PCM_24"); sf.write("audio/music_level.wav", m * 10 ** (gm / 20), SR, subtype="PCM_24"); sf.write("audio/sfx_level.wav", x * 10 ** (gx / 20), SR, subtype="PCM_24")
print(json.dumps({"voice_phone_db": round(voice_db, 1), "music_gain_db": round(gm, 1), "effects_gain_db": round(gx, 1), "peak": round(float(np.abs(mix).max()), 3)}))
