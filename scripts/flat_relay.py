"""No model login here. All content goes only to the dedicated encrypted verifier."""
import base64
import json
from pathlib import Path
import re
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
from private_relay import ask


def main():
    task = json.load(sys.stdin)
    images = task.pop("images")
    if not isinstance(images, list) or len(images) > 90:
        raise ValueError("image count")
    task["labels"] = [item["label"] for item in images]
    research = task["name"] in ("flat-topic-check", "flat-fact-check", "flat-medical", "flat-scenes")
    with tempfile.TemporaryDirectory() as temp:
        paths = []
        size = 0
        for i, image in enumerate(images):
            content = base64.b64decode(image["jpeg"], validate=True)
            size += len(content)
            if size > 20_000_000 or not content.startswith(b"\xff\xd8\xff"):
                raise ValueError("invalid image")
            path = Path(temp) / f"frame-{i}.jpg"
            path.write_bytes(content)
            paths.append(path)
        result = ask(json.dumps(task, ensure_ascii=False), images=paths, medical=True,
                     search=research, timeout=1500)
    if result["searched"] is not research:
        raise ValueError("research mismatch")
    if research:
        # Only the dedicated private verifier can issue this signed-in-context, claim-bound evidence.
        if (result["searches"] < 2 or not re.fullmatch("[0-9a-f]{64}", result["evidenceDigest"])
                or len(set(result["opened"])) < 2):
            raise ValueError("incomplete source verification")
    print(json.dumps(result))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        raise SystemExit("Handoff held: " + type(exc).__name__) from None
