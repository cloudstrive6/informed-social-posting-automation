"""Offline camera sound regression tests. Run in the workflow's audio environment."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from scipy.ndimage import uniform_filter1d
import soundfile as sf

from mix import SR, camera_track, frames

HERE = Path(__file__).resolve().parent
MOVE = dict(start=.5, end=1.5, kind="travel", pan=1)


class CameraAudio(unittest.TestCase):
    def test_velocity_and_direction(self):
        moves = [MOVE, dict(start=1.6, end=1.84, kind="push", pan=0),
                 dict(start=2, end=3.8, kind="pull", pan=-1)]
        y = camera_track(moves, SR * 4, -17)
        np.testing.assert_array_equal(y, camera_track(moves, SR * 4, -17))
        self.assertLess(frames(y, .04).max(), -32)
        for move in moves:
            i, j = [round(move[k] * SR) for k in ("start", "end")]
            power = np.mean(y[i:j] ** 2, axis=1)
            peak = np.argmax(uniform_filter1d(power, round(SR * .08)))
            self.assertLessEqual(abs(peak - (j-i) / 2), SR / 30)
        self.assertFalse(y[:SR//2].any() or y[round(3.8*SR):].any())
        left, right = np.mean(y[SR//2:SR] ** 2, axis=0)
        self.assertGreater(left, right)
        left, right = np.mean(y[SR:SR+SR//2] ** 2, axis=0)
        self.assertGreater(right, left)

    def test_full_short(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            audio = root / "audio"
            audio.mkdir()
            (audio / "music.flac").write_bytes((HERE / "audio/music.flac").read_bytes())
            (root / "timeline.json").write_text(json.dumps(dict(dur=180, shots=[])))
            subprocess.run([sys.executable, str(HERE / "build_audio.py")], cwd=tmp, check=True)
            with sf.SoundFile(audio / "music.wav") as track:
                self.assertEqual(len(track), 180 * SR)
                for sec in range(179):
                    x = track.read(SR)
                    self.assertGreater(np.max(np.abs(x)), .0001)
                    self.assertLess(np.max(np.abs(x)), 1)

    def test_bad_cues(self):
        for cues in [None, [MOVE, MOVE], [{}], [dict(MOVE, start=-1)], [dict(MOVE, end=3)],
                     [dict(MOVE, kind="cut")], [dict(MOVE, pan=float("nan"))]]:
            with self.assertRaises(ValueError):
                camera_track(cues, SR*2, -17)

    def test_mix_and_legacy(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            audio, scenes = root / "audio", root / "scenes"
            audio.mkdir()
            scenes.mkdir()
            (audio / "music.flac").write_bytes((HERE / "audio/music.flac").read_bytes())
            (root / "timeline.json").write_text('{"dur":3,"shots":[{"words":[]}]}')
            (scenes / "shots.json").write_text('{"shots":[{},{"t0":1}],"sounds":[[1,"whoosh"],[2,"tick"]]}')
            sf.write(root / "narration.wav", .15*np.sin(np.arange(SR*3)*.1), SR)

            def render():
                for args in [["build_audio.py"], ["mix.py", "narration.wav"]]:
                    subprocess.run([sys.executable, str(HERE / args[0]), *args[1:]], cwd=tmp, check=True)
                return sf.read(audio / "mix.wav")[0], sf.read(audio / "sfx_level.wav")[0]

            legacy, fx = render()
            self.assertTrue(fx[:SR*2].any())
            (scenes / "camera.json").write_text("[]")
            dry, fx = render()
            self.assertFalse(fx[:SR*2].any())
            self.assertTrue(fx[SR*2:].any())
            (scenes / "camera.json").write_text(json.dumps([MOVE]))
            wet, fx = render()
            self.assertEqual(wet.shape, legacy.shape)
            self.assertTrue(fx[:SR*2].any())
            np.testing.assert_array_equal(wet[:SR//2], dry[:SR//2])
            np.testing.assert_array_equal(wet[SR*3//2:], dry[SR*3//2:])
            np.testing.assert_allclose((wet - dry)[:2*SR], fx[:2*SR], atol=3e-7)
            self.assertLess(np.abs(wet).max(), 1)


if __name__ == "__main__":
    unittest.main()
