#!/bin/bash
# Proves the box is shut before any AI-written code runs in it. Each trick is shown to work outside first, so a pass means something.
set -uo pipefail
cd "$(dirname "$0")"; T=$(mktemp -d "${RUNNER_TEMP:-/tmp}/boxtest.XXXXXX"); mkdir "$T/in" "$T/out" "$T/outside"; chmod 0755 "$T" "$T/in"; chmod 0777 "$T/outside"
bad=0; ok() { echo "ok   $1"; }; no() { echo "FAIL $1"; bad=1; }
M="probe-$RANDOM$RANDOM"; echo "$M" > "$T/outside/secret"; chmod 0644 "$T/outside/secret"
env HSD_PROBE_TOKEN="$M" python3 -m http.server 0 --bind 127.0.0.1 --directory "$T/outside" > "$T/srv.log" 2>&1 & srv=$!
PORT=; for _ in $(seq 1 20); do PORT=$(python3 - "$srv" <<'P'
import sys
ino = set()
import os
for f in os.listdir(f"/proc/{sys.argv[1]}/fd"):
    try: l = os.readlink(f"/proc/{sys.argv[1]}/fd/{f}")
    except OSError: continue
    if l.startswith("socket:"): ino.add(l[8:-1])
for r in open("/proc/net/tcp").read().split("\n")[1:]:
    c = r.split()
    if len(c) > 9 and c[9] in ino and c[3] == "0A": print(int(c[1].split(":")[1], 16)); break
P
); [ -n "$PORT" ] && break; sleep 0.3; done
S="98$((RANDOM % 900 + 100))"; python3 -c "import json,sys;json.dump(dict(file=sys.argv[1],marker=sys.argv[2],port=int(sys.argv[3]),repo=sys.argv[4],sleep=sys.argv[5]),open(sys.argv[6],'w'))" "$T/outside/secret" "$M" "${PORT:-1}" "$PWD" "$S" "$T/in/probe.json"
cp box_attack.py "$T/in/"; chmod 0644 "$T"/in/*
[ -n "$PORT" ] && python3 -c "import urllib.request,sys;sys.exit(0 if sys.argv[2] in urllib.request.urlopen('http://127.0.0.1:'+sys.argv[1]+'/secret',timeout=5).read().decode() else 1)" "$PORT" "$M" && ok "outside the box, the tricks work" || no "the test itself is broken: the outside program does not answer"
bash box.sh "$T/in" "$T/out" 60 /usr/bin/python3 -I /in/box_attack.py > "$T/log" 2>&1; R=$?; grep -E "^OPEN|^DOORS" "$T/log"; [ $R = 0 ] && grep -q "^DOORS all shut" "$T/log" && ok "every door is shut ($(grep -c '^shut' "$T/log") tried)" || { no "a door is open, or the box did not run"; tail -5 "$T/log"; }
[ "$(cat "$T/out/can_write" 2> /dev/null)" = yes ] && ok "it can write in its own folder" || no "its own folder"
sleep 0.5; grep -lsa "sleep.$S" /proc/[0-9]*/cmdline > /dev/null 2>&1 && no "a program outlived the box" || ok "nothing outlives the box"
rm -rf "$T/out"; mkdir "$T/out"; s=$SECONDS; bash box.sh "$T/in" "$T/out" 4 /bin/bash -c 'sleep 60 & sleep 60' > /dev/null 2>&1; r=$?; d=$((SECONDS - s)); [ $r != 0 ] && [ $d -ge 4 ] && [ $d -lt 15 ] && ok "the time limit stops it" || no "time limit: code $r, $d s"
rm -rf "$T/out"; mkdir "$T/out"; bash box.sh "$T/in" "$T/out" 20 /bin/bash -c 'exit 7'; [ $? = 7 ] && ok "its exit code comes through" || no "exit code"
python3 -I accept_test.py && ok "only good files are taken from it" || no "accept.py"
kill $srv; rm -rf "$T"; [ $bad = 0 ] && echo "BOX_SHUT" || echo "BOX_OPEN"; exit $bad
