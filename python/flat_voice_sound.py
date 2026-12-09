"""Flat space voice: the sound. Take checks, real pauses and first consonants, Fix A, loudness and the sharpness check.
CPU only. Everything is measured from the sound itself; Whisper's times only say which part to look at."""
import io
import math
import subprocess

import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d

SR, HOP = 48000, 0.005                  # 5 ms frames
FRAME = 800                             # samples in one 60 fps frame
LUFS, CEILING_DB = -16.0, -1.5


def read_wav(data):
    """A take as 48 kHz mono float. Refuses anything that isn't plausible speech audio."""
    try:
        y, sr = sf.read(io.BytesIO(data) if isinstance(data, bytes) else str(data), dtype="float64")
    except (RuntimeError, TypeError) as e:          # soundfile's own errors are RuntimeErrors
        raise ValueError("not a sound file") from e
    if y.ndim != 1 or sr not in (16000, 24000, 44100, 48000):
        raise ValueError("not a mono voice file")
    if not 0.4 <= len(y) / sr <= 90 or not np.isfinite(y).all() or np.abs(y).max() < 0.01 or np.abs(y).max() > 4:
        raise ValueError("empty, silent, broken or far too long")
    return y if sr == SR else signal.resample_poly(y, SR, sr)


def from_video(path):
    """A finished video's own sound, as 48 kHz mono."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a:0", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    y = np.frombuffer(raw, dtype="<f4").astype("float64")
    if len(y) < SR or not np.isfinite(y).all() or np.abs(y).max() < 0.01:
        raise ValueError("the video has no usable sound")
    return y


SAME_SOUND, WINDOW = 0.90, 0.25         # real mixes were 0.937 or more in every window. A sound moved by 1 ms never passed 0.53
MAX_EXTRA = 1024                        # samples that AAC can add at the end; real videos added 704 or fewer


def same_voice(mix, voice):
    """Proves that the checked narration is inside a finished mix, at the right time, from start to finish. It compares the
    voice band (300 to 3,400 Hz) in every 0.25 s of speech. Returns (problems, the lowest match). It can't find something
    added on top of the voice, or a change shorter than about 0.1 s: the word check is for those."""
    bad = [] if 0 <= len(mix) - len(voice) <= MAX_EXTRA else ["the mix and the narration aren't the same length"]
    m, v = band(mix, 300, 3400), band(voice, 300, 3400)
    k, loud, low = int(WINDOW * SR), 0.3 * np.sqrt((v ** 2).mean()), []
    for i in range(0, len(v) - k + 1, k // 2):
        x, z = v[i:i + k], m[i:i + k]
        if np.sqrt((x ** 2).mean()) > loud:
            same = len(z) == k and float((x * z).sum() / np.sqrt((x ** 2).sum() * (z ** 2).sum() + 1e-12))
            low.append(same if same and math.isfinite(same) else -1.0)
    if not low or min(low) < SAME_SOUND:
        bad.append(f"the checked narration isn't inside the mix in {sum(x < SAME_SOUND for x in low)} of {len(low)} places")
    return bad, min(low, default=-1.0)


def to16(y):
    """16 kHz, rounded to 16 bits, as Whisper and the pitch check were tuned on."""
    z = signal.resample_poly(y, 1, 3)
    return (np.clip(np.round(z * 32768), -32768, 32767) / 32768).astype("float32")


def band(y, lo, hi):
    return signal.sosfiltfilt(signal.butter(4, [lo, hi], "band", fs=SR, output="sos"), y)


def level(y, hop=HOP):
    n = int(hop * SR)
    return 10 * np.log10((y[:len(y) // n * n].reshape(-1, n) ** 2).mean(1) + 1e-12)


def loudest(y):
    """The loud speech's level: what edges() and the scene check measure against."""
    return float(np.percentile(level(band(y, 100, 7000)), 95))


def start_level(y, seconds=0.002):
    """The level of a sound's first 2 ms, against its loud speech, both in the same 100 Hz to 7 kHz band, so a small DC
    offset or rumble can't look like a clip. A clip starts at full level."""
    return float(10 * np.log10(np.mean(band(y, 100, 7000)[:max(1, int(seconds * SR))] ** 2) + 1e-12) - loudest(y))


def final_level(y, seconds=0.02):
    """The RMS level of the last `seconds` against the sound's peak, in dB."""
    tail, peak = y[-max(1, int(seconds * SR)):], float(np.abs(y).max()) if len(y) else 0.0
    return 20 * math.log10(max(1e-9, float(np.sqrt(np.mean(np.square(tail))))) / peak) if peak > 0 else -120.0


def fade_out(y, seconds):
    """A copy with a straight fade over its last `seconds`, ending at silence."""
    n, out = min(len(y), int(seconds * SR)), np.array(y, copy=True)
    if n:
        out[-n:] *= np.linspace(1.0, 0.0, n, dtype=out.dtype)
    return out


def edges(y, drop=40, top=None):
    """(first sound, last sound, level of the last 30 ms, level of the first 10 ms); levels are against the loud speech,
    which is `top` when given (a whole narration's), or else this sound's own. Sound is anything less than `drop` dB under it."""
    db = level(band(y, 100, 7000))
    top = np.percentile(db, 95) if top is None else top
    on = np.flatnonzero(db > top - drop)
    return on[0] * HOP, (on[-1] + 1) * HOP, float(db[-6:].max() - top), float(db[:2].max() - top)


def pitch(y16, track=None):
    """Median pitch in Hz (YIN, 10 ms steps): the same steps as the voice team's prosody_profile.py."""
    clean = pitch_track(y16) if track is None else track
    return float(np.nanmedian(clean)) if np.isfinite(clean).any() else float("nan")


def movement(y16, track=None):
    """How much the pitch moves: the spread (standard deviation) of every 10 ms step, in semitones from the median."""
    f = pitch_track(y16) if track is None else track
    f = f[np.isfinite(f)]
    return float(np.std(12 * np.log2(f / np.median(f)))) if len(f) >= 10 else float("nan")


def pitch_track(y16):
    """Pitch in Hz for each 10 ms step, or NaN where there's no clear voice."""
    sr, frame, hop, lo, hi = 16000, 640, 160, 40, 228
    n = 1 + max(0, (len(y16) - frame) // hop)
    f0 = np.full(n, np.nan)
    rms = np.array([np.sqrt(np.mean(y16[i * hop:i * hop + frame] ** 2)) for i in range(n)])
    for i in np.flatnonzero(rms >= max(1e-4, np.percentile(rms, 60) * 0.3)):
        x = y16[i * hop:i * hop + frame]
        x = x - x.mean()
        d = np.array([np.sum((x[:-t] - x[t:]) ** 2) for t in range(1, hi + 1)])
        c = (d * np.arange(1, hi + 1) / np.maximum(np.cumsum(d), 1e-12))[lo - 1:hi]
        if c.min() < 0.2:
            f0[i] = sr / (int(np.argmin(c)) + lo)
    clean = f0.copy()
    for i in np.flatnonzero(~np.isnan(f0)):              # drop octave jumps
        w = f0[max(0, i - 5):i + 6]
        w = w[~np.isnan(w)]
        if len(w) >= 3 and abs(12 * np.log2(f0[i] / np.median(w))) > 7:
            clean[i] = np.nan
    return clean


def silences(y, drop=30, shortest=0.02):
    """[(start, end)] of every real quiet gap: the level stays at least `drop` dB under the loud speech."""
    db = level(band(y, 100, 7000))
    q = np.concatenate([[0], (db < np.percentile(db, 95) - drop).astype(int), [0]])
    d = np.diff(q)
    return [(a * HOP, b * HOP) for a, b in zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1)) if (b - a) * HOP >= shortest]


def pause(y, before, after, gaps=None):
    """The longest real quiet gap (seconds) where one word ends and the next starts. `before` and `after` are Whisper's
    (start, end) for the two words."""
    a = (before[0] + before[1]) / 2
    b = after[0] + min(0.15, (after[1] - after[0]) / 2)
    return max((min(e, b + 0.3) - max(s, a) for s, e in (gaps if gaps is not None else silences(y)) if s < b and e > a), default=0.0)


def consonant(y, start):
    """For a word that starts with a soft hiss (F, S, SH or TH): (milliseconds of hiss before the vowel, its peak in dB
    against that vowel). `start` is where the sound begins, or where the cut will be."""
    n = int(HOP * SR)
    z = y[max(0, int(start * SR)):int((start + 0.6) * SR)]
    if len(z) < 40 * n:
        return 0, -99.0
    lo, hi = level(band(z, 100, 1000)), level(band(z, 1500, 8000))
    vowel = lo.max()
    v = int(np.argmax(lo > vowel - 12))
    pre = hi[:v]
    if not len(pre):
        return 0, -99.0
    on = np.flatnonzero(pre > max(np.percentile(hi[:4], 50) + 6, vowel - 45))
    return (5 * int(v - on[0]) if len(on) else 0), float(pre.max() - vowel)


def stretch(y, tempo):
    """Pace change with atempo only (never rubberband: it made the voice sound like it was inside a can)."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-af", f"atempo={tempo:.4f},aresample={SR}",
                          "-f", "f32le", "-ac", "1", "-"], input=y.astype("<f4").tobytes(), capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype="<f4").astype("float64")


def lufs(y):
    """Integrated loudness of a mono file (BS.1770)."""
    k = signal.lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585], y)
    k = signal.lfilter([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621], k)
    w, h = int(0.4 * SR), int(0.1 * SR)
    c = np.concatenate([[0.0], np.cumsum(k ** 2)])
    at = np.arange(0, len(k) - w + 1, h)
    b = 10 * np.log10((c[at + w] - c[at]) / w + 1e-12) - 0.691
    b = b[b > -70]
    b = b[b > 10 * math.log10(np.mean(10 ** (b / 10))) - 10]
    return 10 * math.log10(np.mean(10 ** (b / 10)))


def true_peak(y):
    return float(np.abs(signal.resample_poly(y, 4, 1)).max())


def limiter_gain(need):
    """The gain falls 3 ms before a peak and comes back over about 30 ms (a decaying maximum, worked out in one step)."""
    g = np.minimum(uniform_filter1d(minimum_filter1d(need, int(.006 * SR) | 1), int(.003 * SR) | 1), 1.0)
    s = np.arange(len(g)) / (.030 * SR)
    with np.errstate(divide="ignore"):
        return 1 - np.exp(np.maximum.accumulate(np.log(1 - g) + s) - s)


def master(y):
    """Fix A: a 75 Hz low cut with no timing shift, one fixed gain to -16 LUFS, then the look-ahead limiter."""
    y = signal.sosfiltfilt(signal.butter(2, 75, "high", fs=SR, output="sos"), y)
    up = np.abs(signal.resample_poly(y, 4, 1))
    peaks = up[:len(up) // 4 * 4].reshape(-1, 4).max(axis=1)[:len(y)]
    del up
    c, g = 10 ** (CEILING_DB / 20) * 0.985, 1.0
    out = lambda: y * g * limiter_gain(np.minimum(1.0, c / np.maximum(peaks * g, 1e-9)))
    for _ in range(6):
        g *= 10 ** ((LUFS - lufs(out())) / 20)
    return out()


def sharpness(y):
    """Pulse sharpness: median kurtosis of the LPC residual in voiced frames. A smeared voice loses it."""
    z, sr, n, out = signal.resample_poly(y, 1, 3), 16000, 400, []
    lo = signal.sosfiltfilt(signal.butter(4, [70, 400], "band", fs=sr, output="sos"), z)
    e = np.array([np.mean(z[i:i + n] ** 2) for i in range(0, len(z) - n, 160)])
    lag = np.abs(np.subtract.outer(np.arange(18), np.arange(18)))
    for k in np.flatnonzero(10 * np.log10(e + 1e-12) > 10 * np.log10(np.percentile(e, 95)) - 14):
        x, v = z[k * 160:k * 160 + n], lo[k * 160:k * 160 + n]
        c = np.correlate(v, v, "full")[n - 1:]
        if c[sr // 330:sr // 70].max() < 0.55 * c[0]:
            continue
        w = np.append(x[0], x[1:] - 0.97 * x[:-1]) * np.hanning(n)
        r = np.correlate(w, w, "full")[n - 1:n + 18]
        r[0] = r[0] * 1.0001 + 1e-12
        res = signal.lfilter(np.concatenate([[1], -np.linalg.solve(r[lag], r[1:19])]), 1, x)[20:]
        res = res - res.mean()
        out.append(np.mean(res ** 4) / (np.mean(res ** 2) ** 2 + 1e-20))
    return float(np.median(out)) if out else float("nan")
