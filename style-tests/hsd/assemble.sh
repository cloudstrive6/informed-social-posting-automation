#!/bin/bash
# Joins the drawn parts, adds music and effects, sets the level -> final.mp4. No keys. assemble.sh <parts>
set -euo pipefail
cd "$(dirname "$0")"; PY="$RUNNER_TEMP/a/bin/python"
node camera-plan.mjs
"$PY" build_audio.py > /dev/null; "$PY" mix.py narration.wav | tee -a "$GITHUB_STEP_SUMMARY"
for p in $(seq 0 $(($1 - 1))); do echo "file 'part-$p.mp4'"; done > parts.txt
I=$(ffmpeg -hide_banner -i audio/mix.wav -af loudnorm=print_format=json -f null - 2>&1 | python3 -c "import sys,json,re;print(json.loads(re.search(r'\{[^{}]*\}', sys.stdin.read(), re.S).group(0))['input_i'])")
G=$(python3 -c "print(round(-14 - float('$I'), 2))")
ffmpeg -v error -y -f concat -safe 0 -i parts.txt -i audio/mix.wav -vf format=yuv420p -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:v libx264 -crf 16 -preset slow -af "volume=${G}dB,alimiter=limit=0.84:level=false" -c:a aac -b:a 192k -ar 48000 -shortest -movflags +faststart final.mp4
"$PY" white_check.py final.mp4      # the parts are already in TV range; a second conversion once made every film grey
python3 - <<'P'
import json, subprocess
want = json.load(open("timeline.json"))["dur"]
s = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_packets", "-show_entries", "stream=width,height,r_frame_rate,nb_read_packets", "-of", "json", "final.mp4"], capture_output=True, text=True, check=True).stdout)["streams"][0]
n, need = int(s["nb_read_packets"]), round(want * 60)
assert (s["width"], s["height"], s["r_frame_rate"]) == (1080, 1920, "60/1"), "the film has the wrong size or frame rate"
assert abs(n - need) <= 3, f"the film has {n} frames and needs {need}"
print("film:", n, "frames, 1080x1920 at 60")
P
echo "mix was $I LUFS, gain $G dB" | tee -a "$GITHUB_STEP_SUMMARY"
