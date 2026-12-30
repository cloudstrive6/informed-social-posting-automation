"""No-post only. Match the whole reviewed data packet, including numbers and shots."""
import hashlib
import json
import os
from pathlib import Path

# Source and independent manuscript review for this exact draft only.
# This does not convey release approval. An edit needs another source review.
REVIEWED = {"26e738d4226a1b700284f0110f785243f1d5a621dcc97933a685188fd98e2234": "27208318"}

def validate(raw):
    if not raw or len(raw.encode())>45000:
        raise ValueError("Missing or oversized reviewed brief")
    data=json.loads(raw.encode("utf-8"))
    canonical=json.dumps(data,sort_keys=True,separators=(',',':')).encode()
    digest=hashlib.sha256(canonical).hexdigest()
    if digest not in REVIEWED or REVIEWED[digest]!=data['pmid']:
        raise ValueError("No exact medical review record")
    shots=data["plan"]
    if len(data["lines"])!=16 or len(shots)!=64:
        raise ValueError("Incomplete story")
    sequence=[s[0] for s in shots]
    stages=[s.split('.')[0] for s in sequence]
    if len(set(stages))<10 or len(set(sequence))<30 or len({tuple(s[:2]) for s in shots})!=64:
        raise ValueError("Shot variety")
    if len({tuple(sequence[i:i+4]) for i in range(61)})!=61 or any(len(set(stages[i:i+5]))==1 for i in range(60)):
        raise ValueError("Repeated sequence")
    return data

if __name__=="__main__":
    data=validate(os.environ.pop("REVIEW_PACKET",""))
    Path("packet.json").write_text(json.dumps(data),encoding="utf8")
    Path("sitting.txt").write_text("\n".join(data["lines"]),encoding="utf8")
