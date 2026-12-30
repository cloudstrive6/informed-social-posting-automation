import os,json,pathlib as pl,sys
os.environ.update(HF_HUB_OFFLINE="1",TRANSFORMERS_OFFLINE="1",CUDA_VISIBLE_DEVICES="")
import torch,soundfile as sf,numpy as np
torch.set_num_threads(3)
from kokoro import KPipeline
pipe=KPipeline(lang_code="a",repo_id="hexgrad/Kokoro-82M",device="cpu")
for ep in sys.argv[1:]:
 lines=[i.split('|')[1].strip() for i in pl.Path(ep+'.txt').read_text(encoding='utf-8-sig').splitlines() if '|' in i]
 assert len(lines)==16
 for i,line in enumerate(lines):
  dest=pl.Path(ep+str(i)+'.wav')
  if dest.exists():raise FileExistsError('fresh voice directory required')
  a=np.concatenate([r.audio.numpy() for r in pipe(line,voice='af_heart',speed=.90)])
  nz=np.flatnonzero(abs(a)>.004)
  a=a[max(0,nz[0]-1300):nz[-1]+2600]
  sf.write(dest,a,24000)
  print(ep,i,round(len(a)/24000,2),flush=True)
