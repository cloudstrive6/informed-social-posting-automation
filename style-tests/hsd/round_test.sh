#!/bin/bash
# round.sh with a stand-in for Claude: which build is filmed for each run of verdicts? No keys. bash round_test.sh
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; mkdir -p "$T/style-tests/hsd" "$T/node_modules/.bin"; cp "$H/round.sh" "$T/style-tests/hsd/"
printf '#!/bin/bash\ncase "$2" in verdict) exit "$CODE" ;; trim) exit 1 ;; fix) [ "${BADFIX:-}" != "$N" ] ;; moment) echo 1.00 ;; esac\n' > "$T/node_modules/.bin/tsx"; chmod +x "$T/node_modules/.bin/tsx"
export RUNNER_TEMP=$T GITHUB_OUTPUT=$T/o GITHUB_STEP_SUMMARY=$T/s; cd "$T/style-tests/hsd"
try() { # verdicts, the round whose build must be filmed (0: none), the round whose correction fails
  rm -rf scenes work sheets good "$T/o"; local got=0; export N=0 BADFIX=${3:-}
  for CODE in $1; do N=$((N + 1)); export CODE N; rm -rf scenes; mkdir -p scenes work sheets; echo "$N" > scenes/n; echo "$N" > work/n; : > sheets/sheet01.jpg
    bash round.sh review "$N" > /dev/null 2>&1 || break
    if tail -1 "$T/o" | grep -qx next=film; then got=$(cat scenes/n); [ "$(cat work/n)" = "$got" ] || got=mixed; break; fi; done
  [ "$got" = "$2" ] || { echo "FAIL verdicts $1 filmed build $got, not $2"; exit 1; }; }
try "0" 1; try "3 0" 2; try "3 3" 2; try "3 4 4" 1; try "5 4 4" 1; try "4 4 4" 0; try "4 4 3" 3; try "3 5 4" 1; try "3 4 5" 1; try "3 5 5" 1; try "5 5 3" 3; try "5 3" 2; try "4 5 0" 3; try "4 3" 2
try "3" 1 1; try "5" 1 1; try "4" 0 1; try "3 4" 1 2
echo "round tests passed"
