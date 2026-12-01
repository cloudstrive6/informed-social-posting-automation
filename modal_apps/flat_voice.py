"""Flat space voice on Modal: one private class that turns one short text into one take. It has no web address.

Only python/flat_voice.py calls it, with the repo's own Modal token. The voice files and the model are on this app's own
private volume, put there by flat-voice-setup.yml. Nothing private is in this file, the image or the logs. If a voice
file or the model is missing or different, nothing is made: there's no other voice to fall back to.

    modal deploy modal_apps/flat_voice.py
    modal run modal_apps/flat_voice.py::warm      # puts the pinned model on the volume (CPU only)
"""
import modal

NAME = "informed-flat-voice"                    # the app and its volume
REV = "7936080b41163874f38610f46f438e2c0757f9fd"  # openbmb/VoxCPM2, the revision the approved takes were made with
MODEL, REFS = f"/vol/model-{REV[:8]}", "/vol/refs"
MODEL_FILES = {"model.safetensors": "f7f964cfa9da23653baec6e6f7750719977ad944ed9f95fe52fe3a620506891d",
               "audiovae.pth": "94b5d51e107e0507d4acc976cfdadb64edd6fd06d1f751dadbf2fd1594274bf1"}
REF_FILES = {"prompt.wav": "f0dee2d5d40b94f5676d5dae418c2836771bff430559970106189ecbbac77af1",
             "prompt.txt": "da3ce9e0398aaa8ee2d6f6862df47fe8cd977e3365437a6ee213e3b29bc5ba8f",
             "full.wav": "86478e4004c0348cd089dcf5559fff6daf33de842723ea5f20d7186cd631f4ce"}
BUILD = "1-7936080b-f0dee2d5-da3ce9e0-86478e40-cfg2.0-steps10"   # the caller refuses any other build
MAX_WORDS, MAX_CHARS, CALL_SECONDS = 60, 600, 240

app = modal.App(NAME)
vol = modal.Volume.from_name(NAME, create_if_missing=True)

# The same pins as the tested cloud narrator this copies. torchcodec must match torch, and the second install repeats
# the torch pins so nothing else can swap them. optimize=True needs a C compiler, so it stays off.
image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "libsndfile1")
    .pip_install("torch==2.10.0", "torchaudio==2.10.0", index_url="https://download.pytorch.org/whl/cu128")
    .pip_install("torch==2.10.0", "torchaudio==2.10.0", "torchcodec==0.17.0", "voxcpm==2.0.3", "transformers==5.23.0",
                 "soundfile", "numpy", "huggingface_hub", extra_index_url="https://download.pytorch.org/whl/cu128")
    .env({"HF_HUB_DISABLE_TELEMETRY": "1"})
)


def check_files(folder, want):
    import hashlib
    from pathlib import Path
    for name, sha in want.items():
        p, h = Path(folder) / name, hashlib.sha256()
        if not p.is_file():
            raise RuntimeError(f"{name} is missing: run flat-voice-setup")
        with p.open("rb") as f:
            while block := f.read(1 << 24):
                h.update(block)
        if h.hexdigest() != sha:
            raise RuntimeError(f"{name} isn't the approved file: run flat-voice-setup")


def check_request(text, seed):
    import re
    if not isinstance(text, str) or not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed < 1_000_000:
        raise ValueError("bad request")
    if not 1 <= len(text.split()) <= MAX_WORDS or len(text) > MAX_CHARS or not re.fullmatch(r"[A-Za-z0-9 .,;:?!'\"()-]+", text):
        raise ValueError("bad request")


@app.cls(gpu="L4", image=image, volumes={"/vol": vol}, timeout=CALL_SECONDS, scaledown_window=10, max_containers=1, retries=0)
class Voice:
    @modal.enter()
    def load(self):
        import os
        import time
        from pathlib import Path
        os.environ["HF_HUB_OFFLINE"] = "1"
        t = time.time()
        check_files(REFS, REF_FILES)                # before the model is loaded
        import torch
        from voxcpm import VoxCPM
        before = torch.get_default_dtype()
        torch.set_default_dtype(torch.bfloat16)     # as in the approved takes
        try:
            self.model = VoxCPM.from_pretrained(MODEL, load_denoiser=False, optimize=False, device="cuda", local_files_only=True)
        finally:
            torch.set_default_dtype(before)
        self.prompt = Path(REFS, "prompt.txt").read_text(encoding="utf-8").strip()
        self.load_s = round(time.time() - t, 1)

    @modal.method()
    def say(self, text: str, seed: int) -> dict:
        """One take, returned only to the caller."""
        import hashlib
        import io
        import time
        import soundfile as sf
        import torch
        check_request(text, seed)
        t = time.time()
        torch.manual_seed(seed)
        wav = self.model.generate(text=text, prompt_wav_path=f"{REFS}/prompt.wav", prompt_text=self.prompt,
                                  reference_wav_path=f"{REFS}/full.wav", cfg_value=2.0, inference_timesteps=10)
        out = io.BytesIO()
        sf.write(out, wav, self.model.tts_model.sample_rate, format="WAV", subtype="FLOAT")
        return {"build": BUILD, "seed": seed, "text_sha": hashlib.sha256(text.encode()).hexdigest(), "wav": out.getvalue(),
                "render_s": round(time.time() - t, 2), "load_s": self.load_s}


@app.function(image=image, volumes={"/vol": vol}, timeout=1800, max_containers=1, retries=0)
def warm() -> str:
    """Puts the pinned model on the volume once and checks it (CPU only). Safe to run again."""
    from huggingface_hub import snapshot_download
    try:
        check_files(MODEL, MODEL_FILES)
    except RuntimeError:
        snapshot_download("openbmb/VoxCPM2", revision=REV, local_dir=MODEL)
        check_files(MODEL, MODEL_FILES)
        vol.commit()
    check_files(REFS, REF_FILES)
    return "the model and the voice files are the approved ones"
