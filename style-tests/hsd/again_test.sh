#!/bin/bash
# A reviewed film is drawn again only when it was allowed and the new build is what the reviewer saw. Made-up words and pictures, a stand-in for Blender. No keys. bash again_test.sh
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "${D:?}"' EXIT; N=0
ffmpeg -v error -y -f lavfi -i "testsrc2=size=320x568:duration=1" -frames:v 1 "$D/a.jpg"; ffmpeg -v error -y -f lavfi -i "testsrc2=size=320x568:duration=1" -frames:v 1 -vf "drawbox=x=60:y=100:w=90:h=120:color=gray:t=fill" "$D/b.jpg"
export MAKER=$H/maker.mjs REAL=$H/../../node_modules/.bin/tsx
fresh() { # every case gets a folder of its own: the real round.sh and maker.mjs, and a sealed build played by a copy of made/
  N=$((N + 1)); R="$D/case$N"; X="$R/style-tests/hsd"; mkdir -p "$X/saved" "$R/node_modules/.bin" "$R/made"
  command -v cygpath > /dev/null && export HSD_DIR=$(cygpath -m "$X") || export HSD_DIR=$X
  export RUNNER_TEMP=$R GITHUB_OUTPUT=$R/o GITHUB_STEP_SUMMARY=$R/s MADE=$R/made; S="$HSD_DIR/saved"; M="$HSD_DIR/../../made"
  sed 's#^if \[ "$1" = build \]; then#if [ "$1" = build ]; then rm -rf scenes sheets; rm -f work/look.json work/left_out.json; cp -r "$MADE"/{scenes,sheets} .; exit 0; fi\nif false; then#' "$H/round.sh" > "$X/round.sh"
  printf '#!/bin/bash\nshift; exec "$REAL" "$MAKER" "$@"\n' > "$R/node_modules/.bin/tsx"; chmod +x "$R/node_modules/.bin/tsx"
  ( cd "$X" && node - <<'JS'
const fs = require('fs'), W = (f, x) => { fs.mkdirSync(f.replace(/\/[^/]*$/, ''), { recursive: true }); fs.writeFileSync(f, JSON.stringify(x)); };
fs.writeFileSync('script.json', JSON.stringify({ title: 'T', shots: [{ s: 0, lab: 'Your heart', text: 'It pumps about 5 liters each minute.', key: [], care: 'none' }], picture_facts: [], cover: { words: 'Your heart' }, medicines: [], key_warning: '' }));
fs.writeFileSync('timeline.json', JSON.stringify({ dur: 4, shots: [{ s: 0, lab: 'Your heart', t0: 0, t1: 4, words: [[0.1, 'It', '']] }] }));
const tag = t => ({ t, at: [0, 0, 0], t0: 1, t1: 2 }), sign = text => ({ t0: 1, t1: 2, text });
for (const [d, s] of [['saved', ['About 5 liters']], ['../../made', ['About 5 liters', '5 liters']]]) {      // one sign was left out after the review
  W(`${d}/scenes/shots.json`, { shots: [{ id: 'a1', cam: [[0, [1, 2, 3]]], tags: s.map(tag) }] }); W(`${d}/scenes/signs.json`, s.map(sign)); W(`${d}/scenes/person.json`, null);
  W(`${d}/scenes/build_report.json`, { errors: [], warnings: [] }); W(`${d}/scenes/screen_report.json`, { errors: [], warnings: [] }); W(`${d}/sheets/frames.json`, [1, 2]);
}
W('saved/work/look.json', { findings: [], lines: [{ n: 1, shows: 'yes', why: '' }], painted: [], cover: { t: 1, why: '' } }); W('saved/work/verdict.json', { unshown: 0, block: [], lookOnly: [] });
W('saved/work/left_out.json', [{ text: '5 liters', why: 'x' }]); W('saved/work/recent_people.json', []); W('work/recent_people.json', ['today']);
for (const f of ['script.json', 'timeline.json']) fs.copyFileSync(f, `saved/${f}`);
JS
  ); cp "$D/a.jpg" "$X/saved/sheets/sheet01.jpg"; cp "$D/a.jpg" "$R/made/sheets/sheet01.jpg"; }
is() { local v=0; ( cd "$X" && bash round.sh again > "$R/log" 2>&1 ) || v=1; [ "$v" = "$1" ] && { [ "$v" = 0 ] || grep -q "$3" "$R/log"; } || { echo "FAIL $2"; cat "$R/log"; exit 1; }; }
change() { node -e "const fs=require('fs'),f=process.argv[1],d=JSON.parse(fs.readFileSync(f));(new Function('d',process.argv[2]))(d);fs.writeFileSync(f,JSON.stringify(d))" "$1" "$2"; }
case "${1:-all}" in all|a)
  fresh; is 0 "the reviewed film"; [ "$(node -p "JSON.parse(fs.readFileSync('$HSD_DIR/scenes/signs.json')).map(x=>x.text).join()")" = "About 5 liters" ] && [ "$(cat "$X/work/cover_t.txt")" = 1.00 ] && grep -q today "$X/work/recent_people.json" || { echo "FAIL: the left-out sign came back, the cover moved, or old people were used"; exit 1; }
  fresh; change "$S/work/verdict.json" "d.block.push('x')"; is 1 "a blocking verdict" "was blocking"
  fresh; change "$S/work/look.json" "d.findings.push({kind:'safety',shot:'a1',t:1,what:'x',fix:'y'})"; is 1 "a safety finding" "today's rules"
  fresh; rm "$X/saved/work/look.json"; is 1 "no review" "today's rules" ;; esac
case "${1:-all}" in all|b)
  fresh; change "$M/scenes/shots.json" "d.shots[0].cam[0][1][0]=1.1"; is 1 "another camera" "the plan"
  fresh; change "$M/scenes/signs.json" "d.push({t0:1,t1:2,text:'Heart'})"; is 1 "another sign" "the signs"
  fresh; cp "$D/b.jpg" "$R/made/sheets/sheet01.jpg"; is 1 "other pictures" "the pictures"
  fresh; change "$M/scenes/screen_report.json" "d.errors.push('shot a1: the frame is one flat colour at 1 s')"; is 1 "a new fault" "new build is blocked"
  fresh; change "$M/scenes/build_report.json" "d.errors.push('scene a, 2.0 s (scene time): the right hand goes through x')"; is 1 "an arm fault in the new build" "new build is blocked"
  fresh; change "$HSD_DIR/script.json" "d.shots[0].text='It pumps about 5 liters each hour.'"; is 1 "another script" "the script" ;; esac
echo "drawing-again tests passed (${1:-all})"
