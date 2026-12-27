"""python white_check.py film.mp4: fails when the white captions are grey, which means the colours were converted to TV range twice (white 218, not 235)."""
import subprocess, sys
import numpy as np
W, H = 900, 230
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", sys.argv[1], "-t", "12", "-vf", f"fps=2,crop={W}:{H}:90:1290,extractplanes=y", "-pix_fmt", "gray", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
f = np.frombuffer(raw, np.uint8).reshape(-1, W * H); w = float(np.median([np.percentile(x, 98.5) for x in f])) if len(f) else 0
print(f"caption white {w:.0f} of 235 over {len(f)} frames"); sys.exit(0 if w >= 228 else 1)
