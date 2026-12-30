"""Assemble the wide review player from trusted code and data only."""
import base64,json,os,pathlib,shutil
P=pathlib.Path
here=P(__file__).resolve().parent
kit=here.parent/'hsd'
def assemble(data):
    ep=data['ep']
    if ep!='sitting':raise ValueError('unknown episode')
    times=json.loads(P('timing.json').read_text())[ep]
    if len(times)!=65 or times[0]!=0 or times[-1]!=28800 or min(b-a for a,b in zip(times,times[1:]))<150:raise ValueError('timing')
    names=[s.split('|')[0].strip() for s in data['lines']]
    meta=';FFMETADATA1\ntitle='+data['title']+'\nartist=InforMed\ncomment=Private review only\n'
    for j,n in enumerate(names):
        meta+=f'[CHAPTER]\nTIMEBASE=1/1000\nSTART={30000*j}\nEND={30000*(j+1)}\ntitle={n}\n'
    P('episode.ffmeta').write_text(meta,encoding='utf8')
    payload=json.dumps(dict(ep=ep,plan=data['plan'],names=names,timing=times,source=data['source'],charts=data['charts'],joints=data['joints'])).replace('<',r'\u003c')
    files=['opening','rooms','food','cast','studio','interior','special','director']
    js='\n'.join((here/(f+'.js')).read_text(encoding='utf8') for f in files)
    for f,typ in [('fonts/Oswald-Bold.ttf','font/ttf'),('assets/logo-white.png','image/png')]:
        js=js.replace(f.split('/')[-1],'data:'+typ+';base64,'+base64.b64encode((kit/f).read_bytes()).decode())
    three=P(os.environ.get('THREE_BUILD',kit/'node_modules/three/build'))
    for f in ['three.core.js','three.module.js']:
        body=base64.b64encode((three/f).read_bytes()).decode()
        if f=='three.core.js':core='data:text/javascript;base64,'+body
        else:module='data:text/javascript;base64,'+base64.b64encode((three/f).read_text(encoding='utf8').replace('./three.core.js',core).encode()).decode()
    js=js.replace("'../three.module.js'",repr(module))
    P('InforMed-'+ep+'.html').write_text('<!doctype html><body style="margin:0"><script>window.INFO='+payload+'</script><script type="module">'+js+'</script>',encoding='utf8')
if __name__=='__main__':assemble(json.loads(P('packet.json').read_text(encoding='utf8')))
