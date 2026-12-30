"""One encrypted fixed no-post task. No model credentials or posting keys."""
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from private_relay import ask

def check(send):
    task=dict(name="hsd-control",system="Fixed test only",input="informed-hero-v1",schema={},labels=["test frame"])
    reply=send(json.dumps(task),images=["config/trailers/subscribers-thumb.jpg"],medical=True)
    out=json.loads(reply["answer"])
    if (out.get("verdict")!="unsupported" or out.get("frame") is not True or
        sorted(out.get("verified",[]))!=["33567185","35441470"]):
        raise ValueError("Cloud readiness withheld")
    print("PASS Grok negative control and Codex frame reading. No publishing.")

if __name__=="__main__":
    check(ask)
