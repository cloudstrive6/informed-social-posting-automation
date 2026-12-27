#!/bin/bash
# Runs one command sealed off, for code that an AI wrote:  box.sh <in folder> <out folder> <seconds> <command...>
# It sees only system programs, /in (read only), /blender (read only, when BLENDER_DIR is set) and /out (the one place it can write).
# No network, no keys, no repo, no home folder, no other processes. When it ends or its time is up, everything it started dies with it.
# On a cloud machine root builds the walls and the command runs inside them as a user of its own (BOX_UID) that owns nothing and has no
# rights. BOX_LOCAL=1 leaves that second user out, for tests on a PC without root.
set -euo pipefail
IN=$(realpath "$1"); OUT=$(realpath "$2"); SECS=$3; shift 3; U=${BOX_UID:-61000}
[ -d "$IN" ] && [ -d "$OUT" ] || { echo "box: folders are missing" >&2; exit 90; }
args=(--unshare-ipc --unshare-pid --unshare-net --unshare-uts --die-with-parent --new-session --clearenv --setenv PATH /usr/bin:/bin --setenv HOME /tmp --setenv LANG C.UTF-8 --setenv PYTHONDONTWRITEBYTECODE 1
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/sbin /sbin --symlink usr/lib /lib --symlink usr/lib64 /lib64 --ro-bind-try /etc/ld.so.cache /etc/ld.so.cache
  --tmpfs /usr/local --remount-ro /usr/local --proc /proc --dev /dev --perms 1777 --size 1073741824 --tmpfs /tmp --ro-bind "$IN" /in --bind "$OUT" /out --chdir /tmp --hostname box)
[ -z "${BLENDER_DIR:-}" ] || args+=(--ro-bind "$(realpath "$BLENDER_DIR")" /blender)
args+=(--remount-ro /)
if [ "${BOX_LOCAL:-}" = 1 ]; then exec timeout --signal=KILL "$SECS" /usr/bin/bwrap --unshare-user "${args[@]}" --cap-drop ALL -- "$@"; fi
[ "$(id -u)" != "$U" ] && ! getent passwd "$U" > /dev/null || { echo "box: its user number is taken" >&2; exit 91; }
left() { for _ in 1 2 3 4 5 6 7 8 9 10; do sudo pkill -KILL -u "$U" || true; pgrep -u "$U" > /dev/null || return 0; sleep 0.5; done; echo "box: something is still running" >&2; return 1; }
left || exit 92
sudo chown "$U:$U" "$OUT"; sudo chmod 0700 "$OUT"; R=0
# the time limit is on root's side, so killing this script never leaves the sealed program running
sudo env -i PATH=/usr/bin:/bin timeout --signal=KILL "$SECS" /usr/bin/bwrap "${args[@]}" --cap-drop ALL --cap-add CAP_SETUID --cap-add CAP_SETGID --cap-add CAP_SETPCAP -- \
  /usr/bin/setpriv --reuid="$U" --regid="$U" --clear-groups --no-new-privs --inh-caps=-all --ambient-caps=-all --bounding-set=-all \
  /usr/bin/prlimit --nproc=512 --fsize=314572800 --core=0 -- "$@" < /dev/null || R=$?
left || exit 92
sudo chown -R --no-dereference "$(id -u):$(id -g)" "$OUT"; exit "$R"
