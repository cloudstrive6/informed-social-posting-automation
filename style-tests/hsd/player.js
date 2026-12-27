// Plays the scenes that Blender built for this video (build_video.py): one file per scene plus shots.json (cameras, light, labels).
// Nothing about the story lives here. window.renderAt(t) draws the frame at t seconds (t >= 100 means t - 100, as the renderer calls it).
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
window.renderAt = t => {
  const tt = Math.min(TL.dur - 0.001, Math.max(0, t >= 100 ? t - 100 : t)), sh = SH.shots.find(s => tt < s.t1) || SH.shots[SH.shots.length - 1], S = SC[sh.scene], loc = tt - sh.t0;
  for (const id in SC) SC[id].root.visible = id === sh.scene; S.mixer.setTime(Math.min(S.dur - 0.001, Math.max(0, tt - S.t0)));
  { const ck = sh.cam.map(c => [c[0], c]), [a, b, k] = keyed(ck, tt), pa = b2t(a[1]).lerp(b2t(b[1]), k), la = b2t(a[2]).lerp(b2t(b[2]), k);
    cam.fov = lerp(a[3], b[3], k); cam.position.copy(pa); cam.lookAt(la); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const [x, y, kk] = keyed(sh.look, tt); scene.background = mixc(x.bg, y.bg, kk).clone(); key.color.copy(mixc(x.keyc, y.keyc, kk)); key.intensity = lerp(x.keyi, y.keyi, kk);
    hemi.color.copy(mixc(x.sky, y.sky, kk)); hemi.groundColor.copy(mixc(x.ground, y.ground, kk)); hemi.intensity = lerp(x.hemi, y.hemi, kk); scene.environmentIntensity = lerp(x.env, y.env, kk);
    lamp.intensity = lerp(x.lamp, y.lamp, kk); if (sh.lampPos) lamp.position.copy(b2t(sh.lampPos));
    const kp = b2t(x.keyp).lerp(b2t(y.keyp), kk), d = pa.distanceTo(la), span = Math.max(1.6, d * 0.42); key.target.position.copy(la); key.position.copy(la).add(kp.normalize().multiplyScalar(12));
    Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 30 }); key.shadow.camera.updateProjectionMatrix(); key.target.updateMatrixWorld(); }
  for (const n in (sh.mats || {})) { const m = S.mats[n]; if (!m) continue; const [a, b, k] = keyed(sh.mats[n], tt); m.color.copy(mixc(a, b, k)); if (m.emissive && m.emissiveIntensity > 0 || n === 'lamp_bulb' || n === 'win_glass') { m.emissive.copy(m.color); m.emissiveIntensity = n === 'lamp_bulb' ? (m.color.r > 0.6 ? 1.6 : 0) : 0.85; } }
  renderer.render(scene, cam);
  let w = null; for (const x of WORDS) if (tt >= x[0]) w = x; const age = w ? tt - w[0] : 0, q = Math.min(1, age / 0.10), pop = w ? 0.72 + 0.28 * (1 - Math.pow(1 - q, 3)) + 0.06 * Math.sin(q * Math.PI) : 1;
  let lab = sh.lab[0][1]; for (const l of sh.lab) if (tt >= l[0]) lab = l[1];
  $('lab').innerHTML = `<span>${lab}</span>`; $('cap').textContent = w ? w[1] : ''; $('cap').className = w && w[2] ? 'key' : ''; $('cap').style.transform = `scale(${pop})`; $('note').textContent = sh.note && loc > 0.4 ? sh.note : '';
  $('tags').innerHTML = ''; for (const g of (sh.tags || [])) { if ((g.t0 !== undefined && tt < g.t0) || (g.t1 !== undefined && tt > g.t1)) continue;
    const p = b2t(g.at).project(cam), d = document.createElement('div'); d.className = 'tag' + (g.big ? ' big' : ''); d.textContent = g.t; d.style.left = ((p.x + 1) / 2 * W + (g.dx || 0)) + 'px'; d.style.top = ((1 - p.y) / 2 * H + (g.dy || 0)) + 'px'; $('tags').appendChild(d); }
};
await Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode().catch(() => 0))]); renderAt(0); window.ready = true;
