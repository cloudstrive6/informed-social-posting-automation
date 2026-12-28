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
# the hook text: clear of the label and every sign, whole for its time and gone after, and a thing or a head behind it is reported. The same film without one has none of this
for v in short long high; do cp -r "$D/page" "$D/$v"; node - "$(W "$D/$v")" $v <<'JS'
const fs = require('fs'), [d, v] = process.argv.slice(2), T = JSON.parse(fs.readFileSync(d + '/timeline.json')), P = JSON.parse(fs.readFileSync(d + '/scenes/shots.json'));
T.dur = 2; T.shots.length = 1; P.shots.length = 1; P.scenes.length = 1; T.hook = { text: v === 'long' ? 'Extraordinarily complicated neurotransmitters communicate throughout everybody' : 'Your blood is red', t0: 0, t1: 1.5 };
if (v === 'high') for (const c of P.shots[0].cam) { c[1][2] = .55; c[2][2] = .25; }
fs.writeFileSync(d + '/timeline.json', JSON.stringify(T)); fs.writeFileSync(d + '/scenes/shots.json', JSON.stringify(P));
JS
done; pids=(); for v in short long high; do HSD_KIT="${HSD_KIT:-$K}" HSD_PPTR="${HSD_PPTR:-$P}" node "$D/$v/render.mjs" check > "$D/$v.log" 2>&1 & pids+=($!); done
for p in "${pids[@]}"; do wait "$p" || { cat "$D"/{short,long,high}.log; exit 1; }; done
node - "$(W "$D")" <<'JS'
const d = process.argv[2], R = v => require(`${d}/${v}/scenes/screen_report.json`), hooks = v => [...R(v).errors, ...R(v).warnings].filter(x => /hook text/.test(x)), bad = [];
for (const v of ['short', 'long']) { if (hooks(v).length) bad.push(`${v}: ` + hooks(v)); if (R(v).errors.length) bad.push(`${v}: ` + R(v).errors); const h = R(v).samples.map(x => x.hook);
  if (!h.some(Boolean) || R(v).samples.some(x => (x.t < 1.5) !== !!x.hook)) bad.push(`${v}: the hook is not up for exactly its time`);
  for (const x of h.filter(Boolean)) if (x.top < x.label || x.bottom > 645 || x.left < 60 || x.right > 1020 || x.px < 48 || x.signs) bad.push(`${v}: the hook sits badly ` + JSON.stringify(x)); }
if (!hooks('high').length || R('high').errors.length) bad.push('a thing behind the hook was not reported, or stopped the film: ' + R('high').errors);
if (R('page').samples.some(x => x.hook)) bad.push('a film without a hook has one');
if (bad.length) { console.log('FAIL', bad.join('; ')); process.exit(1); } console.log('HOOK TESTS passed');
JS
echo "build tests passed"
