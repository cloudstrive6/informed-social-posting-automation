#!/bin/bash
# The arm, name, loop and flicker checks, each tried on a planted fault inside Blender, side by side. No keys, no Claude. bash build_test.sh <blender>
set -euo pipefail
cd "$(dirname "$0")"; D=$(mktemp -d); trap 'rm -rf "${D:?}"' EXIT; W() { command -v cygpath > /dev/null && cygpath -m "$1" || echo "$1"; }; pids=()
node camera_test.mjs
for t in lib people; do mkdir "$D/$t"; "$1" -b --factory-startup -P "${t}_test.py" -- assets/person_kit.npz - "$(W "$D/$t")" > "$D/$t.log" 2>&1 & pids+=($!); done
bad=0; for p in "${pids[@]}"; do wait "$p" || bad=1; done
grep -hE "TESTS (passed|FAILED)|^FAIL" "$D"/*.log || true
[ "$bad" = 0 ] && [ "$(cat "$D"/*.log | grep -c "TESTS passed")" = 2 ] || { tail -n 15 "$D"/*.log; exit 1; }
# names on the page: one is clear, one is under another sign, one is on a thing behind a wall, one is on a thing behind glass, four are on long, wide, half sunk and tiny things
mkdir -p "$D/page/scenes"; cp -r render.mjs player.js camera.js index.html fonts "$D/page/"; K=$(W "$PWD/node_modules"); P=$(node -p "require('url').pathToFileURL('$(W "$PWD/render.mjs")').href")
"$1" -b --factory-startup -P page_test.py -- assets/person_kit.npz - "$(W "$D/page/scenes")" "$(W "$D/page/timeline.json")" > "$D/page.log" 2>&1 || { tail -n 15 "$D/page.log"; exit 1; }
HSD_KIT="${HSD_KIT:-$K}" HSD_PPTR="${HSD_PPTR:-$P}" node "$D/page/render.mjs" check > "$D/check.log" 2>&1 || { cat "$D/check.log"; exit 1; }
# The original name/occlusion fixture suppresses camera moves by design.
# Isolate a second copy with travel, lens moves and one same-set dolly.
cp -r "$D/page" "$D/edges"
node - "$(W "$D/edges")" <<'JS'
const fs=require('node:fs'), dir=process.argv[2];
const update=(file,modify)=>{
  const path=dir+'/'+file, data=JSON.parse(fs.readFileSync(path,'utf8'));
  modify(data.shots); fs.writeFileSync(path,JSON.stringify(data));
};
update('timeline.json',shots=>shots.forEach(s=>s.names=[]));
update('scenes/shots.json',shots=>{
  shots.forEach(s=>s.tags=[]);
  shots[1].focus='dial';
  shots[4].scene=shots[3].scene;
  shots[4].cam[0][1][1]=-4;
});
JS
HSD_KIT="${HSD_KIT:-$K}" HSD_PPTR="${HSD_PPTR:-$P}" node "$D/edges/render.mjs" edges all
node - "$(W "$D/page/scenes/screen_report.json")" <<'JS'
const E = require(process.argv[2]).errors, say = n => E.filter(x => x.startsWith(`the name '${n}'`)).join(), bad = [];
for (const n of ['Iron', 'Salt', 'Vessel', 'Gut wall', 'Sunk ends', 'Speck']) if (say(n)) bad.push('a clear name was refused: ' + say(n));
if (!/covered by other words/.test(say('Zinc'))) bad.push('a covered name passed'); if (!/hidden behind something/.test(say('Gold'))) bad.push('a name on a hidden thing passed');
if (!say('Nerve')) bad.push('a name far off its thing passed');
if (bad.length) { console.log('FAIL', bad.join('; ')); process.exit(1); } console.log('PAGE TESTS passed');
JS
# the hook text: clear of the label, whole and really drawn for its time, gone after. A thing or a sign behind it is reported and never stops a film, and every other check says the same as without it
for v in short long high sign turn plain; do cp -r "$D/page" "$D/$v"; node - "$(W "$D/$v")" $v <<'JS'
const fs = require('fs'), [d, v] = process.argv.slice(2), T = JSON.parse(fs.readFileSync(d + '/timeline.json')), P = JSON.parse(fs.readFileSync(d + '/scenes/shots.json'));
T.dur = 2; T.shots.length = 1; P.shots.length = 1; P.scenes.length = 1; if (v !== 'plain') T.hook = { text: v === 'long' ? 'Extraordinarily complicated neurotransmitters communicate throughout everybody' : 'Your blood is red', t0: 0, t1: 1.5 };
const s = P.shots[0], low = (a, b) => { for (const c of s.cam) { c[1][2] = a; c[2][2] = b; } };
if (v === 'high') low(.55, .25); if (v === 'sign') { low(.75, .45); s.tags[0].dy = -110; }
if (v === 'turn') { const c = s.cam[0]; s.tags = []; T.hook.t1 = 1.1; s.cam = [c, [1.13, c[1], c[2], c[3]], [1.15, c[1], [0, 5, 30], c[3]]]; }      // after the hook the shot is one empty colour: 2 looks of 5, and only 2 of 9 if the hook's own looks were counted in
fs.writeFileSync(d + '/timeline.json', JSON.stringify(T)); fs.writeFileSync(d + '/scenes/shots.json', JSON.stringify(P)); fs.mkdirSync(d + '/stills', { recursive: true });
JS
done; pids=(); one() { HSD_KIT="${HSD_KIT:-$K}" HSD_PPTR="${HSD_PPTR:-$P}" node "$D/$1/render.mjs" "${@:2}" > "$D/$1.log" 2>&1; }
for v in short long high sign turn; do one $v check & pids+=($!); done
for p in "${pids[@]}"; do wait "$p" || { cat "$D"/{short,long,high,sign,turn}.log; exit 1; }; done
one short still 0 & a=$!; one plain still 0 & b=$!; wait $a && wait $b || { cat "$D"/{short,plain}.log; exit 1; }
for v in short plain; do ffmpeg -v error -y -i "$D/$v/stills/s1.jpg" -vf "crop=940:232:70:392,format=gray" -f rawvideo "$D/$v.gray"; done
node - "$(W "$D")" <<'JS'
const fs = require('fs'), d = process.argv[2], R = v => JSON.parse(fs.readFileSync(`${d}/${v}/scenes/screen_report.json`)), hooks = v => [...R(v).errors, ...R(v).warnings].filter(x => /hook text/.test(x)), bad = [];
for (const v of ['short', 'long']) { if (hooks(v).length) bad.push(`${v}: ` + hooks(v)); if (R(v).errors.length) bad.push(`${v}: ` + R(v).errors);
  if (!R(v).samples.some(x => x.hook) || R(v).samples.some(x => (x.t < 1.5) !== !!x.hook)) bad.push(`${v}: the hook is not up for exactly its time`);
  for (const { t, hook: x } of R(v).samples.filter(x => x.hook)) if (x.top < x.label || x.bottom > 645 || x.left < 60 || x.right > 1020 || x.px < 48 || x.signs.length || (t < 1.3 && x.opacity !== 1)) bad.push(`${v}: the hook sits badly ` + JSON.stringify(x)); }
const white = v => fs.readFileSync(`${d}/${v}.gray`).filter(x => x > 250).length; if (white('short') < 15000 || white('plain') > 500) bad.push(`the hook is not in the first picture (${white('short')} and ${white('plain')} white points)`);
if (!hooks('high').some(x => /covers/.test(x)) || R('high').errors.length) bad.push('a thing behind the hook was not reported, or stopped the film: ' + R('high').errors);
if (!hooks('sign').some(x => /'Iron' sits under/.test(x)) || R('sign').errors.length) bad.push('a name under the hook was not reported, or stopped the film: ' + R('sign').errors);
if (!R('turn').errors.some(x => /one flat colour/.test(x))) bad.push('the hook hid an empty picture later in the shot');
if (R('page').samples.some(x => x.hook)) bad.push('a film without a hook has one');
if (bad.length) { console.log('FAIL', bad.join('; ')); process.exit(1); } console.log('HOOK TESTS passed');
JS
# the cover: a person cut to hips and legs is refused and the nearest whole one is taken; a good choice stays; when no picture can be a cover the choice stays and the film goes on. And the program's advice line is on the page
mkdir -p "$D/cover/scenes" "$D/cover/work"; cp -r render.mjs player.js camera.js index.html fonts assets "$D/cover/"; "$1" -b --factory-startup -P cover_test.py -- assets/person_kit.npz - "$(W "$D/cover/scenes")" "$(W "$D/cover/timeline.json")" > "$D/cover.log" 2>&1 || { tail -n 15 "$D/cover.log"; exit 1; }
echo '{"cover":{"words":"Your day"}}' > "$D/cover/script.json"; cp -r "$D/cover" "$D/stays"; cp -r "$D/cover" "$D/none"; pids=()
pick() { (cd "$D/$1"; echo "$2" > work/t; echo "$3" > work/times; HSD_KIT="${HSD_KIT:-$K}" HSD_PPTR="${HSD_PPTR:-$P}" node render.mjs covers script.json work/t work/times > log 2>&1); }
pick cover 1.00 '[[0,2],[2,4]]' & pids+=($!); pick stays 3.00 '[[0,2],[2,4]]' & pids+=($!); pick none 1.00 '[[0,1.9]]' & pids+=($!); for p in "${pids[@]}"; do wait "$p" || { cat "$D"/{cover,stays,none}/log; exit 1; }; done
grep -q "moved: the person is cut to a body without a head" "$D/cover/log" && awk '{exit !($1 > 2)}' "$D/cover/work/t" && grep -q "the chosen picture passes" "$D/stays/log" && grep -qx 3.00 "$D/stays/work/t" && grep -q "no picture passes" "$D/none/log" && grep -qx 1.00 "$D/none/work/t" || { echo "FAIL the cover check"; cat "$D"/{cover,stays,none}/{log,work/t}; exit 1; }
HSD_KIT="${HSD_KIT:-$K}" HSD_PPTR="${HSD_PPTR:-$P}" node "$D/stays/render.mjs" check > "$D/stays.log" 2>&1 || { cat "$D/stays.log"; exit 1; }
if grep -q "advice line" "$D/stays.log"; then echo "FAIL the advice line"; cat "$D/stays.log"; exit 1; fi
sed -i "s/TL.advice.text\] : \[\])\];/'' ] : [])];/" "$D/none/player.js"; HSD_KIT="${HSD_KIT:-$K}" HSD_PPTR="${HSD_PPTR:-$P}" node "$D/none/render.mjs" check > "$D/none.log" 2>&1 || true; grep -q "the advice line is not on screen" "$D/none.log" || { echo "FAIL a missing advice line passed"; exit 1; }; echo "COVER TESTS passed"
echo "build tests passed"
