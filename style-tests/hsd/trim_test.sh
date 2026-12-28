#!/bin/bash
# One faulty sign never costs the film, and never stays in it; anything worse still stops it. Uses made-up words. No keys. bash trim_test.sh
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT; T="$H/../../node_modules/.bin/tsx"; command -v cygpath > /dev/null && export HSD_DIR=$(cygpath -m "$D") || export HSD_DIR=$D
export NEED_LOOK=1
set_up() { # signs, painted words, screen errors, findings
  mkdir -p "$D/work" "$D/scenes"; rm -f "$D/work/left_out.json"
  node - "$@" <<'JS'
const fs = require('fs'), d = process.env.HSD_DIR, w = (f, x) => fs.writeFileSync(`${d}/${f}`, JSON.stringify(x)), [signs, painted, errors, findings] = process.argv.slice(2).map(x => JSON.parse(x));
w('script.json', { title: 'T', shots: [{ s: 0, lab: 'Your heart', text: 'It pumps about 5 liters each minute. Your heart never stops.', key: ['pumps'], care: 'none', note: 'At rest' }], picture_facts: [], cover: { words: 'Your heart' }, medicines: [], key_warning: '', topic: {} });
w('timeline.json', { dur: 4, shots: [{ s: 0, lab: 'Your heart', note: 'At rest', t0: 0, t1: 4, words: [[0.1, 'It', ''], [0.4, 'pumps', 'k']] }] });
w('scenes/build_report.json', { errors: [], warnings: [] }); w('scenes/screen_report.json', { errors, warnings: [] }); w('scenes/person.json', null); w('work/recent_people.json', []);
w('scenes/shots.json', { shots: [{ id: 'a1', tags: signs.map(t => ({ t, at: [0, 0, 0], t0: 1, t1: 2 })) }] }); w('scenes/signs.json', signs.map(text => ({ t0: 1, t1: 2, text })));
w('work/look.json', { findings, lines: [{ n: 1, shows: 'yes', why: '' }], painted, cover: { t: 1, why: '' } });
JS
}
is() { local v=0; "$T" "$H/maker.mjs" verdict > "$D/out" 2>&1 || v=$?; [ "$v" = "$1" ] || { echo "FAIL $2: verdict $v, not $1"; cat "$D/out"; exit 1; }; }
trims() { local v=0; "$T" "$H/maker.mjs" trim > "$D/out" 2>&1 || v=$?; [ "$v" = "$1" ] || { echo "FAIL $2: trim $v, not $1"; cat "$D/out"; exit 1; }; }
left() { [ "$(node -p "JSON.stringify(require('$HSD_DIR/scenes/signs.json').map(x=>x.text))")" = "$1" ] && [ "$(node -p "JSON.stringify(require('$HSD_DIR/scenes/shots.json').shots[0].tags.map(x=>x.t))")" = "$1" ] || { echo "FAIL: the wrong signs are left"; exit 1; }; }
case "${1:-all}" in all|a)
  set_up '["About 5 liters"]' '["ABOUT 5 LITERS","Your heart","AT REST","InforMed","pumps","LITERS","It pumps","YOUR","Your hearts","1.3 s shot a1","minute."]' '[]' '[]'; is 0 "our own words read back"
  set_up '["5 liters","Cures heart disease","About 5 liters","Heart stops"]' '["5 LITERS","CURES HEART DISEASE","ABOUT 5 LITERS"]' '[]' '[]'; is 4 "two bad signs"; trims 0 "two bad signs"; is 3 "after leaving them out"; left '["About 5 liters"]' ;; esac
case "${1:-all}" in all|b)
  set_up '["Sugar feeds worms"]' '[]' '[]' '[]'; node -e "const fs=require('fs'),f=process.env.HSD_DIR+'/script.json',d=JSON.parse(fs.readFileSync(f));d.shots=['Sugar feeds worms.','It does not.'].map((text,s)=>({s,lab:'Your heart',text,key:[],care:'none'}));fs.writeFileSync(f,JSON.stringify(d))"; is 4 "a belief denied in the next shot"
  set_up '["About 5 liters"]' '["cures"]' '[]' '[]'; is 4 "a claim in the picture"; trims 1 "a claim in the picture"
  for w in '9 liters' 'unsafe' '治愈' 'heart cure'; do set_up '["About 5 liters"]' "[\"$w\"]" '[]' '[]'; is 4 "stray $w"; done
  set_up '["5 liters"]' '[]' '["shot a1: the frame is one flat colour at 1 s"]' '[]'; is 4 "a flat frame too"; trims 1 "a flat frame too"
  set_up '["5 liters"]' '[]' '[]' '[{"kind":"safety","shot":"a1","t":1,"what":"x","fix":"y"}]'; is 4 "a safety finding too"; trims 1 "a safety finding too"; left '["5 liters"]'
  set_up '["About 5 liters"]' '["ABOUT 5 LITERS"]' "[\"shot a1: the tag 'About 5 liters' points at something far outside the picture\"]" '[]'; is 4 "a lost sign"; trims 0 "a lost sign"; is 3 "a lost sign left out"; left '[]' ;; esac
case "${1:-all}" in all|c)
  # a name the script asks for: its absence blocks, and it is never the sign that is left out. The program's own note on scale is ours
  name() { node -e "const fs=require('fs'),d=process.env.HSD_DIR;for(const f of ['script','timeline']){const p=d+'/'+f+'.json',x=JSON.parse(fs.readFileSync(p));x.shots[0].names=['Iron'];fs.writeFileSync(p,JSON.stringify(x))}"; }
  set_up '["Iron","Simplified, not to scale"]' '["IRON","SIMPLIFIED, NOT TO SCALE"]' '[]' '[]'; name; is 0 "a name that is shown"
  set_up '["About 5 liters"]' '[]' '[]' '[]'; name; is 4 "a missing name"; grep -q sign-name-missing "$D/out"; trims 1 "a missing name"
  set_up '["Iron"]' '[]' '[]' '[]'; name; node -e "const fs=require('fs'),f=process.env.HSD_DIR+'/scenes/signs.json';fs.writeFileSync(f,JSON.stringify([{t0:1,t1:1.9,text:'Iron'}]))"; is 4 "a name up too short"
  set_up '["Iron"]' '[]' "[\"shot a1: the tag 'Iron' points at something far outside the picture\"]" '[]'; name; is 4 "a lost name"; trims 1 "a lost name"; left '["Iron"]' ;; esac
echo "left-out sign tests passed (${1:-all})"
