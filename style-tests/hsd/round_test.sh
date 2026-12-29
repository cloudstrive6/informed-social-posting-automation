#!/bin/bash
# round.sh with a stand-in for Claude: which build is filmed for each run of verdicts? No keys. bash round_test.sh
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; mkdir -p "$T/style-tests/hsd" "$T/node_modules/.bin"; cp "$H/round.sh" "$T/style-tests/hsd/"
printf '#!/bin/bash\ncase "$2" in look) [ "${BADLOOK:-}" != "$N" ] ;; verdict) exit "$CODE" ;; trim) exit 1 ;; fix) [ "${BADFIX:-}" != "$N" ] ;; moment) echo 1.00 ;; esac\n' > "$T/node_modules/.bin/tsx"; chmod +x "$T/node_modules/.bin/tsx"
export RUNNER_TEMP=$T GITHUB_OUTPUT=$T/o GITHUB_STEP_SUMMARY=$T/s; cd "$T/style-tests/hsd"
try() { # verdicts, the round whose build must be filmed (0: none), the round whose correction fails
  rm -rf scenes work sheets good "$T/o"; local got=0; export N=0 BADFIX=${3:-}
  for CODE in $1; do N=$((N + 1)); export CODE N; rm -rf scenes; mkdir -p scenes work sheets; echo "$N" > scenes/n; echo "$N" > work/n; : > sheets/sheet01.jpg
    bash round.sh review "$N" > /dev/null 2>&1 || break
    if tail -1 "$T/o" | grep -qx next=film; then got=$(cat scenes/n); [ "$(cat work/cover_t.txt)" = 1.00 ] || got=nocover; [ "$(cat work/n)" = "$got" ] || got=mixed; break; fi; done
  [ "$got" = "$2" ] || { echo "FAIL verdicts $1 filmed build $got, not $2"; exit 1; }; }
try "0" 1; try "3 0" 2; try "3 3" 2; try "3 4 4" 1; try "5 4 4" 1; try "4 4 4" 0; try "4 4 3" 3; try "3 5 4" 1; try "3 4 5" 1; try "3 5 5" 1; try "5 5 3" 3; try "5 3" 2; try "4 5 0" 3; try "4 3" 2
try "3" 1 1; try "5" 1 1; try "4" 0 1; try "3 4" 1 2
# a review that fails: a clean first build stops the run, a build with faults goes on to its correction, and neither is ever filmed
unseen() { rm -rf scenes work sheets good "$T/o"; mkdir -p scenes work sheets; : > sheets/sheet01.jpg; [ "$1" = none ] || echo "{\"errors\":[$1],\"warnings\":[]}" > scenes/build_report.json; local r=stop; N=1 BADLOOK=1 CODE=4 BADFIX= bash round.sh review 1 > "$T/log" 2>&1 && r=$(tail -1 "$T/o"); [ "$r" = "$2" ] && [ ! -d good ] || { echo "FAIL a failed review of a build with errors [$1]: $r, not $2"; cat "$T/log"; exit 1; }; }
unseen '' stop; unseen none stop; unseen '"an arm goes through a table"' next=fix
# the build step: a whole build is measured and photographed even when it has faults, and one that is not whole is not. The box, the screen and the page are stand-ins; accept.py is the real one
cp "$H/accept.py" .; echo 'print("SCREEN_OK")' > screen_scenes.py; for f in run_scenes.py hsd_lib.py people.py timeline.json; do : > "$f"; done; mkdir -p assets; : > assets/person_kit.npz
echo 'cp "$MADE"/* "$2/"' > box.sh
echo "const fs = require('fs'); if (process.argv[2] === 'sheet') { fs.mkdirSync('sheets'); fs.writeFileSync('sheets/sheet01.jpg', ''); } else fs.writeFileSync('scenes/screen_report.json', '{}');" > render.cjs; sed -i 's/render\.mjs/render.cjs/g' round.sh
export MADE=$T/made; mkdir -p "$MADE"; python3 - "$MADE" <<'P'
import json, struct, sys
d = sys.argv[1]; j = b'{"asset": {}} '; j += b" " * (-len(j) % 4); b = struct.pack("<II", len(j), 0x4E4F534A) + j; open(d + "/a.glb", "wb").write(b"glTF" + struct.pack("<II", 2, 12 + len(b)) + b)
look = dict(bg="#fff", keyc="#fff", sky="#fff", ground="#fff", keyi=2, hemi=1, lamp=0, env=.1, keyp=[1, 2, 3])
json.dump(dict(fps=60, scenes=[dict(id="a", t0=0)], shots=[dict(id="s1", scene="a", t0=0, t1=3, cam=[[0, [0, 0, 0], [0, 1, 0], 30]], look=[[0, look]], focus=[])], sounds=[]), open(d + "/shots.json", "w"))
P
built() { echo "{\"errors\":[$1],\"warnings\":[]}" > "$MADE/build_report.json"; mkdir -p work; : > work/scenes.py; echo old > work/verdict.json; bash round.sh build > "$T/log" 2>&1 || { cat "$T/log"; exit 1; }; [ ! -f work/verdict.json ] || { echo "FAIL an old verdict was kept"; exit 1; }
  [ "$([ -f sheets/sheet01.jpg ] && [ -f scenes/screen_report.json ] && echo yes || echo no)" = "$2" ] || { echo "FAIL $3"; cat "$T/log"; exit 1; }; }
built '' yes "a clean build was not photographed"; built '"an arm goes through a table"' yes "a whole build with a fault was not photographed"; built '"the scenes file stopped with ValueError: x"' no "half a build was photographed"
rm "$MADE/a.glb"; built '"an arm goes through a table"' no "a build without its scene was photographed"
echo "round tests passed"
