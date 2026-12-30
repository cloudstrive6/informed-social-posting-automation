"""Balance the film's narration, music, authored accents and camera air before mastering."""
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import uniform_filter1d

SR = 48000
GAP = 28.5  # the music team's own measure reads about 22 dB below speech
sos = signal.butter(4, [300, 3400], "band", fs=SR, output="sos")


def frames(y, w=0.1):
    p = signal.sosfiltfilt(sos, y.mean(1)) ** 2
    k = int(w * SR)
    p = p[:len(p) // k * k].reshape(-1, k).mean(1)
    return 10 * np.log10(p + 1e-12)


def air(rng, n, kind, pan):
    """Filtered turbulent air. The player eases with smoothstep, hence speed peaks at u=.5."""
    u = np.linspace(0, 1, n)
    speed = 4 * u * (1 - u)
    envelope = speed ** max(4, (n / (.32 * SR)) ** 2)
    sweep = np.cumsum(1 + (.56 if kind == "push" else -.56) * np.tanh((u - .5) * 6))

    def wind(lo, hi):
        filt = signal.butter(3, [lo, hi], fs=SR, btype="bandpass", output="sos")
        band = signal.sosfilt(filt, rng.normal(size=2*n))
        wave = np.interp(sweep, np.arange(len(band)), band)
        return wave / np.sqrt(uniform_filter1d(wave ** 2, 2400) + 1e-10)

    body = wind(115, 420) if kind == "pull" else wind(150, 580)
    mono = body + .42 * wind(340, 940) + (.14 if kind == "pull" else .21) * wind(3600, 6900)
    position = .4 * pan * np.tanh((u - .5) * 5)
    stereo = np.column_stack([mono + .14 * wind(220, 750), mono + .14 * wind(220, 750)])
    stereo *= np.sqrt(np.column_stack([1 - position, 1 + position]))
    rms = np.sqrt(uniform_filter1d(np.mean(stereo ** 2, axis=1), 960) + 1e-9)
    return stereo * (envelope / rms)[:, None]


def camera_track(cues, n, voice_db):
    if not isinstance(cues, list) or len(cues) > 128:
        raise ValueError("invalid camera list")
    rng = np.random.default_rng(614)
    track = np.zeros((n, 2))
    previous = 0
    for cue in cues:
        if not isinstance(cue, dict):
            raise ValueError("invalid camera move")
        a, b, pan, kind = (cue.get(k) for k in ("start", "end", "pan", "kind"))
        if not (all(type(v) in (int, float) and np.isfinite(v) for v in (a, b, pan))
                and previous <= a < b <= (n + 1) / SR and .11999 <= b-a <= 3.00001
                and -1 <= pan <= 1 and kind in ("travel", "push", "pull")):
            raise ValueError("invalid or overlapping camera move")
        i, j = round(a * SR), min(n, round(b * SR))
        rush = air(rng, j-i, kind, pan)
        # Protect the phone band as well as full-band RMS, even with no other effects.
        target = min(-30, voice_db - 16, voice_db - 16 - frames(rush, .04).max())
        track[i:j] = rush * 10 ** ((target - (2 if kind == "pull" else 0)) / 20)
        previous = b
    return track


def main(path):
    v, sr = sf.read(path, always_2d=True)
    m, sm = sf.read("audio/music.wav", always_2d=True)
    x, sx = sf.read("audio/sfx.wav", always_2d=True)
    assert sr == sm == sx == SR
    n = min(len(m), len(x))
    v = np.pad(v[:n], ((0, max(0, n - len(v))), (0, 0)))
    v = np.repeat(v[:, :1], 2, 1)
    m, x = m[:n], x[:n]
    fv, fm, fx = frames(v), frames(m), frames(x)
    talk = fv > fv.max() - 30
    voice_db = 10 * np.log10(np.mean(10 ** (fv[talk] / 10)))
    music_db = 10 * np.log10(np.mean(10 ** (fm[talk] / 10)))
    gm = (voice_db - GAP) - music_db
    gx = (voice_db - 10) - np.percentile(fx[fx > fx.max() - 20], 90)
    music = m * 10 ** (gm / 20)
    effects = x * 10 ** (gx / 20)
    manifest = Path("scenes/camera.json")
    cues = json.loads(manifest.read_text(encoding="utf-8")) if manifest.exists() else []
    if cues != []:
        camera = camera_track(cues, n, voice_db)
        # Never push the original mix into clipping when a move and a peak coincide.
        base = v + music + effects
        # Constrain only simultaneous peaks. A loud syllable must not silence the whole move.
        effects += np.clip(camera, np.minimum(-.999 - base, 0), np.maximum(.999 - base, 0))
    mix = v + music + effects
    sf.write("audio/mix.wav", mix, SR, subtype="PCM_24")
    sf.write("audio/music_level.wav", music, SR, subtype="PCM_24")
    sf.write("audio/sfx_level.wav", effects, SR, subtype="PCM_24")
    print(json.dumps({"voice_phone_db": round(voice_db, 1), "music_gain_db": round(gm, 1),
                      "effects_gain_db": round(gx, 1), "camera_moves": len(cues),
                      "peak": round(float(np.abs(mix).max()), 3)}))


if __name__ == "__main__":
    main(sys.argv[1])
