#!/bin/bash
# The arm, name, loop and flicker checks, each tried on a planted fault inside Blender, side by side. No keys, no Claude. bash build_test.sh <blender>
set -euo pipefail
cd "$(dirname "$0")"; D=$(mktemp -d); trap 'rm -rf "${D:?}"' EXIT; W() { command -v cygpath > /dev/null && cygpath -m "$1" || echo "$1"; }; pids=()
for t in lib people; do mkdir "$D/$t"; "$1" -b --factory-startup -P "${t}_test.py" -- assets/person_kit.npz - "$(W "$D/$t")" > "$D/$t.log" 2>&1 & pids+=($!); done
bad=0; for p in "${pids[@]}"; do wait "$p" || bad=1; done
grep -hE "TESTS (passed|FAILED)|^FAIL" "$D"/*.log || true
[ "$bad" = 0 ] && [ "$(cat "$D"/*.log | grep -c "TESTS passed")" = 2 ] || { tail -n 15 "$D"/*.log; exit 1; }
echo "build tests passed"
