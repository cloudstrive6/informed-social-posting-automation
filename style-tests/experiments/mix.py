import numpy as np,sys,pathlib as pl,json,re,subprocess as sp
from scipy.io.wavfile import write,read
from scipy.ndimage import uniform_filter1d as smooth
from scipy.signal import lfilter
sr=48000
def pcm(*args):
 return np.frombuffer(sp.check_output(['ffmpeg','-v','error',*args,'-ar','48000','-f','f32le','-']),np.float32)
def kw(x):
 a=lfilter([1.53512485958697,-2.69169618940638,1.19839281085285],[1,-1.69065929318241,.73248077421585],x,axis=0)
 return lfilter([1,-2,1],[1,-1.99004745483398,.99007225036621],a,axis=0)
def med(x):
 z=smooth(np.sum(kw(x)**2,axis=1),19200)[9600::4800];return np.median(z[z>np.max(z)/316])**.5
from pathlib import Path
assets=Path(__file__).resolve().parents[2]/'assets/flat'
lib=json.load(open(assets/'library.json'))
def cue(name):
 m=pcm('-i',str(assets/(name+'.flac')),'-af','bass=g=7:f=230,treble=g=2:f=4200','-ac','2').reshape(-1,2)
 units={o['name']:o for o in lib['pieces'][name]['units']}
 return m,units
def bed(v,m,units,i):
 music=np.zeros((len(v),2));pos=0
 for name in ['lead','start','m1'+'ab'[i%2],'m2'+'ba'[i%2],'link2','m3'+'ab'[i//2%2],'peak','calm','end']:
  for layer in [name]+([name+'.top1'] if name.startswith('m') else []):
   obj=units[layer];u=m[obj['at']:obj['at']+obj['frames']];st=pos-lib['preroll'];lo=max(st,0);hi=min(st+len(u),len(v))
   if hi>lo:music[lo:hi]+=u[lo-st:hi-st]*(1 if name==layer else .45)
  pos+=lib['bar']*units[name]['bars']
 e=np.sqrt(smooth(np.sum(kw(music)**2,axis=1),3100)+1e-9)
 music*=smooth(np.clip(np.median(e)/e,.07,22),830)[:,None]
 music*=med(v[:,None])/med(music)*10**(-19.4/20)
 t=np.arange(len(v))/sr
 music*=(np.clip(t/.45,0,1)*np.clip((60-t)/1.6,0,1))[:,None]
 fx=np.zeros_like(music)
 for start in [8,20,30,38,50,60]:
  u=np.linspace(-1,1,48000);a=np.random.default_rng(start+i).normal(size=len(u))
  a=smooth(a,16)*np.exp(-19*u*u)*.052
  fx[(start-1)*sr:start*sr]+=a[:,None]*np.stack([1-u,1+u],1)[:,::(-1 if start%3 else 1)]
 return music,fx
def voice(ep,i):
 f=ep+str(i)+'.wav';r,a=read(f)
 rate=np.clip(len(a)/r/26,.84,1.12)
 b=pcm('-i',f,'-af','highpass=f=68,atempo='+str(rate),'-ac','1')
 spots=np.flatnonzero(smooth(abs(b),2000)<.002)
 splits=[int(g[len(g)//2]) for g in np.split(spots,np.where(np.diff(spots)>1)[0]+1) if len(g)>4800 and g[0]>2400 and g[-1]<len(b)-2400]
 pause=int(max(0,27.6*sr-len(b))/max(1,len(splits)))
 c=np.concatenate([np.pad(g,(0,0 if j==len(splits) else min(pause,48000))) for j,g in enumerate(np.split(b,splits))])
 assert 14*sr<len(c)<29*sr,(ep,i,len(c)/sr)
 c=c*.145/med(c[:,None]);return np.pad(c,(int(.65*sr),30*sr-len(c)-int(.65*sr)))
ep='sitting'
vv=[];mm=[];ff=[]
cues=[cue('curious-a'),cue('curious-b')]
for i in range(8):
 v=np.concatenate([voice(ep,2*i),voice(ep,2*i+1)])
 m,f=bed(v,*cues[i%2],i)
 vv.append(v.astype('float32')); mm.append(m.astype('float32'));ff.append(f.astype('float32'))
vo=np.concatenate(vv)
old=np.concatenate(mm)
write(ep+'-vo.wav',sr,vo)
music=old.copy()
for cut in range(60,480,60):
 t=cut*sr;w=2*sr
 # Sustain the final phrase into the cue transition, preserving the bar grid.
 blend=np.interp(np.arange(-w,w)/sr,[-2,-1.5,-.2,0,.45,1],[0,.03,.95,1,.03,0])[:,None]
 sl=slice(t-w,t+w);tail=old[t-w-2*106560:t+w-2*106560]
 music[sl]=music[sl]*(1-blend)**.5+tail*blend**.5
music*=.74
write(ep+'-score.wav',sr,music)

mix=vo[:,None]+music+np.concatenate(ff)
sp.run(['ffmpeg','-v','error','-n','-f','f32le','-ar','48000','-ac','2','-i','-','-af','loudnorm=I=-14:TP=-1.9:LRA=7','-ar','48000','-c:a','aac','-b:a','160k','voice.m4a'],input=mix.astype('float32').tobytes(),check=True)
import numpy as np,json
from scipy.io.wavfile import read
plans=[ep]
timing={}
for ep in plans:
 rate,vo=read(ep+'-vo.wav')
 assert rate==48000 and len(vo)==480*rate
 rms=np.sqrt((vo.reshape(16,1800,-1)**2).mean(axis=-1))
 result=[]
 for ch,a in enumerate(rms):
  # Find a genuine speech gap near the middle change of idea.
  low=np.convolve(a,np.ones(7)/7,'same')
  start=11*60;end=17*60
  pauses=np.flatnonzero(low[start:end]<.0045)+start
  groups=[g for g in np.split(pauses,np.where(np.diff(pauses)>1)[0]+1) if len(g)>1]
  j=max(groups,key=lambda g:min(24,len(g))-.083*abs(g.mean()-828)) if groups else [840]
  frame=int(np.median(j))
  result.extend([ch*1800,ch*1800+450,ch*1800+frame,ch*1800+1170])
 assert min(np.diff(result+[28800]))>=150
 timing[ep]=result+[28800]
 print(ep,'insert cuts', [round(i/60%30,1) for i in result[2::4]])
json.dump(timing,open('timing.json','w'))
