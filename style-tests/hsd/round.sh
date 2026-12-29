#!/bin/bash
# One round of making the scenes. The keys are given step by step in the workflow; "build" never gets one.
#   round.sh build            screens the file Claude wrote, builds it in the box, takes the result as data, measures and photographs it
#   round.sh review <1|2|3>   independent picture review, verdict, and a correction when one is needed and left. Writes next=fix|film for the workflow
#   round.sh again            rebuilds the reviewed scenes file in saved/ (an earlier run's report), and goes on only if it is still allowed and still the same. No Claude
set -euo pipefail
cd "$(dirname "$0")"; B=${RUNNER_TEMP:?}/box
faulted() { python3 -I -c "import json,sys;sys.exit(json.load(open('scenes/build_report.json'))['errors']==[])" 2> /dev/null; }          # a blocked build goes to its correction with or without a review
none() { echo "{\"errors\":[\"$1\"],\"warnings\":[]}"; }
# the cover's picture is measured: never a body without a head, and nothing on the face. A check that fails to run leaves the chosen second as it was
covers() { ../../node_modules/.bin/tsx maker.mjs times > work/cover_times.json && timeout 300 node render.mjs covers script.json work/cover_t.txt work/cover_times.json > cover_check.log 2>&1 && grep -m1 "^COVER_CHECK" cover_check.log | tee -a "$GITHUB_STEP_SUMMARY" || echo "the cover could not be checked, so the chosen picture stays" | tee -a "$GITHUB_STEP_SUMMARY"; }
if [ "$1" = build ]; then
  rm -rf scenes sheets "$B"; mkdir -p scenes work "$B/in" "$B/out"; rm -f work/look.json work/left_out.json work/verdict.json
  python3 -I screen_scenes.py work/scenes.py > work/screen.txt || true
  if grep -qx SCREEN_OK work/screen.txt; then
    cp run_scenes.py hsd_lib.py people.py assets/person_kit.npz timeline.json work/scenes.py "$B/in/"; chmod -R a+rX "$B/in"
    BLENDER_DIR="$RUNNER_TEMP/blender" bash box.sh "$B/in" "$B/out" 900 /blender/blender -b --factory-startup -P /in/run_scenes.py -- /in/person_kit.npz /in/timeline.json /out /in/scenes.py > work/build.log 2>&1 || true
    if python3 -I accept.py "$B/out" scenes && [ -s scenes/shots.json ]; then          # also a build with faults, when it is whole: the verdict still blocks it
      timeout 900 node render.mjs check > work/check.log 2>&1 || none "the built scenes could not be opened and measured" > scenes/screen_report.json
      timeout 900 node render.mjs sheet > work/sheet.log 2>&1 || rm -rf sheets
    fi
  else echo "the file was refused by the screen"; fi
  rm -rf "$B"; [ -s scenes/build_report.json ] || none "the scenes file was not built: it was refused by the screen, or Blender stopped" > scenes/build_report.json
elif [ "$1" = review ]; then
  N=$2; if ls sheets/sheet*.jpg > /dev/null 2>&1; then ../../node_modules/.bin/tsx maker.mjs look || { echo "the picture review failed"; [ -d good ] || faulted || exit 1; }; else echo "no pictures to review"; fi
  V=0; NEED_LOOK=1 ../../node_modules/.bin/tsx maker.mjs verdict || V=$?
  # only signs at fault: they are left out, and the film is judged again without them
  if [ "$V" = 4 ] && ../../node_modules/.bin/tsx maker.mjs trim; then V=0; NEED_LOOK=1 ../../node_modules/.bin/tsx maker.mjs verdict || V=$?; fi
  case "$V" in 0|3|4|5) ;; *) exit 1 ;; esac
  # the best build that may be filmed is kept (0 clean, 1 could look better, 2 a line is not shown), in case a later correction makes it worse
  case "$V" in 0) R=0 ;; 3) R=1 ;; 5) R=2 ;; *) R=9 ;; esac
  if [ "$R" != 9 ] && [ "$R" -le "$(cat good/rank 2> /dev/null || echo 9)" ]; then rm -rf good; mkdir good; cp -r scenes work good/; echo "$R" > good/rank; USE=this; else USE=good; fi
  D=film; if { { [ "$V" = 4 ] || [ "$V" = 5 ]; } && [ "$N" -lt 3 ]; } || { [ "$V" = 3 ] && [ "$N" = 1 ]; }; then
    if ../../node_modules/.bin/tsx maker.mjs fix; then D=fix; elif [ -d good ]; then echo "the correction failed, so the best build so far is used" | tee -a "$GITHUB_STEP_SUMMARY"; USE=good; else exit 1; fi
  fi
  echo "next=$D" >> "$GITHUB_OUTPUT"; echo "round $N: verdict $V, next: $D" | tee -a "$GITHUB_STEP_SUMMARY"
  if [ "$D" = film ]; then
    if [ ! -d good ]; then echo "This video must not be made: its last build is still blocked." | tee -a "$GITHUB_STEP_SUMMARY"; exit 1; fi
    [ "$USE" = this ] || { rm -rf scenes work; cp -r good/scenes good/work .; echo "the best earlier build is used" | tee -a "$GITHUB_STEP_SUMMARY"; }
    ../../node_modules/.bin/tsx maker.mjs moment > work/cover_t.txt; covers
  fi
elif [ "$1" = again ]; then
  M=../../node_modules/.bin/tsx; stop() { echo "This film may not be drawn again: $1." | tee -a "$GITHUB_STEP_SUMMARY"; exit 1; }
  fine() { V=0; NEED_LOOK=1 $M maker.mjs verdict || V=$?; if [ "$V" = 4 ] && $M maker.mjs trim; then V=0; NEED_LOOK=1 $M maker.mjs verdict || V=$?; fi; case "$V" in 0|3|5) ;; *) stop "$1" ;; esac; }
  python3 -I -c "import json,sys;sys.exit(json.load(open('saved/work/verdict.json'))['block']!=[])" || stop "its last review was blocking"
  [ ! -f work/recent_people.json ] || cp work/recent_people.json fresh_people.json          # the people of today's recent videos, not of the lost run's
  rm -rf scenes work sheets good; cp -r saved/scenes saved/work saved/sheets .; [ ! -f fresh_people.json ] || mv fresh_people.json work/recent_people.json; fine "the saved build is blocked by today's rules"
  for f in scenes/shots.json scenes/signs.json work/left_out.json; do [ ! -f "$f" ] || cp "$f" "saved/$f"; done          # a sign that today's rules leave out stays out
  bash "$PWD/round.sh" build; $M maker.mjs same || stop "the new build is not the reviewed one"
  fine "the new build is blocked"; $M maker.mjs moment > work/cover_t.txt; covers; echo "the reviewed film is ready to be drawn again" | tee -a "$GITHUB_STEP_SUMMARY"
else exit 2; fi
