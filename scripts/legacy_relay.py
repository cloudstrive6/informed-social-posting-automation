"""Encrypted transport for legacy editorial roles. No shell, model login, or publication."""
from pathlib import Path
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from private_relay import ask

if __name__ == "__main__":
    try:
        task = json.load(sys.stdin)
        if task["name"] not in {"content-strategist", "carousel-designer", "social-copywriter", "fact-checker",
                                "performance-analyst", "quality-coach", "trend-scout", "growth-strategist",
                                "playlist-curator", "editor-in-chief", "ops-engineer"} or task["labels"]:
            raise ValueError("Unsupported task")
        reply = ask(json.dumps(task, ensure_ascii=False), search=task["name"] in {"fact-checker", "trend-scout", "growth-strategist"}, medical=True, timeout=1500)
        print(json.dumps(reply))
    except Exception as exc:
        raise SystemExit("Legacy handoff held: " + type(exc).__name__) from None
