"""Flat space voice on Modal. Nothing here is ever deployed, and nothing has a web address.

Each job starts a temporary app, which Modal stops when the job's connection ends, and one Sandbox at a time inside it.
Modal gives every Sandbox a hard maximum lifetime, and hard processor and memory limits. Modal's docs say a Sandbox
finishes when its program ends. A Function is different: Modal restarts it after a crash. Only python/flat_voice*.py uses
this file. Nothing private is in it, the image or the logs. If a voice file or the model is missing or different, nothing
is made: there's no other voice to fall back to.
"""
from pathlib import Path

import modal

NAME = "informed-flat-voice"                      # the temporary apps and the volume
REV = "7936080b41163874f38610f46f438e2c0757f9fd"  # openbmb/VoxCPM2, the revision the approved takes were made with
BUILD = "2-7936080b-f0dee2d5-da3ce9e0-86478e40-cfg2.0-steps10"   # the worker says this, and the caller refuses anything else
# (request, hard limit) for processor cores and memory in MiB. flat_voice_cost.py works out costs from the hard limits.
GPU_CPU, GPU_MEMORY = (1.0, 2.0), (8192, 16384)
MODEL_CPU, MODEL_MEMORY = (1.0, 2.0), (2048, 4096)
HERE = Path(__file__).resolve().parent


def image():
    """The same pins as the tested cloud narrator this copies. torchcodec must match torch, and the second install repeats
    the torch pins so nothing else can swap them. Only setup builds this. Daily jobs use the finished image's ID."""
    return (
        modal.Image.debian_slim(python_version="3.11")
        .apt_install("ffmpeg", "libsndfile1")
        .pip_install("torch==2.10.0", "torchaudio==2.10.0", index_url="https://download.pytorch.org/whl/cu128")
        .pip_install("torch==2.10.0", "torchaudio==2.10.0", "torchcodec==0.17.0", "voxcpm==2.0.3", "transformers==5.23.0",
                     "soundfile", "numpy", "huggingface_hub", extra_index_url="https://download.pytorch.org/whl/cu128")
        .env({"HF_HUB_DISABLE_TELEMETRY": "1"}))


def volume():
    return modal.Volume.from_name(NAME, create_if_missing=True)


def gpu_sandbox(app, built, seconds, deadline):
    """The voice. It has no network and can't change the volume. Modal ends it after `seconds`, whatever runs inside."""
    return modal.Sandbox.create(
        "python", "-u", "/app/flat_voice_worker.py", str(int(deadline)), app=app, gpu="L4", timeout=seconds, cpu=GPU_CPU, memory=GPU_MEMORY,
        image=built.add_local_file(HERE / "flat_voice_worker.py", "/app/flat_voice_worker.py"), block_network=True, runtime="gvisor",
        volumes={"/vol": volume().with_mount_options(read_only=True)})


def model_sandbox(app, built, seconds):
    """Puts the pinned model on the volume and checks every file, with no GPU. Modal ends it after `seconds`."""
    return modal.Sandbox.create(
        "python", "-u", "/app/flat_voice_model.py", app=app, timeout=seconds, cpu=MODEL_CPU, memory=MODEL_MEMORY,
        image=built.add_local_file(HERE / "flat_voice_model.py", "/app/flat_voice_model.py"), volumes={"/vol": volume()})
