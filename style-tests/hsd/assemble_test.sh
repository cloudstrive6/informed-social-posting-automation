#!/bin/bash
# The last step, tried on a made-up film of 4 seconds before any Claude call is spent: the joining, the music, the effects, the level, the film checks and the packing. No keys. Needs tools.sh sound. bash assemble_test.sh
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT; export GITHUB_STEP_SUMMARY="$D/summary"
"$RUNNER_TEMP/a/bin/python" -B "$H/camera_audio_test.py"
cp "$H"/{assemble.sh,package.json,camera.js,camera-plan.mjs,build_audio.py,mix.py,white_check.py} "$D/"; mkdir -p "$D/audio" "$D/scenes"; cp "$H/audio/music.flac" "$D/audio/"; cd "$D"
echo '{"dur":4,"shots":[{"s":0,"t0":0,"t1":2,"words":[[0.2,"one","k"],[0.8,"two",""]]},{"s":1,"t0":2,"t1":4,"words":[[2.2,"three","k"]]}]}' > timeline.json
echo '{"shots":[{"id":"a1","t0":0,"t1":2},{"id":"b1","t0":2,"t1":4}],"sounds":[[0.5,"pop"],[1,"tick"],[2.5,"thud"],[3,"whoosh"]]}' > scenes/shots.json
ffmpeg -v error -y -f lavfi -i "sine=frequency=700:sample_rate=48000:duration=3.6" -af "tremolo=f=4:d=0.8" -ac 1 narration.wav
for p in 0 1 2 3; do ffmpeg -v error -y -f lavfi -i "testsrc2=size=1080x1920:rate=60:duration=1" -vf "drawbox=y=1250:w=iw:h=300:color=white:t=fill,format=yuv420p" -color_range tv -c:v libx264 -preset ultrafast "part-$p.mp4"; done
bash assemble.sh 4 > log 2>&1 || { echo "FAIL: the film could not be joined"; tail -n 8 log; exit 1; }
grep -q "^film: 240 frames, 1080x1920 at 60$" log || { echo "FAIL: the joined film is wrong"; cat log; exit 1; }
ffprobe -v error -select_streams a -show_entries stream=codec_name,sample_rate -of csv=p=0 final.mp4 | grep -q "aac,48000" || { echo "FAIL: the film has no sound"; exit 1; }
echo '{"title":"T","shots":[{"s":0,"lab":"Your heart","text":"It pumps blood.","care":"none"},{"s":1,"lab":"Your blood","text":"It carries oxygen.","care":"none"}],"picture_facts":[],"cover":{"words":"Your heart"},"medicines":[],"key_warning":""}' > script.json
echo '[{"t0":2.5,"t1":3.5,"text":"Oxygen"}]' > scenes/signs.json; ffmpeg -v error -y -i final.mp4 -frames:v 1 cover.jpg
command -v cygpath > /dev/null && export HSD_DIR=$(cygpath -m "$D") || export HSD_DIR=$D
COVER_T=1 "$H/../../node_modules/.bin/tsx" "$H/maker.mjs" pack "$HSD_DIR/final.mp4" "$HSD_DIR/cover.jpg" "$HSD_DIR/film" > log 2>&1 && [ "$(ls film | wc -l)" = 6 ] || { echo "FAIL: the film could not be packed"; cat log; exit 1; }
echo "joining test passed"
