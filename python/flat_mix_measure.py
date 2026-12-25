"""Sound measurements for flat_mix.py. numpy and scipy only.

Filters run once, in chunks, and their power is kept in 10 ms blocks. Level rides and most checks use those blocks, which
keeps a 15-minute video fast and small in memory. Separate parts of the work run side by side and are joined in a fixed
order, so the numbers don't depend on timing. Loudness follows BS.1770, and stereo channels are added as power.
"""
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from scipy import signal
from scipy.ndimage import median_filter, minimum_filter1d, uniform_filter1d

SR = 48000
BLOCK = 480                                                       # 10 ms
EPS = 1e-12
POOL = ThreadPoolExecutor(4)                                      # only used by functions that don't call each other
PHONE = signal.butter(4, [300, 3400], "band", fs=SR, output="sos")
K_WEIGHT = np.array([[1.53512485958697, -2.69169618940638, 1.19839281085285, 1.0, -1.69065929318241, 0.73248077421585],
                     [1.0, -2.0, 1.0, 1.0, -1.99004745483398, 0.99007225036621]])
SHARP = signal.firwin(2001, [300, 3400], pass_zero=False, fs=SR)
# An effect must clear the voice with all four filters. The first is music_mix_qa.py's phone band, which lets in some voice
# energy from below 300 Hz. The next two are steeper, so they also protect words that are weak inside the band.
EFFECT_FILTERS = (lambda x: signal.sosfilt(PHONE, x, axis=0), lambda x: signal.sosfiltfilt(PHONE, x, axis=0),
                  lambda x: signal.oaconvolve(x, SHARP[:, None], "same", axes=0), lambda x: signal.sosfilt(K_WEIGHT, x, axis=0))
CLICK = signal.butter(4, 12000, "high", fs=SR, output="sos")
QUIET_WORD = -50.0                                                # a word quieter than this (dB) is silence, for the effect checks
SOUNDING, HEARD = -55.0, 2400                                    # the voice sounds where its 10 ms level is over -55 dB; 50 ms


def db(power):
    return 10 * np.log10(np.asarray(power) + EPS)


def blocks(x, sos):
    """Power in each 10 ms block after a filter, with channels added. x: (samples,) or (samples, channels)."""
    x = x[:, None] if x.ndim == 1 else x

    def channel(c):
        out, zi = np.zeros(len(x) // BLOCK), np.zeros((len(sos), 2))
        for a in range(0, len(out), 2000):
            y, zi = signal.sosfilt(sos, x[a * BLOCK:(a + 2000) * BLOCK, c].astype(np.float64), zi=zi)
            y = y[:len(y) // BLOCK * BLOCK]
            out[a:a + len(y) // BLOCK] = (y.reshape(-1, BLOCK) ** 2).mean(1)
        return out
    return sum(POOL.map(channel, range(x.shape[1])))


def windows(power, seconds, hop=0.1):
    """Level (dB) of each window, from 10 ms block powers."""
    w, h = round(seconds * 100), round(hop * 100)
    c = np.concatenate([[0.0], np.cumsum(power)])
    at = np.arange(0, len(power) - w + 1, h)
    return db((c[at + w] - c[at]) / w) - 0.691


def loudness(k_power):
    b = windows(k_power, 0.4)
    b = b[b > -70]
    if not len(b):
        return -70.0
    b = b[b > db(np.mean(10 ** (b / 10))) - 10]
    return float(db(np.mean(10 ** (b / 10))))


def speaking(voice_k):
    """100 ms steps where the voice is speaking: within 25 dB of its loud level, and at least -55 dB."""
    v = windows(voice_k, 0.4)
    return v > max(np.percentile(v, 95) - 25, -55)


def runs(mask):
    edge = np.flatnonzero(np.diff(np.concatenate([[0], mask.astype(int), [0]])))
    return list(zip(edge[::2], edge[1::2]))


def gaps(voice, music, talk):
    """Voice minus music (dB) in each 400 ms window where the voice speaks."""
    return (windows(voice, 0.4) - windows(music, 0.4))[talk]


PART_SECOND_EASE = 7.0      # dB: a second that is mostly a pause is judged against 10 dB, not 17


def second_gaps(voice, music, talk):
    """Voice minus music over each 1 s of speech, every 100 ms, and whether there's enough speech to judge. A second with less
    than 0.7 s of speech is mostly a pause and holds only the soft end of a word: judged like a full one, it pulled the music
    down 10 dB, which the mixer then refused as a gap (2026-12-26: a Short's quiet "test." failed at all 9 places and in all 4
    moods). So its gap counts PART_SECOND_EASE more, and the voice still leads there by about 10 dB."""
    mean = lambda x: uniform_filter1d(np.where(talk, 10 ** (windows(x, 0.4) / 10), 0.0), 10)
    share = uniform_filter1d(talk.astype(float), 10)
    return db(mean(voice)) - db(mean(music)) + np.where(share > 0.65, 0.0, PART_SECOND_EASE), share > 0.4


def five_second_gaps(voice, music, talk):
    g, out = windows(voice, 0.4) - windows(music, 0.4), []
    for a in range(0, len(g), 50):
        t = talk[a:a + 50]
        if t.sum() >= 15:
            out.append((a / 10, float(np.median(g[a:a + 50][t]))))
    return out


def steps(music_k, skip_edges):
    """(seconds, dB) of every music level change over 300 ms, as music_mix_qa.py measures it."""
    m = windows(music_k, 0.4)
    d = m[3:] - m[:-3]
    t = (np.arange(len(d)) + 3) / 10
    keep = (t >= 1.0) & (t <= len(music_k) / 100 - 1.0) if skip_edges else np.ones(len(d), bool)
    return t[keep], d[keep]


def pause_rise(music_k, talk, longest=2.2, where=False):
    """The most the music rises in a short pause, compared with the music around it. With where, also (start, end) of that
    pause in seconds."""
    m, worst, at, talks = windows(music_k, 0.4), 0.0, (0.0, 0.0), runs(talk)
    for (s0, e0), (s1, e1) in zip(talks, talks[1:]):
        if (s1 - e0) / 10 <= longest:
            before = m[max(s0, e0 - 10):e0]
            near = np.concatenate([before, m[s1:min(e1, s1 + 10)]])
            rise = float(m[e0:s1].max() - max(np.median(near), np.median(before)))
            if rise > worst:
                worst, at = rise, (e0 / 10, s1 / 10 + 0.4)
    return (worst, at) if where else worst


def standout(music_phone):
    """How far each 50 ms stands above its own 1 s median in the phone band. Returns (seconds, dB)."""
    x = windows(music_phone, 0.05, 0.01)
    return np.arange(len(x)) / 100 + 0.025, x - median_filter(x, 101, mode="nearest")


def dropout(music_k, skip_end):
    """How far the quietest 100 ms of music is under its middle level, checked every 10 ms. Returns (dB, seconds)."""
    w = windows(music_k, 0.1, 0.01)
    part = w[:len(w) - skip_end]
    return float(part.min() - np.median(w)), float(part.argmin() / 100)


def click_score(x, wrap):
    """How much the sharpest sound stands out from the 5 ms on both sides of it, above 12 kHz. Returns (ratio, seconds).

    A note's attack lasts several milliseconds, but a bad join or a repeated sample lasts only a few samples. Very quiet
    sounds (under -78 dB) don't count. wrap joins the end to the start first.
    """
    near, far, worst = 32, 240, (0.0, 0.0)
    for c in range(x.shape[1]):
        y = np.concatenate([x[-4800:, c], x[:, c], x[:4800, c]]) if wrap else x[:, c]
        for a in range(0, len(y), 960000):
            part = y[max(0, a - 2400):a + 962400].astype(np.float64)
            p = signal.sosfiltfilt(CLICK, part) ** 2
            total, i = np.concatenate([[0.0], np.cumsum(p)]), np.arange(far, len(p) - far)
            if not len(i):
                continue
            side = np.maximum(total[i - near] - total[i - far], total[i + far] - total[i + near + 1]) / (far - near)
            score = np.where(p[i] > 10 ** -7.8, np.sqrt(p[i] / (np.maximum(side, 0) + 1e-10)), 0.0)
            k = int(score.argmax())
            worst = max(worst, (float(score[k]), (max(0, a - 2400) + far + k - (4800 if wrap else 0)) / SR))
    return worst


def oversampled_peaks(x, floor=0.5):
    """4x oversampled peak of each sample. Only 100 ms parts within 6 dB of the loudest sample are oversampled."""
    top = np.abs(x).max(axis=1)
    pk, limit_at = top.astype(np.float64), floor * float(top.max())

    def part(a):
        if top[a:a + 4800].max(initial=0) >= limit_at:
            s, e = max(0, a - 64), min(len(x), a + 4864)
            up = np.abs(signal.resample_poly(x[s:e].astype(np.float64), 4, 1, axis=0)).max(axis=1).reshape(-1, 4).max(axis=1)
            n = min(4800, len(x) - a)
            pk[a:a + n] = np.maximum(pk[a:a + n], up[a - s:a - s + n])
    list(POOL.map(part, range(0, len(x), 4800)))
    return pk


def true_peak(x):
    return float(20 * np.log10(oversampled_peaks(x).max() + EPS))


def limit(x, ceiling_db):
    """Look-ahead limiter with smooth 5 ms sides. Changes x in place.
    Returns the most it cut (dB) and, if it changed nothing, the true peak (otherwise None)."""
    peaks = oversampled_peaks(x)
    need = np.minimum(1.0, 10 ** (ceiling_db / 20) / np.maximum(peaks, 1e-9))
    if need.min() >= 1.0:
        return 0.0, float(20 * np.log10(peaks.max() + EPS))
    g = uniform_filter1d(minimum_filter1d(need, 481), 481)        # never above `need`, because both windows are the same
    x *= g[:, None].astype(x.dtype)
    return float(-20 * np.log10(g.min())), None


def voice_windows(voice, at, word_mask):
    """The voice side of effect_gap: its level and which 200 ms windows count, starting at sample `at`.

    Both sides of a window are measured only while the voice sounds (its 10 ms level over SOUNDING). In a window that's all
    speech, that's the whole window. In one that's mostly a pause, the effect is compared with the speech in it while it
    sounds, not with the pause's silence: the Gemini voice has digital silence between words, and averaging that silence in
    made any effect near a pause "too close". A window counts if at least HEARD (50 ms, a short syllable) of it sounds and
    the voice is over -40 dB there, or if it's at least half spoken words and the voice is over QUIET_WORD (-50 dB).
    A sliver of a word's fading end or first onset, shorter than that, doesn't count alone; the windows that hold more of
    the word protect it. That way, quiet words are protected too. Below that, a "word" is silence: word
    times can be 0.2 s off. word_mask(a, b) gives 1 for each sample inside a word.
    """
    total = lambda p: np.concatenate([[0.0], np.cumsum(p)])
    words, out, w = total(word_mask(at, at + len(voice))), [], 9600
    if len(voice) < w:
        return at, None, []
    x = voice.astype(np.float64)
    sounding = (uniform_filter1d((x ** 2).sum(1), BLOCK) > 10 ** (SOUNDING / 10)).astype(np.float64)
    heard = total(sounding)
    heard = heard[w:] - heard[:-w]
    for band in EFFECT_FILTERS:
        v = total((band(x) ** 2).sum(1) * sounding)
        v = db((v[w:] - v[:-w]) / np.maximum(heard, 1))
        out.append((band, v, (heard >= HEARD) & ((v > -40) | ((words[w:] - words[:-w] >= w / 2) & (v > QUIET_WORD)))))
    return at, (sounding, np.maximum(heard, 1)), out


def effect_gap(voice_side, fx):
    """The smallest voice minus effects gap (dB) in any 200 ms window, at any start sample, with any of the EFFECT_FILTERS,
    both measured while the voice sounds (see voice_windows). voice_side comes from voice_windows for the same part.
    Returns (gap, seconds), or (99, 0) if no window counts."""
    at, heard, sides = voice_side
    w, worst = 9600, (99.0, 0.0)
    if len(fx) < w or not np.any(fx) or heard is None:
        return worst
    sounding, count_heard = heard
    for band, v, count in sides:
        f = np.concatenate([[0.0], np.cumsum((band(fx.astype(np.float64)) ** 2).sum(1) * sounding)])
        f = db((f[w:] - f[:-w]) / count_heard)
        both = count & (f > -90)
        if both.any():
            g = np.where(both, v - f, 99.0)
            k = int(g.argmin())
            worst = min(worst, (float(g[k]), (at + k) / SR))
    return worst


def pulse(x):
    """Voice sharpness: the middle kurtosis of the LPC residual over voiced 25 ms frames. Returns (value, frames).

    It gives the same numbers as the approved voice check, but works on many frames at once.
    """
    z, n, hop, sr = signal.resample_poly(np.asarray(x, np.float64), 1, 3), 400, 160, 16000
    low = signal.sosfiltfilt(signal.butter(4, [70, 400], "band", fs=sr, output="sos"), z)
    c = np.concatenate([[0.0], np.cumsum(z ** 2)])
    at = np.arange(0, len(z) - n, hop)
    level = db((c[at + n] - c[at]) / n)
    at = at[level > db(np.percentile(10 ** (level / 10), 95)) - 14]
    hann = np.hanning(n)
    corr = lambda f: np.fft.irfft(np.abs(np.fft.rfft(f, 1024)) ** 2, 1024)

    def part(a):
        idx = at[a:a + 1000, None] + np.arange(n)
        r = corr(low[idx])
        f = z[idx][r[:, sr // 330:sr // 70].max(1) >= 0.55 * r[:, 0]]
        if not len(f):
            return np.zeros(0)
        r = corr(np.concatenate([f[:, :1], f[:, 1:] - 0.97 * f[:, :-1]], 1) * hann)[:, :19]
        r[:, 0] = r[:, 0] * 1.0001 + 1e-12
        k = np.arange(18)
        lpc = np.linalg.solve(r[:, np.abs(k[:, None] - k)], r[:, 1:19, None])[:, :, 0]
        res = f[:, 20:].copy()
        for m in range(18):
            res -= lpc[:, m:m + 1] * f[:, 19 - m:n - 1 - m]
        res -= res.mean(1, keepdims=True)
        return (res ** 4).mean(1) / ((res ** 2).mean(1) ** 2 + 1e-20)
    out = np.concatenate(list(POOL.map(part, range(0, len(at), 1000))) or [np.zeros(0)])
    return (float(np.median(out)), len(out)) if len(out) else (0.0, 0)
