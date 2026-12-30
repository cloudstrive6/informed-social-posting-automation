"""Synthetic camera geometry only. No script, voice, account, release or data store."""
import json,runpy
from pathlib import Path
data=dict(ep="sitting",source="Camera test",title="Lens test",lines=["Camera geometry | Test"]*16,
          charts={},joints={},plan=[["studio.desk","wide",""],["studio.rise","side",""],["studio.walk","feet",""],["clock.half","push",""]]*16)
Path("packet.json").write_text(json.dumps(data))
Path("timing.json").write_text(json.dumps({"sitting":[n*1800+v for n in range(16) for v in [0,450,840,1170]]+[28800]}))
runpy.run_path(str(Path(__file__).with_name("assemble.py")),run_name="__main__")
