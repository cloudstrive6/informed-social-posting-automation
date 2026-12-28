#!/bin/bash
# Tools for the maker's jobs, pinned. tools.sh page | blender | sound. It gets no key.
set -euo pipefail
cd "$(dirname "$0")"
ff() { command -v ffmpeg > /dev/null || { timeout 600 sudo apt-get update -qq -o Acquire::Retries=3; timeout 600 sudo apt-get install -y -qq -o Acquire::Retries=3 ffmpeg > /dev/null; }; }
case "$1" in
  page) npm ci --ignore-scripts > /dev/null; ff; C=$(command -v google-chrome); echo "HSD_CHROME=$C" >> "$GITHUB_ENV" ;;
  blender)
    timeout 600 sudo apt-get update -qq -o Acquire::Retries=3; timeout 600 sudo apt-get install -y -qq -o Acquire::Retries=3 bubblewrap libegl1 libgl1 libxi6 libxxf86vm1 libxfixes3 libxrender1 libxkbcommon0 libsm6 > /dev/null
    F="$RUNNER_TEMP/blender.tar.xz"; N=blender-4.5.10-linux-x64.tar.xz; ok=
    for base in https://download.blender.org/release https://mirrors.ocf.berkeley.edu/blender/release https://mirror.clarkson.edu/blender/release https://download.blender.org/release; do
      curl -sSfL --proto '=https' --proto-redir '=https' --connect-timeout 20 --max-time 600 -o "$F" "$base/Blender4.5/$N" || { sleep 5; continue; }
      # the hash Blender published for this file; only a file with this hash is ever used, wherever it came from
      echo "198a4248b38899af661aa9241cebd746394eaddbfafbeb53152440de80b118f7  $F" | sha256sum -c --quiet - && { ok=1; break; }
    done
    [ -n "$ok" ] || { echo "Blender could not be downloaded"; exit 1; }
    mkdir -p "$RUNNER_TEMP/blender"; tar -xf "$F" -C "$RUNNER_TEMP/blender" --strip-components=1 --no-same-owner; rm "$F" ;;
  sound)
    ff; awk '/^(numpy|scipy|soundfile|cffi|pycparser|typing-extensions)==/{p=1} /^[a-zA-Z]/&&!/^(numpy|scipy|soundfile|cffi|pycparser|typing-extensions)==/{p=0} p' ../../python/flat_voice_lock.txt > "$RUNNER_TEMP/sound.lock"
    python3 -m venv "$RUNNER_TEMP/a"; "$RUNNER_TEMP/a/bin/pip" install -q --no-cache-dir --no-deps --require-hashes --only-binary=:all: -r "$RUNNER_TEMP/sound.lock"
    "$RUNNER_TEMP/a/bin/pip" check; "$RUNNER_TEMP/a/bin/python" -c "import numpy, scipy.signal, soundfile" ;;
  *) exit 2 ;;
esac
