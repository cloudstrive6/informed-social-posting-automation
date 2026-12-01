"""Flat space voice, inside the GPU Sandbox. Reads requests from the job and writes each take to /tmp/takes.

The job must approve this start before anything heavy is loaded. Each start makes its own random boot ID, and the job only
ever approves the first one. So after a crash, restart or interruption, even if old input is sent again, the new start
isn't approved and ends normally within START_WAIT seconds, without loading the model. It also ends when the job goes
away, and at its deadline. Output lines hold numbers and IDs only. Modal's own lifetime limit doesn't depend on any of this.
"""
import hashlib
import json
import os
import re
import secrets
import select
import signal
import sys
import threading
import time
from pathlib import Path

BUILD = "2-7936080b-f0dee2d5-da3ce9e0-86478e40-cfg2.0-steps10"
MODEL, REFS, OUT = Path("/vol/model-7936080b"), Path("/vol/refs"), Path("/tmp/takes")
REF_FILES = {"prompt.wav": "f0dee2d5d40b94f5676d5dae418c2836771bff430559970106189ecbbac77af1",
             "prompt.txt": "da3ce9e0398aaa8ee2d6f6862df47fe8cd977e3365437a6ee213e3b29bc5ba8f",
             "full.wav": "86478e4004c0348cd089dcf5559fff6daf33de842723ea5f20d7186cd631f4ce"}
MAX_WORDS, MAX_CHARS, MAX_BYTES = 60, 600, 18_000_000
START_WAIT, IDLE_WAIT, TAKE_SECONDS = 20, 45, 90       # for approval, for the next request, and for one take


def say(**line):
    print(json.dumps(line), flush=True)


def check_files(folder, want):
    for name, sha in want.items():
        p = Path(folder) / name
        if not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest() != sha:
            raise RuntimeError("a voice file isn't the approved one")


def check_request(text, seed):
    if not isinstance(text, str) or not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed < 1_000_000:
        raise ValueError("bad request")
    if not 1 <= len(text.split()) <= MAX_WORDS or len(text) > MAX_CHARS or not re.fullmatch(r"[A-Za-z0-9 .,;:?!'\"()-]+", text):
        raise ValueError("bad request")


class Inbox:
    """Lines from the job, or None when it has gone or stays quiet for too long."""

    def __init__(self, fd=0):
        self.fd, self.buf = fd, b""

    def line(self, seconds):
        end = time.monotonic() + seconds
        while b"\n" not in self.buf:
            left = end - time.monotonic()
            if left <= 0 or not select.select([self.fd], [], [], left)[0]:
                return None
            data = os.read(self.fd, 65536)
            if not data:
                return None
            self.buf += data
        row, _, self.buf = self.buf.partition(b"\n")
        return json.loads(row)


def approved(inbox, boot):
    """True only if the job approves this exact start. An approval for another start, even sent again, is refused."""
    say(boot=boot)
    row = inbox.line(START_WAIT)
    return isinstance(row, dict) and row.get("approve") == boot


def load():
    check_files(REFS, REF_FILES)                    # before the model is loaded
    os.environ["HF_HUB_OFFLINE"] = "1"
    import torch
    from voxcpm import VoxCPM
    before = torch.get_default_dtype()
    torch.set_default_dtype(torch.bfloat16)         # as in the approved takes
    try:
        return VoxCPM.from_pretrained(str(MODEL), load_denoiser=False, optimize=False, device="cuda", local_files_only=True)
    finally:
        torch.set_default_dtype(before)


def make(model, prompt, text, seed, path):
    import soundfile as sf
    import torch
    torch.manual_seed(seed)
    wav = model.generate(text=text, prompt_wav_path=str(REFS / "prompt.wav"), prompt_text=prompt,
                         reference_wav_path=str(REFS / "full.wav"), cfg_value=2.0, inference_timesteps=10)
    part = path.with_suffix(".part")
    sf.write(str(part), wav, model.tts_model.sample_rate, format="WAV", subtype="FLOAT")
    if part.stat().st_size > MAX_BYTES:             # so the job never downloads more than this
        part.unlink()
        raise ValueError("the take is too long")
    os.replace(part, path)


def too_long(*_):
    raise TimeoutError


def serve(inbox, model, prompt):
    OUT.mkdir(parents=True, exist_ok=True)
    while (row := inbox.line(IDLE_WAIT)) is not None:
        began, n = time.monotonic(), row["n"]
        try:
            check_request(row["text"], row["seed"])
            signal.signal(signal.SIGALRM, too_long)
            signal.alarm(TAKE_SECONDS)
            try:
                make(model, prompt, row["text"], row["seed"], OUT / f"{int(n)}.wav")
            finally:
                signal.alarm(0)
        except Exception as e:                      # one bad or slow take fails on its own
            say(n=n, failed="time" if isinstance(e, TimeoutError) else "error", render_s=round(time.monotonic() - began, 2))
            continue
        say(n=n, seed=row["seed"], text_sha=hashlib.sha256(row["text"].encode()).hexdigest(),
            wav_sha=hashlib.sha256((OUT / f"{int(n)}.wav").read_bytes()).hexdigest(), render_s=round(time.monotonic() - began, 2))


def main():
    left = float(sys.argv[1]) - time.time()
    if left <= 0:                                   # started again after the job's time had passed
        return
    stop = threading.Timer(left, os._exit, (0,))
    stop.daemon = True
    stop.start()
    inbox = Inbox()
    if not approved(inbox, secrets.token_hex(16)):
        return
    began = time.monotonic()
    try:
        model = load()
        prompt = (REFS / "prompt.txt").read_text(encoding="utf-8").strip()
    except Exception as e:                          # a load error ends normally, so nothing restarts it
        say(load_failed=type(e).__name__)
        return
    say(ready=True, build=BUILD, load_s=round(time.monotonic() - began, 1))
    serve(inbox, model, prompt)


if __name__ == "__main__":
    main()
