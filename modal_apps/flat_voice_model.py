"""Flat space voice, inside setup's CPU Sandbox: puts the pinned model on the volume and checks every file.

It always asks for every file, so a run that stopped halfway is repaired the next time. Files that are already right
aren't downloaded again. It prints one fixed line, and only when every model and voice file is the approved one.
"""
import hashlib
import sys
from pathlib import Path

REV = "7936080b41163874f38610f46f438e2c0757f9fd"
MODEL, REFS = Path(f"/vol/model-{REV[:8]}"), Path("/vol/refs")
MODEL_FILES = {
    "model.safetensors": "f7f964cfa9da23653baec6e6f7750719977ad944ed9f95fe52fe3a620506891d",
    "audiovae.pth": "94b5d51e107e0507d4acc976cfdadb64edd6fd06d1f751dadbf2fd1594274bf1",
    "config.json": "405f0dcd92f7feba6011ed4eac5c8d4f74cba9712f07fd5cfa3063bbdd95402c",
    "special_tokens_map.json": "068594063e37662c02b21acf42ebb334ef6a74fb810e68a2368f88f08351de76",
    "tokenization_voxcpm2.py": "84489ea32b6ee0cae22ed5480cacb6df85c46624c3119be9a2021c3649a12729",
    "tokenizer.json": "f8984687e4a92a3503d521396d454b7d68e9fdaab2a0288eb3536c7c1aa4bc20",
    "tokenizer_config.json": "e78a3ebb48a0b9437efd1823b6b726c823da89e49dd8bcc90c02419d9baa772b"}
REF_FILES = {"prompt.wav": "f0dee2d5d40b94f5676d5dae418c2836771bff430559970106189ecbbac77af1",
             "prompt.txt": "da3ce9e0398aaa8ee2d6f6862df47fe8cd977e3365437a6ee213e3b29bc5ba8f",
             "full.wav": "86478e4004c0348cd089dcf5559fff6daf33de842723ea5f20d7186cd631f4ce"}
DONE = "MODEL AND VOICE FILES APPROVED"


def wrong(folder, want):
    """The names of files that are missing or different."""
    bad = []
    for name, sha in want.items():
        p, h = Path(folder) / name, hashlib.sha256()
        if p.is_file():
            with p.open("rb") as f:
                while block := f.read(1 << 24):
                    h.update(block)
        if h.hexdigest() != sha:
            bad.append(name)
    return bad


def main(fetch=None):
    if wrong(REFS, REF_FILES):                      # the cheap check first
        return 1
    if fetch is None:
        from huggingface_hub import snapshot_download as fetch
    for name in wrong(MODEL, MODEL_FILES):          # a damaged file would otherwise be kept
        (MODEL / name).unlink(missing_ok=True)
    fetch("openbmb/VoxCPM2", revision=REV, local_dir=str(MODEL), allow_patterns=list(MODEL_FILES))
    if wrong(MODEL, MODEL_FILES):
        return 1
    print(DONE, flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
