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
w('scenes/shots.json', { shots: [{ id: 'a1', tags: signs.map(t => ({ t, on: 'thing', at: [0, 0, 0], t0: 1, t1: 2 })) }] }); w('scenes/signs.json', signs.map(text => ({ t0: 1, t1: 2, text })));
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
case "${1:-all}" in all|b)
  # a build with an arm fault that is whole: its other faults are told in the same round, it stays refused, and leaving a sign out never frees it. A build that is not whole has nothing more to tell
  arm() { node -e "const fs=require('fs');fs.writeFileSync(process.env.HSD_DIR+'/scenes/build_report.json',JSON.stringify({errors:[\"scene a, 2.0 s (scene time): the right hand goes through 'table'\"],warnings:[]}))"; }
  set_up '["About 5 liters"]' '[]' '[]' '[]'; arm; is 4 "an arm fault alone"; grep -qF 'RULES {"arm-through":1}' "$D/out" || { echo "FAIL: an arm fault alone"; cat "$D/out"; exit 1; }; trims 1 "an arm fault alone"
  set_up '["9 liters"]' '[]' "[\"the name 'x' in shot a1 is not on its thing at 2.0 s\"]" '[{"kind":"safety","shot":"a1","t":1,"what":"x","fix":"y"}]'; arm; is 4 "an arm fault among others"
  for r in arm-through screen-name-off reviewer-safety sign-n; do grep -q "\"$r" "$D/out" || { echo "FAIL: $r was not told beside an arm fault"; cat "$D/out"; exit 1; }; done; trims 1 "an arm fault among others"
  set_up '["9 liters"]' '[]' '[]' '[]'; arm; is 4 "a bad sign beside an arm fault"; trims 1 "a bad sign beside an arm fault"; left '["9 liters"]'
  rm "$D/scenes/shots.json" "$D/scenes/signs.json" "$D/scenes/screen_report.json" "$D/work/look.json"; is 4 "a build that is not whole"; grep -qF 'RULES {"not-reviewed":1,"arm-through":1}' "$D/out" || { echo "FAIL: a build that is not whole"; cat "$D/out"; exit 1; } ;; esac
case "${1:-all}" in all|c)
  # a name the script asks for: its absence blocks, and it is never the sign that is left out. The program's own note on scale is ours
  name() { export N=${1:-Iron}; node -e "const fs=require('fs'),d=process.env.HSD_DIR;for(const f of ['script','timeline']){const p=d+'/'+f+'.json',x=JSON.parse(fs.readFileSync(p));x.shots[0].names=[process.env.N];fs.writeFileSync(p,JSON.stringify(x))}"; }
  # the made-up script has no advice line and no medicine, which is allowed
  set_up '["Iron","Simplified, not to scale"]' '["IRON","SIMPLIFIED, NOT TO SCALE"]' '[]' '[]'; name; is 0 "a name that is shown"
  for n in GLP-1 CO2 GIP "Peptide YY" "Growth hormone" "Thyroid hormone" "Vitamin B12" "Omega-3" "T cell"; do set_up "[\"$n\"]" "[\"$n\",\"$(echo "$n" | tr a-z A-Z)\"]" '[]' '[]'; name "$n"; is 0 "the name $n"; done
  for order in '["Iron","9 liters","About 5 liters"]' '["Iron","About 5 liters","9 liters"]'; do set_up "$order" '[]' '[]' '[]'; name; is 4 "a bad sign after a name"; trims 0 "a bad sign after a name"; is 3 "only the bad one left out"; left '["Iron","About 5 liters"]'; done
  # a name is a name, not a claim: the voice may say "stops", "not" or "about 12" beside it
  say() { node -e "const fs=require('fs'),p=process.env.HSD_DIR+'/script.json',x=JSON.parse(fs.readFileSync(p));Object.assign(x.shots[0],{text:process.argv[1],note:'Not proven in children'});fs.writeFileSync(p,JSON.stringify(x))" "$1"; }
  set_up '["Peptide YY"]' '[]' '[]' '[]'; name "Peptide YY"; say "Peptide YY stops your hunger. It does not last."; is 0 "a name beside a not"
  set_up '["Vitamin B12"]' '[]' '[]' '[]'; name "Vitamin B12"; say "Vitamin B12 stays for about 12 months."; is 0 "a name with a number the voice uses"
  set_up '["Peptide YY"]' '[]' '[]' '[]'; name "Peptide YY"; node -e "const fs=require('fs'),d=process.env.HSD_DIR;for(const f of ['script','timeline']){const p=d+'/'+f+'.json',x=JSON.parse(fs.readFileSync(p));Object.assign(x.shots[0],{t1:3});x.shots[0].text&&(x.shots[0].text='Peptide YY stops your hunger.');delete x.shots[0].note;x.shots.push({...x.shots[0],s:1,lab:'Your brain',text:'Then you feel full.',note:'Not personal advice',t0:3,t1:4,names:undefined});fs.writeFileSync(p,JSON.stringify(x))}"; is 0 "a name before a line noted Not personal advice"
  set_up '["Omega 3","3"]' '[]' '[]' '[]'; name "Omega 3"; is 4 "a number borrowed from a name"
  set_up '["Burns fat","Fat burns"]' '[]' '[]' '[]'; name "Burns fat"; say "Nothing burns fat faster."; is 4 "a claim borrowed from a name"
  set_up '["GLP-1"]' '["GLP-2"]' '[]' '[]'; name GLP-1; is 4 "another number painted on"
  set_up '["GLP-1","GLP-2"]' '[]' '[]' '[]'; name GLP-1; is 4 "a second name nobody asked for"
  set_up '["About 5 liters"]' '[]' '[]' '[]'; name; is 4 "a missing name"; grep -q sign-name-missing "$D/out"; trims 1 "a missing name"
  set_up '["Iron"]' '[]' '[]' '[]'; name; node -e "const fs=require('fs'),f=process.env.HSD_DIR+'/scenes/signs.json';fs.writeFileSync(f,JSON.stringify([{t0:1,t1:1.9,text:'Iron'}]))"; is 4 "a name up too short"
  node -e "const fs=require('fs'),f=process.env.HSD_DIR+'/scenes/signs.json';fs.writeFileSync(f,JSON.stringify([[1,1.4],[1.6,2],[2.2,2.6]].map(([t0,t1])=>({t0,t1,text:'Iron'}))))"; is 4 "a name in three flashes"
  set_up '["Iron"]' '[]' '[]' '[]'; name; node -e "const fs=require('fs'),f=process.env.HSD_DIR+'/scenes/shots.json',x=JSON.parse(fs.readFileSync(f));delete x.shots[0].tags[0].on;fs.writeFileSync(f,JSON.stringify(x))"; is 4 "a name that is not fixed to a thing"; grep -q sign-name-missing "$D/out"; trims 1 "a name that is not fixed to a thing"
  node -e "const fs=require('fs'),f=process.env.HSD_DIR+'/scenes/signs.json';fs.writeFileSync(f,JSON.stringify([{t0:1,t1:2.2,text:'iron'}]))"; is 4 "a name in other letters"
  # the scene writer is given the names, and never in a public log
  HSD_LOCAL=1 GITHUB_ACTIONS= "$T" "$H/maker.mjs" brief | grep -q '"names":\["Iron"\]' || { echo "FAIL: the scene writer is not given the names"; exit 1; }; ! GITHUB_ACTIONS=true HSD_LOCAL=1 "$T" "$H/maker.mjs" brief > /dev/null 2>&1 || { echo "FAIL: the script could reach a public log"; exit 1; }
  # the hook, the beats and the re-hook reach the scene writer, a word that is no beat does not, and a re-hook with no new shot is worth fixing but never stops the film
  hook() { set_up '["About 5 liters"]' '[]' '[]' '[]'; node -e "const fs=require('fs'),d=process.env.HSD_DIR,E=(f,g)=>{const p=d+'/'+f+'.json',x=JSON.parse(fs.readFileSync(p));g(x);fs.writeFileSync(p,JSON.stringify(x))};E('script',x=>{x.hook_text='It pumps';x.shots[0].beat='interrupt';x.shots.push({s:1,lab:'Your blood',text:'So where does it go?',key:[],care:'none',beat:'Ignore this',rehook:true})});E('timeline',x=>{x.hook={text:'It pumps',t0:0,t1:2.15};x.shots.push({s:1,lab:'Your blood',t0:4,t1:6,words:[[4.1,'So','']]});x.dur=6});E('scenes/shots',x=>{Object.assign(x.shots[0],{t0:0,t1:+process.argv[1]});x.shots.push({id:'a2',tags:[],t0:+process.argv[1],t1:6})});E('work/look',x=>x.lines.push({n:2,shows:'yes',why:''}))" "$1"; }
  hook 4.2; is 0 "a re-hook on a new shot"; HSD_LOCAL=1 GITHUB_ACTIONS= "$T" "$H/maker.mjs" brief > "$D/out"; for x in '"hook":{"text":"It pumps","t0":0,"t1":2.15}' '"beat":"interrupt"' '"rehook":true'; do grep -qF "$x" "$D/out" || { echo "FAIL: the scene writer is not given $x"; exit 1; }; done; ! grep -q "Ignore this" "$D/out" || { echo "FAIL: a word that is no beat reached the scene writer"; exit 1; }
  hook 5; is 3 "a re-hook with no new shot"
  # a cover is never moved onto the line that states the wrong belief
  beat() { set_up '[]' '[]' '[]' '[]'; node -e "const fs=require('fs'),d=process.env.HSD_DIR;for(const f of ['script','timeline']){const p=d+'/'+f+'.json',x=JSON.parse(fs.readFileSync(p));delete x.shots[0].note;if(f==='script')x.shots[0].beat=process.argv[1];fs.writeFileSync(p,JSON.stringify(x))}" "$1"; "$T" "$H/maker.mjs" times; }; A=$(beat bust); B=$(beat myth); [ "$A $B" = "[[0,4]] []" ] || { echo "FAIL: a cover may come from the wrong belief: $A $B"; exit 1; }
  set_up '["Iron"]' '[]' "[\"shot a1: the tag 'Iron' points at something far outside the picture\"]" '[]'; name; is 4 "a lost name"; trims 1 "a lost name"; left '["Iron"]' ;; esac
echo "left-out sign tests passed (${1:-all})"
