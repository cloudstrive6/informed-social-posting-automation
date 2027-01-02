// One deterministic clock in the browser, in every parallel render chunk and at mix time.
export const frameTime = (t,duration) => Math.min(duration-.001, Math.max(0,t));
export const smooth = u => (u = Math.min(1, Math.max(0, u)), u*u*(3-2*u));
const sub = (a,b) => a.map((x,i) => x-b[i]);
const norm = a => Math.hypot(...a);
const dot = (a,b) => a.reduce((v,x,i) => v+x*b[i],0);
const radius = key => Math.max(.001, norm(sub(key[1],key[2])));
const roundSubject = /dial|clock|watch|circle|round|ring|lens|rim|scale|disc|disk|gauge/i;
const board = /chart|board|graph|axis|plot|bar_|tableau|number|grid/i;

// Signed travel toward and away from the cut on the shared audio clock.
// Preserve direction across the edit, peak in speed at its centre, and
// cap the travel on short cues to avoid a sudden edge-of-frame jump.
export function cutMotion({start,end}, t, incoming) {
  const half=(end-start)/2;
  if (!(half>0) || t<=start || t>=end) return 0;
  const phase=1-Math.abs(t-(start+half))/half;
  return (incoming?-1:1)*Math.min(1,half/.32)*phase*phase;
}

export function cameraPlan(shots, timeline) {
  const joins = [], candidates = [];
  // Keep the reveal clear from anticipation through recognition. Use the same
  // guarded interval for the camera and its sound cue, including chunk renders.
  const beats = timeline.shots.flatMap(s => (s.words || []).filter(w => w[2] && Number.isFinite(w[0])).map(w => w[0]));
  const quiet = (start,end) => timeline.shots.some(s => s.t0 < end && s.t1 > start &&
    ((s.care && s.care !== 'none') || s.names?.length || s.rehook || s.beat === 'risk'));
  const protectedShot = (s,start,end) => board.test(s.focus) ||
    s.tags?.some(g => (g.t0 ?? s.t0) < end && (g.t1 ?? s.t1) > start);
  const cue = (start,end,pan,kind) => ({start,end,pan,kind});
  for(let i=1;i<shots.length;i++){
    const a=shots[i-1], b=shots[i], cut=b.t0;
    let half=Math.min(.32,(a.t1-a.t0)*.23,(b.t1-b.t0)*.23);
    for(const t of beats) half=Math.min(half,t>=cut?t-cut-.10:cut-t-.22);
    const start=cut-half,end=cut+half;
    if(half<.12 || Math.abs(a.t1-cut)>.002 || !a.cam?.length || !b.cam?.length ||
       quiet(start,end) || protectedShot(a,start,end) || protectedShot(b,start,end) ||
       (timeline.hook && start < timeline.hook.t1) || end > timeline.dur-.35) continue;
    const from=a.cam.at(-1), to=b.cam[0], same=a.scene===b.scene;
    const da=radius(from), db=radius(to);
    // Do not run through the subject when the eye crosses the line of action.
    if(same && dot(sub(from[1],from[2]),sub(to[1],to[2])) < .16*da*db) continue;
    const delta=sub(to[1],from[1]), size=norm(delta)/Math.sqrt(da*db);
    const mode=same?'dolly':roundSubject.test(a.focus)?'into':roundSubject.test(b.focus)?'out':'track';
    // Project the actual outgoing track onto camera-right in Blender's XY plane.
    // A backward-facing shot must not reverse the travel direction.
    const travel=(s,key)=>{
      const d=sub(key[2],key[1]), v=sub(s.cam.at(-1)[1],s.cam[0][1]);
      const x=(d[1]*v[0]-d[0]*v[1])/(Math.hypot(d[0],d[1])||1);
      return Math.abs(x)>.015*radius(key)?Math.sign(x):0;
    };
    const exit=travel(a,from), enter=travel(b,to);
    if(mode==='track' && exit && enter && exit!==enter)continue;
    const dir=mode==='track' ? exit||enter||1 : 0;
    const kind=mode==='track'?'travel':mode==='out'||(same&&db>da)?'pull':'push';
    joins.push({i,start,end,mode,dir});
    if(!same || (size>.28 && 1.5*size/(2*half)>.8)) candidates.push(cue(start,end,dir*.75,kind));
  }
  for(const shot of shots){
    for(let i=1;i<(shot.cam?.length||0);i++){
      const a=shot.cam[i-1], b=shot.cam[i], start=a[0],end=b[0],dt=end-start;
      if(beats.some(t => start<t+.22 && end>t-.10))continue;
      if(dt<.2||dt>2||start<shot.t0||end>shot.t1||quiet(start,end)||protectedShot(shot,start,end)) continue;
      const scale=Math.sqrt(radius(a)*radius(b)), delta=sub(b[1],a[1]), size=norm(delta)/scale;
      if(size<.45||1.5*size/dt<.8||joins.some(j=>start<j.end&&end>j.start)) continue;
      candidates.push(cue(start,end,Math.max(-.7,Math.min(.7,delta[0]/scale)),radius(a)>radius(b)?'push':'pull'));
    }
  }
  const cues=[];
  for(const c of candidates.sort((a,b)=>a.start-b.start)){
    if(cues.length>=10 || c.start<0 || c.end>timeline.dur || c.start<(cues.at(-1)?.end??-1)+.22) continue;
    cues.push(c);
  }
  return {joins,cues};
}
