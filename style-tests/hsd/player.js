// Plays the scenes that Blender built for this video: one file per scene plus shots.json (cameras, light, labels).
// Nothing about the story lives here. window.renderAt(t) draws the frame at t seconds (t >= 100 means t - 100, as the renderer calls it).
import {cameraPlan,smooth} from './camera.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const $ = id => document.getElementById(id), V3 = THREE.Vector3, W = 1080, H = 1920;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(W, H); renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 80);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const key = new THREE.DirectionalLight('#fff', 2.4); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
const hemi = new THREE.HemisphereLight('#fff', '#333', 1), lamp = new THREE.PointLight('#ffb36b', 0, 9, 1.7); scene.add(key, key.target, hemi, lamp);
const TL = await (await fetch('timeline.json')).json(), SH = await (await fetch('scenes/shots.json')).json();
const WORDS = TL.shots.flatMap(s => s.words);
const b2t = p => new V3(p[0], p[2], -p[1]);                         // Blender (z up) to here (y up)
const sm = k => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
const SC = {};
for (const s of SH.scenes) {
  const g = await new GLTFLoader().loadAsync(`scenes/${s.id}.glb`), mixer = new THREE.AnimationMixer(g.scene), mats = {};
  g.animations.forEach(c => mixer.clipAction(c).play());
  g.scene.traverse(o => { if (!o.isMesh) return; o.frustumCulled = false; const m = o.material; mats[m.name] = m; m.envMapIntensity = 1;
    if (m.opacity < 0.99) { m.transparent = true; m.depthWrite = false; o.renderOrder = 2; } else { o.castShadow = true; o.receiveShadow = true; }
    if (m.name === 'hair') { m.transparent = false; m.alphaTest = 0.35; m.side = THREE.DoubleSide; m.depthWrite = true; o.castShadow = true; } });
  g.scene.visible = false; scene.add(g.scene); SC[s.id] = { root: g.scene, mixer, mats, t0: s.t0, dur: Math.max(...g.animations.map(c => c.duration), 0.1) };
}
function keyed(keys, t) {                                           // keys: [[time, value], ...], time is absolute or local; value number, colour string, array or object of those
  if (t <= keys[0][0]) return [keys[0][1], keys[0][1], 0]; for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) return [keys[i - 1][1], keys[i][1], sm((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))];
  const l = keys[keys.length - 1][1]; return [l, l, 0];
}
const CA = new THREE.Color(), CB = new THREE.Color(), mixc = (a, b, k) => CA.set(a).lerp(CB.set(b), k), lerp = (a, b, k) => a + (b - a) * k;
// Script words can't be changed here, so a long one is drawn smaller until it fits. The size depends on the words alone, so every frame agrees.
const NAMES = TL.shots.flatMap(s => s.names || []);                 // exact words the script wants pinned to the thing itself
const thing = (S, n) => { const o = S.root.getObjectByName(n.replace(/\s/g, '_').replace(/[\[\]\.:\/]/g, '')); if (!o) return null; const b = new THREE.Box3().setFromObject(o); return b.isEmpty() ? null : b; };
const bone = (S, n) => { let r = null; S.root.traverse(o => { if (!r && o.isBone && o.name === n) r = o; }); return r; };      // the person's own bones, never a model that has the same name
/** How much of a thing the camera sees, 0 to 1, of the part of it inside the frame: a net of lines through the frame, and, for a thing too small for the net, lines to its own points. See-through things do not hide it. */
const inSight = (S, n) => {
  const o = S.root.getObjectByName(n.replace(/\s/g, '_').replace(/[\[\]\.:\/]/g, '')), mine = new Set(), solid = [], pts = []; if (!o) return 0; o.traverse(x => mine.add(x));
  S.root.traverse(x => { if (!x.isMesh) return; if (x.isSkinnedMesh) { x.boundingSphere = null; x.boundingBox = null; } if (!mine.has(x) && x.material.opacity >= 0.99) solid.push(x); });
  const ray = new THREE.Raycaster(), box = new THREE.Box3().setFromObject(o), r = box.isEmpty() ? null : onScreen(box), own = [...mine].filter(x => x.isMesh); ray.near = 0.05;
  { const [a, b, c, d] = r ? [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(W, r[2]), Math.min(H, r[3])] : [0, 0, W, H]; let hit = 0, first = 0;
    if (c > a && d > b) for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { ray.setFromCamera(new THREE.Vector2((a + (i + .5) / 12 * (c - a)) / W * 2 - 1, 1 - (b + (j + .5) / 12 * (d - b)) / H * 2), cam); ray.near = 0.05; ray.far = 80; const h = ray.intersectObjects(own, false)[0]; if (!h) continue; hit++; ray.far = h.distance; if (!ray.intersectObjects(solid, false).length) first++; }
    if (hit && first / hit >= 0.15) return first / hit; }
  for (const x of mine) if (x.isMesh) { const c = x.geometry.attributes.position.count, step = Math.max(1, Math.floor(c / 40)); for (let i = 0; i < c; i += step) pts.push(x.getVertexPosition(i, new V3()).applyMatrix4(x.matrixWorld)); }
  const few = pts.filter((_, i) => i % Math.max(1, Math.ceil(pts.length / 40)) === 0); let seen = 0;
  for (const p of few) { const d = p.clone().sub(cam.position), l = d.length(), s = p.clone().project(cam); if (s.z > 1 || Math.abs(s.x) > 1 || Math.abs(s.y) > 1) continue; ray.set(cam.position, d.normalize()); ray.near = 0.05; ray.far = l - 0.004; if (!ray.intersectObjects(solid, false).length) seen++; }
  return few.length ? seen / few.length : 0;
};
/** Whether a sign's own place on screen, and a little round it, really shows the thing: its box is not enough, because a slanted thing leaves most of its box empty. */
const touches = (S, n, q) => { const o = S.root.getObjectByName(n.replace(/\s/g, '_').replace(/[\[\]\.:\/]/g, '')), ray = new THREE.Raycaster(); if (!o) return false;
  for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) { ray.setFromCamera(new THREE.Vector2((q.left - 60 + i / 6 * (q.width + 120)) / W * 2 - 1, 1 - (q.top - 60 + j / 4 * (q.height + 120)) / H * 2), cam); if (ray.intersectObject(o, true).length) return true; } return false; };
/** Where a box is on screen: [left, top, right, bottom], or null when any of it is behind the camera. */
const onScreen = b => { const r = [1e9, 1e9, -1e9, -1e9]; for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) { const p = new V3(x, y, z).project(cam); if (p.z > 1) return null; const X = (p.x + 1) / 2 * W, Y = (1 - p.y) / 2 * H; r[0] = Math.min(r[0], X); r[1] = Math.min(r[1], Y); r[2] = Math.max(r[2], X); r[3] = Math.max(r[3], Y); } return r; };
const SIZE = {}, fit = (el, base, most) => {
  const k = `${base}|${most}|${el.textContent}`;
  if (!SIZE[k]) { const was = $('cap').style.transform, r = document.createRange(); $('cap').style.transform = 'none'; r.selectNodeContents(el); let px = base; el.style.fontSize = px + 'px'; while (px > 12 && r.getBoundingClientRect().width > most) el.style.fontSize = --px + 'px'; SIZE[k] = px; $('cap').style.transform = was; }
  el.style.fontSize = SIZE[k] + 'px';
};
/** The hook's words, as large as they fit under the label. Their size is worked out once. */
const HOOK = TL.hook || null; let hookPx = 0;
const showHook = tt => { const d = $('hook'), on = !!HOOK && tt >= HOOK.t0 && tt < HOOK.t1; d.style.display = on ? 'block' : 'none'; if (!on) return;
  if (!hookPx) { d.textContent = HOOK.text; for (hookPx = 100; hookPx > 12; hookPx -= 2) { d.style.fontSize = hookPx + 'px'; if (d.scrollWidth <= 940 && d.getBoundingClientRect().height <= 232) break; } }
  d.style.opacity = Math.min(1, (HOOK.t1 - tt) / 0.15); };
const { joins } = cameraPlan(SH.shots, TL);
const crossing = document.createElement('canvas');
crossing.width=W; crossing.height=H;
renderer.domElement.after(crossing);
const layer=crossing.getContext('2d',{alpha:false});
function drawWorld(tt,sh,join,u,incoming) {
  const S=SC[sh.scene];
  for (const id in SC) SC[id].root.visible = id === sh.scene; S.mixer.setTime(Math.min(S.dur - 0.001, Math.max(0, tt - S.t0)));
  { const ck = sh.cam.map(c => [c[0], c]), [a, b, k] = keyed(ck, tt), pa = b2t(a[1]).lerp(b2t(b[1]), k), la = b2t(a[2]).lerp(b2t(b[2]), k);
    cam.fov = lerp(a[3], b[3], k);
    if(join?.mode==='dolly'){
      // Blend the two actual key tracks. The mixer keeps advancing through the move.
      const other=SH.shots[join.i+(incoming?-1:0)];
      const [x,y,v]=keyed(other.cam.map(c=>[c[0],c]),tt);
      const f=incoming ? 1-u : u;
      pa.lerp(b2t(x[1]).lerp(b2t(y[1]),v),f);
      la.lerp(b2t(x[2]).lerp(b2t(y[2]),v),f);
      cam.fov=lerp(cam.fov,lerp(x[3],y[3],v),f);
    } else if(join?.mode==='track'){
      // Traverse the focal plane in world space so closer props pass faster.
      const right=new V3().subVectors(la,pa).cross(cam.up).normalize();
      const width=2*pa.distanceTo(la)*Math.tan(cam.fov*Math.PI/360)*W/H;
      const offset=join.dir*(incoming?u-1:u);
      pa.addScaledVector(right,width*offset); la.addScaledVector(right,width*offset);
    } else if(join){
      // Stay clear of the mesh even on a close macro lens.
      const k=incoming?1-u:u;
      cam.fov*=1-.46*k;
      pa.lerp(la,.10*k);
    }
    cam.position.copy(pa); cam.lookAt(la); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const [x, y, kk] = keyed(sh.look, tt); scene.background = mixc(x.bg, y.bg, kk).clone(); key.color.copy(mixc(x.keyc, y.keyc, kk)); key.intensity = lerp(x.keyi, y.keyi, kk);
    hemi.color.copy(mixc(x.sky, y.sky, kk)); hemi.groundColor.copy(mixc(x.ground, y.ground, kk)); hemi.intensity = lerp(x.hemi, y.hemi, kk); scene.environmentIntensity = lerp(x.env, y.env, kk);
    lamp.intensity = lerp(x.lamp, y.lamp, kk); if (sh.lampPos) lamp.position.copy(b2t(sh.lampPos));
    const kp = b2t(x.keyp).lerp(b2t(y.keyp), kk), d = pa.distanceTo(la), span = Math.max(1.6, d * 0.42); key.target.position.copy(la); key.position.copy(la).add(kp.normalize().multiplyScalar(12));
    Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 30 }); key.shadow.camera.updateProjectionMatrix(); key.target.updateMatrixWorld(); }
  for (const n in (sh.mats || {})) { const m = S.mats[n]; if (!m) continue; const [a, b, k] = keyed(sh.mats[n], tt); m.color.copy(mixc(a, b, k)); if (m.emissive && m.emissiveIntensity > 0 || n === 'lamp_bulb' || n === 'win_glass') { m.emissive.copy(m.color); m.emissiveIntensity = n === 'lamp_bulb' ? (m.color.r > 0.6 ? 1.6 : 0) : 0.85; } }
  renderer.render(scene, cam);
};
window.renderAt = t => {
  const tt=Math.min(TL.dur-.001,Math.max(0,t>=100?t-100:t));
  const sh=SH.shots.find(s=>tt<s.t1)||SH.shots.at(-1), S=SC[sh.scene];
  const join=joins.find(j=>tt>j.start&&tt<j.end);
  const u=join?smooth((tt-join.start)/(join.end-join.start)):0;
  const incoming=!!join && sh===SH.shots[join.i];
  const composite=join && join.mode!=='dolly';
  crossing.style.display=composite?'block':'none';
  if(composite){
    // Paint both sets at the same instant; leave the active camera last for tags and QC.
    drawWorld(tt,SH.shots[join.i+(incoming?-1:0)],join,u,!incoming);
    layer.drawImage(renderer.domElement,0,0);
  }
  drawWorld(tt,sh,join,u,incoming);
  if(composite){
    layer.save(); layer.beginPath();
    if(join.mode==='track'){
      const x=W*(join.dir>0?1-u:u);
      const left=incoming?join.dir<0:join.dir>0;
      layer.rect(left?0:x,0,left?x:W-x,H);
    }else{
      const out=join.mode==='out';
      if(incoming===out)layer.rect(0,0,W,H);
      layer.moveTo(W/2,H/2);
      layer.arc(W/2,H/2,Math.hypot(W,H)*.501*(out?1-u:u),0,2*Math.PI);
    }
    layer.clip('evenodd');layer.drawImage(renderer.domElement,0,0);layer.restore();
    if(join.mode==='track'){
      // A near, softly defocused divider crosses faster than either focal plane.
      // Hide the junction even when the two backgrounds are unrelated.
      const x=W*(join.dir>0?1-u:u), r=W*.16*Math.sin(Math.PI*u);
      layer.save();layer.translate(x,0);layer.transform(1,0,.018*Math.sin(Math.PI*u),1,-.009*H*Math.sin(Math.PI*u),0);
      const shade=layer.createLinearGradient(-r,0,r,0);
      for(const [stop,color] of [[0,'#0b273900'],[.27,'#0c2b3efa'],[.39,'#12394d'],[.55,'#245569'],[.67,'#14394aff'],[1,'#0a202e00']])shade.addColorStop(stop,color);
      layer.fillStyle=shade;layer.fillRect(-r,0,2*r,H);layer.restore();
    }
  }
  let w = null; for (const x of WORDS) if (tt >= x[0]) w = x; const age = w ? tt - w[0] : 0, q = Math.min(1, age / 0.10), pop = w ? 0.72 + 0.28 * (1 - Math.pow(1 - q, 3)) + 0.06 * Math.sin(q * Math.PI) : 1;
  const ln = TL.shots.find(x => tt < x.t1) || TL.shots[TL.shots.length - 1];      // the label and the small print are the script's own, never the scene file's
  $('lab').replaceChildren(Object.assign(document.createElement('span'), { textContent: ln.lab })); fit($('lab').firstChild, 40, 850); $('cap').textContent = w ? w[1] : ''; $('cap').className = w && w[2] ? 'key' : ''; $('cap').style.transform = `scale(${pop})`; fit($('cap'), 150, 960);
  const small = [...(ln.note_lines || []), ...(sh.small ? [sh.small] : []), ...(TL.advice && tt >= TL.advice.t0 && tt < TL.advice.t1 ? [TL.advice.text] : [])]; $('note').className = small.length > 3 ? 'four' : small.length > 2 ? 'three' : '';      // the study's limits, then the program's own note on scale and its advice line
  $('note').replaceChildren(...small.map(x => Object.assign(document.createElement('div'), { textContent: x }))); [...$('note').children].forEach(d => fit(d, small.length > 2 ? 31 : 36, 850));
  showHook(tt);      // signs stand where they would without it: one that ends up under the hook is reported, never moved
  $('tags').innerHTML = ''; for (const g of (sh.tags || [])) { if ((g.t0 !== undefined && tt < g.t0) || (g.t1 !== undefined && tt > g.t1)) continue;
    const bx = g.on ? thing(S, g.on) : null, p = (bx ? bx.getCenter(new V3()) : b2t(g.at)).project(cam), d = document.createElement('div'); d.className = 'tag' + (g.big ? ' big' : ''); d.textContent = g.t; d.style.left = ((p.x + 1) / 2 * W + (g.dx || 0)) + 'px'; d.style.top = ((1 - p.y) / 2 * H + (g.dy || 0)) + 'px'; $('tags').appendChild(d);
    // a sign is always whole and readable: it is held between the label and the caption, inside the frame. How far it had to be moved is measured below
    const q = d.getBoundingClientRect(), x0 = q.left + q.width / 2, y0 = q.top + q.height / 2, x = Math.min(W - 30 - q.width / 2, Math.max(30 + q.width / 2, x0)), y = Math.min(1240 - q.height / 2, Math.max(395 + q.height / 2, y0));
    d.style.left = x + 'px'; d.style.top = y + 'px'; d.dataset.moved = p.z > 1 ? 9999 : Math.round(Math.hypot(x - x0, y - y0)); if (g.on) d.dataset.on = g.on;      // 9999: its point is behind the camera
    if (g.on) { const r = bx && onScreen(bx), gap = r ? Math.hypot(Math.max(0, r[0] - x - q.width / 2, x - q.width / 2 - r[2]), Math.max(0, r[1] - y - q.height / 2, y - q.height / 2 - r[3])) : 0; d.dataset.why = !r || r[2] < 40 || r[0] > W - 40 || r[3] < 300 || r[1] > 1300 ? 'is out of view' : r[3] - r[1] < 24 && r[2] - r[0] < 24 ? 'is hidden or a speck' : gap > 120 ? `is ${Math.round(gap)} px away from it` : ''; }
    }
};
// What is on screen at t, measured for the checks: where the shot's subject is, whether the caption covers it, and how empty the frame is.
const PC = document.createElement('canvas'); PC.width = 54; PC.height = 96; const PX = PC.getContext('2d', { willReadFrequently: true });
const hookBox = () => { if ($('hook').style.display !== 'block') return null; const r = document.createRange(); r.selectNodeContents($('hook')); return r.getBoundingClientRect(); };
window.probe = t => {
  renderAt(t); const tt = Math.min(TL.dur - 0.001, Math.max(0, t)), sh = SH.shots.find(s => tt < s.t1) || SH.shots[SH.shots.length - 1], S = SC[sh.scene], out = { t: +tt.toFixed(2), shot: sh.id };
  let name = null; for (const f of (sh.focus || [])) if (name === null || tt >= f[0] - 1e-6) name = f[1];
  const box = new THREE.Box3(); let found = false;
  if (name === 'person') { const h = bone(S, 'head'), b = bone(S, 'spine03');
    if (h && b) { found = true; const a = h.getWorldPosition(new V3()), c = b.getWorldPosition(new V3()); box.setFromPoints([a.clone().add(new V3(0.2, 0.22, 0.2)), a.clone().sub(new V3(0.2, 0.05, 0.2)), c.clone().add(new V3(0.25, 0, 0.2)), c.clone().sub(new V3(0.25, 0.25, 0.2))]); } }
  else if (name) { const o = S.root.getObjectByName(name.replace(/\s/g, '_').replace(/[\[\]\.:\/]/g, '')); if (o) { found = true; box.setFromObject(o); } }
  out.focus = name; out.found = found;
  if (found && !box.isEmpty()) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, behind = 0;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) { const p = new V3(x, y, z).project(cam); if (p.z > 1) behind++; const px = (p.x + 1) / 2 * W, py = (1 - p.y) / 2 * H; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
    const area = Math.max(1, (x1 - x0) * (y1 - y0)), ix0 = Math.max(0, x0), iy0 = Math.max(0, y0), ix1 = Math.min(W, x1), iy1 = Math.min(H, y1), vis = behind ? 0 : Math.max(0, ix1 - ix0) * Math.max(0, iy1 - iy0);
    out.rect = [x0, y0, x1, y1].map(Math.round); out.inFrame = +(vis / area).toFixed(2); out.h = +((y1 - y0) / H).toFixed(3); out.cy = +(((y0 + y1) / 2) / H).toFixed(2);
    const c = $('cap'); if (c.textContent) { const r = document.createRange(); r.selectNodeContents(c); const q = r.getBoundingClientRect(), ov = Math.max(0, Math.min(ix1, q.right) - Math.max(ix0, q.left)) * Math.max(0, Math.min(iy1, q.bottom) - Math.max(iy0, q.top)); out.cap = c.textContent; out.capOver = +(vis ? ov / vis : 0).toFixed(2); }
    if (hookBox() && vis) { const q = hookBox(); out.hookOver = +(Math.max(0, Math.min(ix1, q.right) - Math.max(ix0, q.left)) * Math.max(0, Math.min(iy1, q.bottom) - Math.max(iy0, q.top)) / vis).toFixed(2); } }
  const hb = bone(S, 'head'); if (hb) {                // the label may not sit on the person's head
    const a = hb.getWorldPosition(new V3()), q = $('lab').firstElementChild.getBoundingClientRect(), up = a.clone().add(new V3(0, .2, 0)).project(cam), lo = a.clone().project(cam), side = Math.abs(up.y - lo.y) / 2 * H * .45, X = (lo.x + 1) / 2 * W, top = (1 - up.y) / 2 * H, chin = (1 - lo.y) / 2 * H;
    if (lo.z < 1 && chin > q.top && top < q.bottom && X + side > q.left && X - side < q.right) out.labOnHead = true;
    const k = hookBox(); if (k && lo.z < 1 && chin > k.top && top < k.bottom && X + side > k.left && X - side < k.right) out.hookOnHead = true; }
  for (const d of $('tags').children) if (d.dataset.on && +d.dataset.moved > 90 && +d.dataset.moved < 9999 && touches(S, d.dataset.on, d.getBoundingClientRect())) d.dataset.moved = 0;      // it still sits on its thing, wherever the middle of that thing is
  for (const d of $('tags').children) if (NAMES.includes(d.textContent) && !d.dataset.why) {      // a name must be readable, and its thing in sight
    const q = d.getBoundingClientRect(), over = [...$('tags').children, $('cap')].find(e => { if (e === d || !e.textContent) return false; const r = document.createRange(); r.selectNodeContents(e); const b = e === $('cap') ? r.getBoundingClientRect() : e.getBoundingClientRect(); return Math.min(q.right, b.right) - Math.max(q.left, b.left) > 4 && Math.min(q.bottom, b.bottom) - Math.max(q.top, b.top) > 4; });
    if (over) d.dataset.why = 'is covered by other words'; else if (d.dataset.on && inSight(S, d.dataset.on) < 0.15) d.dataset.why = 'is hidden behind something'; }
  if (hookBox()) { const q = hookBox(); out.hook = { px: hookPx, left: Math.round(q.left), top: Math.round(q.top), right: Math.round(q.right), bottom: Math.round(q.bottom), label: Math.round($('lab').firstElementChild.getBoundingClientRect().bottom), opacity: +getComputedStyle($('hook')).opacity, signs: [...$('tags').children].filter(d => { const b = d.getBoundingClientRect(); return Math.min(q.right, b.right) - Math.max(q.left, b.left) > 4 && Math.min(q.bottom, b.bottom) - Math.max(q.top, b.top) > 4; }).map(d => d.textContent) }; }
  out.tagsLost = [...$('tags').children].filter(d => +d.dataset.moved > 300).map(d => d.textContent);
  out.tagsOff = [...$('tags').children].filter(d => +d.dataset.moved > 90 || d.getBoundingClientRect().width > W - 60).map(d => d.textContent);
  out.tagsBad = [...$('tags').children].filter(d => d.dataset.why).map(d => [d.textContent, d.dataset.why, NAMES.includes(d.textContent)]);
  out.namesMoved = [...$('tags').children].filter(d => NAMES.includes(d.textContent) && +d.dataset.moved > 90).map(d => d.textContent);
  PX.drawImage(crossing.style.display==='block'?crossing:renderer.domElement, 0, 0, 54, 96); const d = PX.getImageData(0, 0, 54, 96).data, n = {}; let best = 0, bk = 0;
  for (let i = 0; i < d.length; i += 4) { const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4); n[k] = (n[k] || 0) + 1; if (n[k] > best) { best = n[k]; bk = k; } }
  const br = (bk >> 8) * 16 + 8, bg = ((bk >> 4) & 15) * 16 + 8, bb = (bk & 15) * 16 + 8; let low = 0, all = 0;
  for (let y = 0; y < 96; y++) for (let x = 0; x < 54; x++) { const i = (y * 54 + x) * 4; if (Math.abs(d[i] - br) + Math.abs(d[i + 1] - bg) + Math.abs(d[i + 2] - bb) > 60) { all++; if (y >= 72) low++; } }
  out.fillLow = +(low / (24 * 54)).toFixed(2); out.fill = +(all / (96 * 54)).toFixed(2); return out;
};
// The widest a label, note, caption word or sign gets, so nothing is ever drawn off the frame or cut.
window.fits = () => {
  const out = [], wide = (el, most, what) => { const r = document.createRange(); r.selectNodeContents(el); const q = r.getBoundingClientRect(); if (q.width > most) out.push(`${what} is ${Math.round(q.width)} px wide, over ${most}`); };
  const small = (el, least, what) => { if (parseFloat(getComputedStyle(el).fontSize) < least) out.push(`${what} is too long to read on a phone`); };
  TL.shots.forEach((l, i) => { renderAt((l.t0 + l.t1) / 2); wide($('lab').firstChild, 860, `line ${i + 1}: the label`); small($('lab').firstChild, 24, `line ${i + 1}: the label`); [...$('note').children].forEach(d => { wide(d, 860, `line ${i + 1}: the note`); small(d, 24, `line ${i + 1}: the note`); }); });
  for (const s of SH.shots) if (s.small) for (const l of TL.shots) { const a = Math.max(s.t0, l.t0), b = Math.min(s.t1, l.t1); if (b - a > .02) { renderAt((a + b) / 2); const d = $('note').lastChild; wide(d, 860, `shot ${s.id}: the note`); small(d, 24, `shot ${s.id}: the note`); } }
  if (TL.advice) { renderAt((TL.advice.t0 + TL.advice.t1) / 2); const d = $('note').lastChild; if (d?.textContent !== TL.advice.text) out.push('the advice line is not on screen'); else { wide(d, 860, 'the advice line'); small(d, 24, 'the advice line'); } }
  if (HOOK) { renderAt(0); wide($('hook'), 944, 'the hook text'); small($('hook'), 48, 'the hook text'); }
  for (const w of WORDS) { $('cap').style.transform = 'none'; $('cap').textContent = w[1]; fit($('cap'), 150, 960); wide($('cap'), 1040, `the caption word at ${w[0]} s`); small($('cap'), 60, `the caption word at ${w[0]} s`); }
  return out;
};
// The cover: the film's own frame at t with the cover's words on it, as large as they fit in three lines.
window.cover = (t, words) => {
  renderAt(t); for (const id of ['lab', 'cap', 'note', 'tags', 'band', 'hook']) $(id).style.display = 'none'; const c = $('cover'), d = c.firstElementChild; c.style.display = 'block'; d.textContent = words;
  for (let px = 190; px >= 70; px -= 4) { d.style.fontSize = px + 'px'; if (d.scrollWidth <= 940 && d.getBoundingClientRect().height <= px * 1.08 * 3 + 4) return px; }
  return 0;
};
// Whether the film's frame at t can be the cover: a person in it is shown with the whole head, and neither the logo nor the cover's words sit on the body or the face. Gives the faults, and how good the picture is.
window.coverFit = (t, words) => {
  const px = cover(t, words), tt = Math.min(TL.dur - 0.001, Math.max(0, t)), sh = SH.shots.find(s => tt < s.t1) || SH.shots[SH.shots.length - 1], S = SC[sh.scene], bad = [], ray = new THREE.Raycaster(), solid = [];
  if(joins.some(j=>tt>j.start&&tt<j.end)) bad.push('camera in transit');
  const mine = o => { for (let x = o; x; x = x.parent) if (x.isSkinnedMesh || x.isBone) return true; return false; };      // the body, the clothes, and what is worn
  S.root.traverse(x => { if (!x.isMesh) return; if (x.isSkinnedMesh) { x.boundingSphere = null; x.boundingBox = null; } if (x.material.opacity >= 0.99 && Math.max(...x.getWorldScale(new V3()).toArray()) > 0.004) solid.push(x); });
  const first = (X, Y) => { ray.setFromCamera(new THREE.Vector2(X / W * 2 - 1, 1 - Y / H * 2), cam); ray.near = 0.05; ray.far = 80; return ray.intersectObjects(solid, false)[0]?.object; };
  const at = p => { const q = p.clone().project(cam); return q.z > 1 ? null : [(q.x + 1) / 2 * W, (1 - q.y) / 2 * H]; }, seen = p => { const q = p && at(p); return !!q && q[0] > 0 && q[0] < W && q[1] > 0 && q[1] < H && mine(first(...q) || {}); };
  const place = n => bone(S, n)?.getWorldPosition(new V3()), hb = place('head');
  let face = 0;
  if (hb) {
    const up = hb.clone().add(new V3(0, .21, 0)), lo = hb.clone().sub(new V3(0, .04, 0)), a = at(up), b = at(lo), side = a && b ? Math.abs(b[1] - a[1]) * .4 : 0, whole = !!a && !!b && a[1] > 0 && b[1] < H && (a[0] + b[0]) / 2 - side > 0 && (a[0] + b[0]) / 2 + side < W, sight = whole && [.35, .55, .75].some(k => seen(lo.clone().lerp(up, k)));
    const body = ['spine01', 'spine03', 'spine05', 'upperleg01.L', 'upperleg01.R', 'lowerleg01.L', 'lowerleg01.R', 'upperarm01.L', 'upperarm01.R'].filter(n => seen(place(n) || place(n.replace('.', ''))));
    if (sight) face = Math.abs(b[1] - a[1]) / H; else if (body.length) bad.push('the person is cut to a body without a head');
    const q = $('logo').getBoundingClientRect(); let over = 0; for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) if (mine(first(q.left + (i + .5) / 6 * q.width, q.top + (j + .5) / 3 * q.height) || {})) over++;
    if (over > 2) bad.push('the logo sits on the body');
    const r = document.createRange(); r.selectNodeContents($('cover').firstElementChild); const w = r.getBoundingClientRect(); if (sight && b[1] > w.top + 10 && a[1] < w.bottom) bad.push('the words sit on the face'); }
  for (const id of ['lab', 'cap', 'note', 'tags', 'band']) $(id).style.display = ''; $('cover').style.display = 'none';
  const p = probe(t); if (p.found && p.rect && p.inFrame < .5) bad.push('its subject is out of the frame'); if (p.fill < .12) bad.push('it is nearly empty');
  return { t, px, shot: sh.id, face: +face.toFixed(3), person: !!hb, bad };
};
// How unlike the last picture is to the first, 0 to 255 for an average point: a Short plays in a loop, so they should be nearly the same.
window.loopGap = () => {
  const look = t => { renderAt(t); PX.drawImage(crossing.style.display==='block'?crossing:renderer.domElement, 0, 0, 54, 96); return PX.getImageData(0, 0, 54, 96).data.slice(); }, a = look(0), b = look(TL.dur - 0.02); let n = 0, far = 0;
  for (let i = 0; i < a.length; i += 4) { const d = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3; n += d; if (d > 24) far++; }
  return { mean: +(n / (54 * 96)).toFixed(1), changed: +(far / (54 * 96)).toFixed(3) };
};
window.plan = () => ({ dur: TL.dur, hook: HOOK, shots: SH.shots.map(s => ({ ups: (s.tags || []).filter(g => g.on).flatMap(g => [g.t0 + .05, (g.t0 + g.t1) / 2, g.t1 - .05]), id: s.id, t0: s.t0, t1: s.t1, person: !!bone(SC[s.scene], 'spine03') && !!bone(SC[s.scene], 'wristR') })), keys: WORDS.filter(w => w[2]).map(w => w[0]) });
await Promise.all([...[...document.fonts].map(f => f.load()), document.fonts.ready, ...[...document.images].map(i => i.decode().catch(() => 0))]); renderAt(0); window.ready = true;
