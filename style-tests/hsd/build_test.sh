#!/bin/bash
# The arm, name, loop and flicker checks, each tried on a planted fault inside Blender, side by side. No keys, no Claude. bash build_test.sh <blender>
set -euo pipefail
cd "$(dirname "$0")"; D=$(mktemp -d); trap 'rm -rf "${D:?}"' EXIT; W() { command -v cygpath > /dev/null && cygpath -m "$1" || echo "$1"; }; pids=()
for t in lib people; do mkdir "$D/$t"; "$1" -b --factory-startup -P "${t}_test.py" -- assets/person_kit.npz - "$(W "$D/$t")" > "$D/$t.log" 2>&1 & pids+=($!); done
bad=0; for p in "${pids[@]}"; do wait "$p" || bad=1; done
grep -hE "TESTS (passed|FAILED)|^FAIL" "$D"/*.log || true
[ "$bad" = 0 ] && [ "$(cat "$D"/*.log | grep -c "TESTS passed")" = 2 ] || { tail -n 15 "$D"/*.log; exit 1; }
# names on the page: one is clear, one is under another sign, one is on a thing behind a wall, one is on a thing behind glass, four are on long, wide, half sunk and tiny things
mkdir -p "$D/page/scenes"; cp -r render.mjs player.js index.html fonts "$D/page/"; K=$(W "$PWD/node_modules"); P=$(node -p "require('url').pathToFileURL('$(W "$PWD/render.mjs")').href")
"$1" -b --factory-startup -P page_test.py -- assets/person_kit.npz - "$(W "$D/page/scenes")" "$(W "$D/page/timeline.json")" > "$D/page.log" 2>&1 || { tail -n 15 "$D/page.log"; exit 1; }
HSD_KIT="${HSD_KIT:-$K}" HSD_PPTR="${HSD_PPTR:-$P}" node "$D/page/render.mjs" check > "$D/check.log" 2>&1 || { cat "$D/check.log"; exit 1; }
node - "$(W "$D/page/scenes/screen_report.json")" <<'JS'
const E = require(process.argv[2]).errors, say = n => E.filter(x => x.startsWith(`the name '${n}'`)).join(), bad = [];
for (const n of ['Iron', 'Salt', 'Vessel', 'Gut wall', 'Sunk ends', 'Speck']) if (say(n)) bad.push('a clear name was refused: ' + say(n));
if (!/covered by other words/.test(say('Zinc'))) bad.push('a covered name passed'); if (!/hidden behind something/.test(say('Gold'))) bad.push('a name on a hidden thing passed');
if (!say('Nerve')) bad.push('a name far off its thing passed');
if (bad.length) { console.log('FAIL', bad.join('; ')); process.exit(1); } console.log('PAGE TESTS passed');
JS
echo "build tests passed"
