// Hero Science Diorama, stills test for InforMed (2026-12-27). Own shapes only, drawn in code. No downloads.
// renderAt(t): shot = floor(t/10), k = (t%10)/10 drives the slow camera move.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const V3 = THREE.Vector3;
const PAL = { navy: '#0a1a2a', teal: '#12505c', haze: '#3fa3a0', amber: '#ffb347', amberHot: '#ffd58a', tissue: '#e9907f', tissueIn: '#6a2733',
  top: '#2fb5a0', pants: '#22324f', skin: '#a8754f', hair: '#1c1512', floor: '#3b5560', wood: '#b98a5a', studio0: '#06090c', studio1: '#27313a', taupe: '#8a7867', brass: '#d9a441' };

// ---------- shot table (all times and words in one block) ----------
const SHOTS = [
  { lab: 'The question', cap: 'Why', key: false },
  { lab: 'After a meal', cap: 'Full', key: true },
  { lab: 'Kitchen model', cap: 'Slow', key: true },
  { lab: 'Inside your stomach', cap: 'Inside', key: false },
];

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(1080, 1920); renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.localClippingEnabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(35, 1080 / 1920, 0.1, 200);
// round two: a soft room reflection on every surface, canvas-drawn surface detail, contact shadows
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.14;
function canvasTex(w, h, draw, repeat = [1, 1], srgb = false) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
const blobs = (x, w, h, n, r0, r1, cols, a) => { for (let i = 0; i < n; i++) { const px = rnd() * w, py = rnd() * h, r = r0 + rnd() * (r1 - r0); for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, r); const c = cols[i % cols.length]; g.addColorStop(0, c); g.addColorStop(1, c.slice(0, 7) + '00'); x.globalAlpha = a; x.fillStyle = g; x.fillRect(px + ox - r, py + oy - r, 2 * r, 2 * r); } } x.globalAlpha = 1; };
const TEX = {
  skinBump: canvasTex(1024, 512, (x, w, h) => { x.fillStyle = '#808080'; x.fillRect(0, 0, w, h); blobs(x, w, h, 260, 18, 70, ['#ffffff', '#000000'], 0.10); blobs(x, w, h, 1400, 3, 9, ['#ffffff', '#000000'], 0.10); }, [3, 2]),
  skinCol: canvasTex(1024, 512, (x, w, h) => { x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h); blobs(x, w, h, 90, 60, 170, ['#ffc9b8', '#f2a996', '#ffe3d6'], 0.30); }, [2, 1], true),
  folds: canvasTex(1024, 512, (x, w, h) => { x.fillStyle = '#6a6a6a'; x.fillRect(0, 0, w, h); x.filter = 'blur(5px)'; x.lineCap = 'round'; for (let j = 0; j < 15; j++) { const y0 = (j + 0.5) / 15 * h, ph = rnd() * 6; x.strokeStyle = '#ffffff'; x.lineWidth = 13 + rnd() * 6; x.beginPath(); for (let px = -20; px <= w + 20; px += 8) { const y = y0 + Math.sin(px / w * Math.PI * 2 * 3 + ph) * 9 + Math.sin(px / w * Math.PI * 2 * 7 + ph * 2) * 4; px === -20 ? x.moveTo(px, y) : x.lineTo(px, y); } x.stroke(); } x.filter = 'none'; }, [1, 1]),
  rug: canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#d98f5a'; x.fillRect(0, 0, w, h); for (const [r, c, lw] of [[244, '#f3d9b8', 7], [226, '#b96a3c', 3], [150, '#e8b07f', 26], [96, '#b96a3c', 3], [60, '#f3d9b8', 5]]) { x.strokeStyle = c; x.lineWidth = lw; x.beginPath(); x.arc(w / 2, h / 2, r, 0, 7); x.stroke(); } blobs(x, w, h, 500, 2, 6, ['#ffffff', '#5a2a10'], 0.07); }, [1, 1], true),
  floor: canvasTex(512, 512, (x, w, h) => { const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#c9c9c9'); g.addColorStop(1, '#6f6f6f'); x.fillStyle = g; x.fillRect(0, 0, w, h); blobs(x, w, h, 900, 2, 7, ['#ffffff', '#000000'], 0.05); }, [1, 1], true),
  soft: canvasTex(256, 256, (x, w, h) => { const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(0.5, 'rgba(0,0,0,0.32)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }),
};
function contact(r, op = 1) { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 40), new THREE.MeshBasicMaterial({ map: TEX.soft, transparent: true, opacity: op, depthWrite: false, toneMapped: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = 2; return m; }
function topUV(mesh) { const p = mesh.geometry.attributes.position, uv = mesh.geometry.attributes.uv, n = mesh.geometry.attributes.normal; let r = 0; for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i))); for (let i = 0; i < p.count; i++) if (Math.abs(n.getY(i)) > 0.9) uv.setXY(i, 0.5 + p.getX(i) / r / 2, 0.5 + p.getZ(i) / r / 2); return mesh; }

function gradTex(stops) { const c = document.createElement('canvas'); c.width = 4; c.height = 512; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 512); stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, 4, 512); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const BG = [
  gradTex([[0, '#07121e'], [0.45, PAL.navy], [0.8, PAL.teal], [1, '#1b6a70']]),
  gradTex([[0, '#07121e'], [0.5, '#0d2a3a'], [0.72, '#1d6a72'], [0.84, '#63b9ae'], [1, '#2c6b70']]),
  gradTex([[0, PAL.studio0], [0.55, '#10161b'], [0.8, PAL.studio1], [1, '#161c22']]),
  gradTex([[0, '#07121e'], [0.5, '#0e2c3c'], [0.8, PAL.teal], [1, '#1b6a70']]),
];
function glowTex() { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); const g = x.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c); }
const GLOW = glowTex();
function glow(color, size, op = 0.6) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false })); s.scale.set(size, size, 1); return s; }
function rim(geo, color, power = 2.4, strength = 1.0, clip = null) {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide, clipping: !!clip, clippingPlanes: clip,
    uniforms: { c: { value: new THREE.Color(color) }, p: { value: power }, s: { value: strength } },
    vertexShader: '#include <clipping_planes_pars_vertex>\nvarying vec3 n; varying vec3 v; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); n = normalize(normalMatrix*normal); v = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; \n#include <clipping_planes_vertex>\n }'.replace('gl_Position = projectionMatrix*mv;', 'vec4 mvPosition = mv; gl_Position = projectionMatrix*mv;'),
    fragmentShader: '#include <clipping_planes_pars_fragment>\nuniform vec3 c; uniform float p; uniform float s; varying vec3 n; varying vec3 v; void main(){\n#include <clipping_planes_fragment>\n float f = pow(1.-abs(dot(normalize(n),normalize(v))), p); gl_FragColor = vec4(c*f*s, f*s); }' });
  return new THREE.Mesh(geo, m);
}

// ---------- stomach (our own shape: a tube with changing width along a J curve) ----------
const CURVE = new THREE.CatmullRomCurve3([[0.5, 2.6], [0.45, 2.0], [0.2, 1.3], [0.0, 0.6], [0.15, -0.1], [0.6, -0.6], [1.25, -0.8], [1.8, -0.6], [2.15, -0.3], [2.5, -0.3]].map(p => new V3(p[0], p[1], 0)));
const RK = [[0, .17], [.12, .17], [.22, .55], [.36, .9], [.55, .78], [.7, .55], [.8, .34], [.87, .13], [.93, .24], [1, .22]];
function rad(u) { for (let i = 1; i < RK.length; i++) if (u <= RK[i][0]) { const [a, ra] = RK[i - 1], [b, rb] = RK[i]; const k = (u - a) / (b - a), s = k * k * (3 - 2 * k); return ra + (rb - ra) * s; } return RK[RK.length - 1][1]; }
function frame(u) { const P = CURVE.getPointAt(u), T = CURVE.getTangentAt(u).normalize(); return { P, T, N: new V3(-T.y, T.x, 0), B: new V3(0, 0, 1) }; }
function stomachGeo(seg = 160, rs = 48, inset = 0) {
  const pos = [], idx = [], uvs = [];
  for (let i = 0; i <= seg; i++) { const u = i / seg, f = frame(u), r = Math.max(0.02, rad(u) - inset); for (let j = 0; j <= rs; j++) { const a = j / rs * Math.PI * 2; const p = f.P.clone().addScaledVector(f.N, Math.cos(a) * r).addScaledVector(f.B, Math.sin(a) * r); pos.push(p.x, p.y, p.z); uvs.push(u, j / rs); } }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rs; j++) { const a = i * (rs + 1) + j, b = a + rs + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const SGEO = stomachGeo(), SGEO_IN = stomachGeo(160, 48, 0.07);
const beadGeo = new THREE.SphereGeometry(1, 14, 10);
const beadMat = new THREE.MeshStandardMaterial({ color: PAL.amber, emissive: '#ff8a1e', emissiveIntensity: 0.5, roughness: 0.32, envMapIntensity: 1.2 });
function beadsInStomach(n, uMin, uMax, half, clip) {
  const m = new THREE.InstancedMesh(beadGeo, clip ? beadMat.clone() : beadMat, n); if (clip) m.material.clippingPlanes = clip; const d = new THREE.Object3D(), cand = [];
  for (let c = 0; c < n * 70; c++) { const u = uMin + rnd() * (uMax - uMin), f = frame(u), r = rad(u) - 0.175; if (r <= 0.02) continue; const a = rnd() * Math.PI * 2, q = Math.sqrt(rnd()) * r; const p = f.P.clone().addScaledVector(f.N, Math.cos(a) * q).addScaledVector(f.B, Math.sin(a) * q); if (half && p.z > -0.13) continue; cand.push(p); }
  cand.sort((p, q) => p.y - q.y); const put = []; let i = 0;
  for (const p of cand) { if (i >= n) break; if (!put.every(q => q.distanceToSquared(p) > 0.0235)) continue; put.push(p); d.position.copy(p); d.scale.setScalar(0.078); d.updateMatrix(); m.setMatrixAt(i++, d.matrix); }
  m.count = i; return m;
}
function valveRing(mode) { const f = frame(0.87), g = new THREE.Group(), hot = new THREE.MeshStandardMaterial({ color: PAL.amber, emissive: '#ff9a2e', emissiveIntensity: 1.5, roughness: 0.3, envMapIntensity: 0.2 });
  if (mode === 'cut') { for (const sgn of [-1, 1]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), new THREE.MeshStandardMaterial({ color: '#b65560', emissive: '#3a0d16', emissiveIntensity: 0.5, roughness: 0.55, envMapIntensity: 0.3 })); b.position.copy(f.N).multiplyScalar(sgn * (rad(0.87) + 0.09)); b.scale.z = 0.5; g.add(b); } }
  else { const t = new THREE.Mesh(new THREE.TorusGeometry(rad(0.87) + 0.06, 0.055, 18, 56), hot); t.quaternion.setFromUnitVectors(new V3(0, 0, 1), f.T); g.add(t); }
  g.add(glow('#ffd9c8', 1.0, 0.16)); g.position.copy(f.P); return g; }
function cutEdge(seg = 160, wall = 0.07) { const pos = [], idx = []; for (let i = 0; i <= seg; i++) { const u = i / seg, f = frame(u), r = rad(u); for (const q of [r, r - wall, -r + wall, -r]) { const p = f.P.clone().addScaledVector(f.N, q); pos.push(p.x, p.y, 0.004); } } for (let i = 0; i < seg; i++) { const a = i * 4, b = a + 4; idx.push(a, b, a + 1, b, b + 1, a + 1, a + 2, b + 2, a + 3, b + 2, b + 3, a + 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#ffd9c9', side: THREE.DoubleSide })); }
function stomach(mode) { // 'glass' | 'solid' | 'cut'
  const g = new THREE.Group(); const clip = mode === 'cut' ? [new THREE.Plane(new V3(0, 0, -1), 0)] : null;
  if (mode === 'glass') { g.add(new THREE.Mesh(SGEO, new THREE.MeshPhysicalMaterial({ color: '#f5a08f', roughness: 0.22, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false, bumpMap: TEX.skinBump, bumpScale: 1.2, clearcoat: 1, clearcoatRoughness: 0.15, envMapIntensity: 1.0 }))); g.add(beadsInStomach(520, 0.22, 0.79, false)); }
  if (mode === 'solid') g.add(new THREE.Mesh(SGEO, new THREE.MeshPhysicalMaterial({ color: PAL.tissue, map: TEX.skinCol, roughness: 0.5, bumpMap: TEX.skinBump, bumpScale: 4, clearcoat: 0.45, clearcoatRoughness: 0.35, sheen: 0.6, sheenColor: new THREE.Color('#ffd2c4') })));
  if (mode === 'cut') { g.add(new THREE.Mesh(SGEO, new THREE.MeshPhysicalMaterial({ color: PAL.tissue, map: TEX.skinCol, roughness: 0.5, bumpMap: TEX.skinBump, bumpScale: 1.6, clearcoat: 0.5, clearcoatRoughness: 0.35, clippingPlanes: clip }))); g.add(new THREE.Mesh(SGEO_IN, new THREE.MeshStandardMaterial({ color: '#8a3a42', roughness: 0.6, side: THREE.BackSide, clippingPlanes: clip, bumpMap: TEX.folds, bumpScale: 9 }))); g.add(beadsInStomach(210, 0.24, 0.60, true, clip)); g.add(cutEdge()); }
  g.add(rim(SGEO, mode === 'glass' ? '#ffd0c2' : '#ffc2ae', 2.2, mode === 'glass' ? 1.1 : 0.7, clip));
  for (const u of [0, 1]) { const f = frame(u), c = new THREE.Mesh(new THREE.CircleGeometry(rad(u), 32), new THREE.MeshStandardMaterial({ color: mode === 'solid' ? '#d98474' : PAL.tissueIn, roughness: 0.8, side: THREE.DoubleSide, transparent: mode === 'glass', opacity: mode === 'glass' ? 0.4 : 1 })); c.position.copy(f.P); c.quaternion.setFromUnitVectors(new V3(0, 0, 1), f.T); g.add(c); }
  g.add(valveRing(mode)); return g;
}

// ---------- person (generic everyday adult, seen from behind; built from simple solids) ----------
const PGLTF = await new GLTFLoader().loadAsync('assets/person_rigged.glb'); const PERSON = PGLTF.scene;
const MIXER = new THREE.AnimationMixer(PERSON); if (PGLTF.animations[0]) MIXER.clipAction(PGLTF.animations[0]).play();
const BONE = n => PERSON.getObjectByName(n), QX = new THREE.Quaternion(), EU = new THREE.Euler();
const REST = new Map(); PERSON.traverse(o => { if (o.isBone) REST.set(o, o.quaternion.clone()); });
const addRot = (b, x, y, z) => { if (b) b.quaternion.multiply(QX.setFromEuler(EU.set(x, y, z))); };
// the baked move, plus body follow-through added in code: lean back as the arm goes up, then breathe and a small arm bob
// the mixer only rewrites a bone when its value changes, so keep its last clean pose and put it back before each step
function setPose(t, live = false) { REST.forEach((q, b) => b.quaternion.copy(q)); MIXER.setTime(Math.max(0, Math.min(2.49, t))); REST.forEach((q, b) => q.copy(b.quaternion)); if (!live) return;
  const up = Math.min(1, Math.max(0, (t - 0.23) / 0.97)), e = up * up * (3 - 2 * up), settle = Math.exp(-Math.max(0, t - 1.2) * 4) * Math.sin(Math.max(0, t - 1.2) * 14) * 0.02, br = Math.sin(t * 2.4);
  for (const n of ['spine03', 'spine02', 'spine01']) addRot(BONE(n), -0.045 * e - 0.006 * br - settle * 0.5, 0.05 * e, 0.025 * e);
  addRot(BONE('spine04'), 0, 0, -0.03 * e); addRot(BONE('upperarm01R'), 0.03 * br * e + settle, 0, 0); addRot(BONE('clavicleR'), 0, 0, 0.12 * e);
  PERSON.position.x = 0.012 * e; }
function person() { const g = new THREE.Group(); PERSON.rotation.y = Math.PI; PERSON.scale.setScalar(1.1);
  PERSON.traverse(o => { if (!o.isMesh) return; o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; const m = o.material; m.envMapIntensity = 2.2; if (m.name === 'hair') { m.transparent = false; m.alphaTest = 0.35; m.side = THREE.DoubleSide; } if (m.name === 'suit') { m.normalScale.set(1.4, 1.4); } });
  g.add(PERSON); return g; }
// ---------- the four stages ----------
const key = new THREE.DirectionalLight('#ffe6c8', 2.4); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -4, right: 4, top: 5, bottom: -3, near: 0.5, far: 30 }); key.shadow.bias = -0.0006;
const hemi = new THREE.HemisphereLight('#bfe9f2', '#17303a', 0.95); scene.add(key, key.target, hemi);
const G = [0, 1, 2, 3].map(() => { const g = new THREE.Group(); scene.add(g); return g; });
function dust(n, box, size, color, op) { const p = []; for (let i = 0; i < n; i++) p.push((rnd() - .5) * box[0], (rnd() - .5) * box[1], (rnd() - .5) * box[2]); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return new THREE.Points(g, new THREE.PointsMaterial({ map: GLOW, color, size, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false })); }

{ // 0: hook. The payoff picture first: a glass stomach holding its glowing contents behind one bright ring.
  const s = stomach('glass'); s.scale.setScalar(0.84); s.position.set(-0.8, 0.14, 0); s.rotation.z = 0.04; s.rotation.y = 0.42; G[0].add(s); G[0].userData.s = s;
  const back = glow('#3fd0c4', 12, 0.42); back.position.set(0, 1.3, -3); G[0].add(back);
  const d = dust(260, [7, 10, 5], 0.09, PAL.amberHot, 0.55); G[0].add(d);
}
{ // 1: the person from behind on a small round stage, the stomach as the giant ceiling.
  const s = stomach('solid'); s.scale.setScalar(1.5); s.position.set(-1.35, 5.75, -9); s.rotation.z = 0.05; s.rotation.y = 0.36; G[1].add(s);
  const halo = glow('#59d6c8', 15, 0.3); halo.position.set(0, 5.2, -11); G[1].add(halo);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.9, 0.22, 64), new THREE.MeshStandardMaterial({ color: '#5c8591', roughness: 0.85 })); disc.position.y = -0.11; disc.receiveShadow = true; G[1].add(disc);
  const rug = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.02, 64), new THREE.MeshStandardMaterial({ color: '#ffffff', map: TEX.rug, roughness: 0.95 })); topUV(rug); rug.position.y = 0.011; rug.receiveShadow = true; G[1].add(rug);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(1.76, 0.022, 10, 96), new THREE.MeshStandardMaterial({ color: '#bff3ea', emissive: '#59d6c8', emissiveIntensity: 1.3 })); trim.rotation.x = Math.PI / 2; trim.position.y = 0.0; G[1].add(trim);
  const c1 = contact(0.62, 0.9); c1.position.set(-0.78, 0.03, 0.2); G[1].add(c1); const c2 = contact(0.34, 0.8); c2.position.set(0.82, 0.03, -0.2); G[1].add(c2);
  const far = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshBasicMaterial({ color: '#0f3a44' })); far.rotation.x = -Math.PI / 2; far.position.y = -0.6; G[1].add(far);
  const p = person(); p.position.set(-0.78, 0, 0.2); p.rotation.y = -0.12; G[1].add(p);
  const wood = new THREE.MeshStandardMaterial({ color: PAL.wood, roughness: 0.7 }); const tb = new THREE.Group(); tb.position.set(0.82, 0, -0.2); tb.scale.setScalar(0.82);
  const tt = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.05, 32), wood); tt.position.y = 0.74; tt.castShadow = true; tb.add(tt);
  const tl = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.72, 12), wood); tl.position.y = 0.36; tl.castShadow = true; tb.add(tl);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.03, 28), new THREE.MeshStandardMaterial({ color: '#f3efe6', roughness: 0.4 })); plate.position.set(-0.08, 0.785, 0.05); tb.add(plate);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.12, 16), new THREE.MeshStandardMaterial({ color: '#7fd3c6', roughness: 0.4 })); cup.position.set(0.22, 0.83, -0.12); tb.add(cup);
  for (const [x, z] of [[-0.14, 0.05], [-0.04, 0.09], [-0.08, -0.03], [-0.02, 0.0], [-0.1, 0.12]]) { const b = new THREE.Mesh(beadGeo, beadMat); b.scale.setScalar(0.045); b.position.set(x, 0.835, z); tb.add(b); } G[1].add(tb);
  const hz = glow('#8fe3d2', 26, 0.34); hz.scale.set(40, 5, 1); hz.position.set(0, 0.6, -20); G[1].add(hz);
  const dd = dust(160, [9, 9, 6], 0.07, '#bff3ea', 0.4).translateY(4).translateZ(-4); G[1].add(dd); G[1].userData = { dust: dd, s, halo };
}
{ // 2: dark studio. One real prop: a funnel with a narrow ring lets beads through one at a time.
  const glass = new THREE.MeshPhysicalMaterial({ color: '#cfeff0', roughness: 0.05, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 9, clearcoat: 1, clearcoatRoughness: 0.05 });
  const lipM = new THREE.MeshPhysicalMaterial({ color: '#eaffff', roughness: 0.08, transparent: true, opacity: 0.6, envMapIntensity: 8 });
  for (const [r, y] of [[1.0, 3.0], [0.5, 1.46]]) { const l = new THREE.Mesh(new THREE.TorusGeometry(r, 0.022, 10, 80), lipM); l.rotation.x = Math.PI / 2; l.position.y = y; G[2].add(l); }
  const cj = contact(1.05, 0.85); cj.position.y = 0.012; G[2].add(cj); const cf = contact(0.42, 0.7); cf.position.set(-0.98, 0.012, 0); G[2].add(cf);
  const prof = [[0.16, 1.62], [0.16, 1.78], [0.95, 2.75], [1.0, 3.0]].map(p => new THREE.Vector2(p[0], p[1])); const fg = new THREE.LatheGeometry(prof, 64);
  G[2].add(new THREE.Mesh(fg, glass)); G[2].add(rim(fg, '#dffcff', 2.0, 0.9));
  const jp = [[0.0, 0.02], [0.62, 0.02], [0.66, 0.1], [0.66, 1.2], [0.5, 1.36], [0.5, 1.46]].map(p => new THREE.Vector2(p[0], p[1])); const jg = new THREE.LatheGeometry(jp, 64);
  G[2].add(new THREE.Mesh(jg, glass)); G[2].add(rim(jg, '#dffcff', 2.0, 0.9));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.055, 16, 48), new THREE.MeshStandardMaterial({ color: PAL.brass, emissive: PAL.amber, emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.4 })); ring.rotation.x = Math.PI / 2; ring.position.y = 1.7; G[2].add(ring);
  const rg = glow(PAL.amber, 1.5, 0.6); rg.position.set(0, 1.7, 0.1); G[2].add(rg);
  const fallMat = beadMat.clone(); fallMat.color.set('#ff9a2e'); fallMat.emissive.set('#ff6a00'); fallMat.emissiveIntensity = 0.75;
  const FALL = [0, 1, 2, 3, 4].map(() => { const b = new THREE.Mesh(beadGeo, fallMat); b.scale.setScalar(0.08); G[2].add(b); return b; }); Object.assign(G[2].userData, { rg, FALL, ring });
  const n = 150, im = new THREE.InstancedMesh(beadGeo, beadMat, n), d = new THREE.Object3D(); let i = 0;
  const placed = [], far2 = p => placed.every(q => q.distanceToSquared(p) > 0.0256); let tries = 0;
  while (i < 96 && tries++ < 60000) { const y = 1.99 + Math.pow(rnd(), 0.9) * 0.66, rmax = 0.16 + (y - 1.78) * 0.80 - 0.105; if (rmax < 0) continue; const a = rnd() * 6.283, q = Math.sqrt(rnd()) * rmax, p = new V3(Math.cos(a) * q, y, Math.sin(a) * q); if (!far2(p)) continue; placed.push(p); d.position.copy(p); d.scale.setScalar(0.08); d.updateMatrix(); im.setMatrixAt(i++, d.matrix); }
  placed.slice(0, i).sort((p, q) => p.y - q.y).forEach((p, j) => { d.position.copy(p); d.scale.setScalar(0.08); d.updateMatrix(); im.setMatrixAt(j, d.matrix); }); const FN = i;
  im.count = i; G[2].add(im);
  const jim = new THREE.InstancedMesh(beadGeo, beadMat, 200); let ji = 0; const jc = []; for (let c = 0; c < 14000; c++) { const a = rnd() * 6.283, q = Math.sqrt(rnd()) * 0.54; jc.push(new V3(Math.cos(a) * q, 0.105 + rnd() * 0.95, Math.sin(a) * q)); } jc.sort((p, q) => p.y - q.y);
  for (const p of jc) { if (ji >= 150) break; if (!far2(p)) continue; placed.push(p); d.position.copy(p); d.scale.setScalar(0.08); d.updateMatrix(); jim.setMatrixAt(ji++, d.matrix); } jim.count = ji; G[2].add(jim); G[2].userData.pile = { im, jim, fn: FN, full: ji, top: placed[placed.length - 1].y };
  const fl = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.1, 72), new THREE.MeshStandardMaterial({ color: '#a8937e', map: TEX.floor, roughness: 0.9 })); topUV(fl); fl.position.y = -0.05; fl.receiveShadow = true; G[2].add(fl);
  const stand = new THREE.MeshStandardMaterial({ color: '#3a444d', roughness: 0.5, metalness: 0.3 }); const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.5, 12), stand); pole.position.set(-0.98, 1.25, 0); pole.castShadow = true; G[2].add(pole);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.92, 12), stand); arm.rotation.z = Math.PI / 2; arm.position.set(-0.59, 1.7, 0); arm.scale.y = 0.85; G[2].add(arm);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.06, 32), stand); foot.position.set(-0.98, 0.03, 0); foot.castShadow = true; G[2].add(foot);
  const sp = glow('#8fb6c9', 9, 0.16); sp.position.set(0, 2.1, -2.5); G[2].add(sp);
}
{ // 3: diagram stage. The stomach opened like a door, contents and the exit ring in view, one label.
  const s = stomach('cut'); s.scale.setScalar(0.84); s.position.set(-0.8, 0.14, 0); G[3].add(s); G[3].userData.s = s;
  // script line 4: big pieces ride to the exit and are pushed back; small bits pass the ring
  const lump = new THREE.MeshStandardMaterial({ color: '#f29a2e', emissive: '#ff7a10', emissiveIntensity: 0.45, roughness: 0.5, flatShading: true });
  const BIG = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 1), lump); s.add(m); return m; });
  const BITS = [...Array(10)].map(() => { const m = new THREE.Mesh(beadGeo, beadMat); m.scale.setScalar(0.034); s.add(m); return m; });
  G[3].userData.grind = { BIG, BITS };
  const back = glow('#7fe0d2', 10, 0.2); back.position.set(0, 0.6, -3); G[3].add(back);
}

const CAM = [
  k => { cam.position.set(0.35 - 0.5 * k, 0.1, 12.4 - 0.9 * k); cam.lookAt(0.1, 0.3, 0); key.position.set(4, 6, 6); },
  k => { cam.position.set(0.25 - 0.3 * k, 1.2, 7.3 - 0.5 * k); cam.lookAt(0, 2.0 + 0.08 * k, 0); key.position.set(-2.5, 4, 9); },
  k => { cam.position.set(0.9 - 0.9 * k, 3.0, 7.0 - 0.4 * k); cam.lookAt(0, 1.82, 0); key.position.set(1.0, 8, 3.2); },
  k => { cam.position.set(-0.3 + 0.4 * k, 0.2, 12.2 - 0.7 * k); cam.lookAt(0.1, 0.35, 0); key.position.set(3, 5, 7); },
];
const TAGS = [null, null, [{ t: 'One at a time', at: () => new V3(0, 1.7, 0), dx: 252, dy: -44 }], [{ t: 'Exit ring', at: () => frame(0.87).P.clone().multiplyScalar(0.84).add(new V3(-0.8, 0.14, 0)), dx: 40, dy: -150 }]];
const $ = id => document.getElementById(id);
// ---------- motion (2026-12-27): beads squeeze through the ring one at a time, captions pop a word at a time ----------
const PERIOD = 0.62;
function setFall(tt, grow = false) { const { rg, FALL, ring, pile } = G[2].userData; let pulse = 0; const rel = Math.floor(tt / PERIOD);
  FALL.forEach((b, j) => { const n = rel - j, tn = tt - n * PERIOD; let y;
    if (tn < 0.30) { const q = tn / 0.30; y = 1.92 - 0.30 * q * q * (3 - 2 * q); if (j === 0) pulse = Math.sin(q * Math.PI); } else y = 1.62 - 3.4 * (tn - 0.30) * (tn - 0.30);
    b.visible = n >= 0 && y > pile.top + 0.06; if (b.visible) b.position.set(0, y, 0); });
  rg.material.opacity = 0.45 + 0.5 * pulse; ring.material.emissiveIntensity = 0.7 + 1.3 * pulse;
  pile.jim.count = grow ? Math.max(1, Math.min(pile.full, pile.full - 30 + rel * 6)) : pile.full;
  pile.im.position.y = grow ? -0.03 * rel - 0.045 * pulse : 0; pile.im.count = grow ? Math.max(10, pile.fn - 5 * rel) : pile.fn; rg.scale.setScalar(1.5 + 1.1 * pulse); }
// peristalsis: a slow squeeze travelling down the stomach wall (motion only)
const SBASE = SGEO.attributes.position.array.slice();
function setWave(t, amp = 0.085) { const p = SGEO.attributes.position, seg = 160, rs = 48; for (let i = 0; i <= seg; i++) { const u = i / seg, f = frame(u), env = Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.12) / 0.7))), w = t === null ? 1 : 1 - amp * env * Math.max(0, Math.sin(Math.PI * 2 * (u * 2.2 - t * 0.55))); for (let j = 0; j <= rs; j++) { const q = (i * (rs + 1) + j) * 3; p.array[q] = f.P.x + (SBASE[q] - f.P.x) * w; p.array[q + 1] = f.P.y + (SBASE[q + 1] - f.P.y) * w; p.array[q + 2] = f.P.z + (SBASE[q + 2] - f.P.z) * w; } } p.needsUpdate = true; SGEO.computeVertexNormals(); }
const TL = await (await fetch('timeline.json')).json();   // shots and word times, made from script.json by make_timeline.py
const onCurve = (u, off = 0) => { const f = frame(Math.min(1, Math.max(0, u))); const p = f.P.clone().addScaledVector(f.N, off); p.z = -Math.min(0.2, rad(u) * 0.5); return p; };
function setGrind(t) { const { BIG, BITS } = G[3].userData.grind;
  BIG.forEach((m, j) => { const c = t * 0.75 + j * 0.5, ph = c % 1, u = ph < 0.55 ? 0.60 + 0.20 * (ph / 0.55) : 0.80 - 0.20 * Math.pow((ph - 0.55) / 0.45, 0.6);
    m.position.copy(onCurve(u, j ? 0.05 : -0.04)); m.rotation.set(t * 2 + j, t * 1.3, 0); m.scale.setScalar(Math.max(0.62, 1 - 0.1 * Math.floor(c))); });
  BITS.forEach((m, j) => { const ph = (t * 0.6 + j / 10) % 1; m.position.copy(onCurve(0.80 + 0.2 * ph, 0.02 * Math.sin(j * 2.1 + t * 5))); }); }
function showText(s, lab, cap, isKey, pop = 1, tags = true) {
  $('lab').textContent = lab; $('cap').textContent = cap; $('cap').className = isKey ? 'key' : ''; $('cap').style.transform = `scale(${pop})`; $('cap').style.opacity = Math.min(1, pop * 1.2 - 0.2 + (pop >= 1 ? 1 : 0));
  $('tags').innerHTML = ''; for (const g of (tags ? TAGS[s] : null) || []) { const p = g.at().project(cam); const d = document.createElement('div'); d.className = 'tag'; d.textContent = g.t; d.style.left = ((p.x + 1) / 2 * 1080 + g.dx) + 'px'; d.style.top = ((1 - p.y) / 2 * 1920 + g.dy) + 'px'; $('tags').appendChild(d); } }
const EXIT = frame(0.87).P.clone().multiplyScalar(0.84).add(new V3(-0.8, 0.14, 0));
const MCAM = { 0: k => { cam.position.set(0.35 - 0.4 * k, 0.1, 12.4 - 2.2 * k); cam.lookAt(0.1, 0.3, 0); key.position.set(4, 6, 6); }, 3: k => { cam.position.set(-0.3 + 0.9 * k, 0.2 - 0.1 * k, 12.2 - 4.4 * k); cam.lookAt(0.1 + (EXIT.x - 0.1) * 0.8 * k, 0.35 + (EXIT.y - 0.35) * 0.8 * k, 0); key.position.set(3, 5, 7); }, close: k => { cam.position.set(0.25, 1.2 + 0.1 * k, 7.0 + 0.9 * k); cam.lookAt(0, 2.0, 0); key.position.set(-2.5, 4, 9); }, 1: k => { cam.position.set(0.5 - 0.5 * k, 1.15 + 0.15 * k, 8.3 - 1.9 * k); cam.lookAt(0, 1.75 + 0.55 * k, 0); key.position.set(-2.5, 4, 9); }, 2: k => { cam.position.set(1.1 - 1.1 * k, 3.0 - 0.25 * k, 7.6 - 1.5 * k); cam.lookAt(0, 1.82 - 0.14 * k, 0); key.position.set(1.0, 8, 3.2); } };
function draw(s, k, mcam = null) { G.forEach((g, i) => g.visible = i === s); scene.background = BG[s]; (mcam || CAM[s])(k); cam.updateMatrixWorld();
  key.intensity = s === 2 ? 2.9 : 2.4; hemi.intensity = s === 2 ? 0.45 : s === 1 ? 1.6 : 0.95; key.target.position.set(0, s === 1 || s === 2 ? 1 : 0, 0); renderer.render(scene, cam); }
window.DUR = TL.dur;
window.renderAt = t => {
  if (t >= 100) { const tt = Math.min(TL.dur - 0.001, t - 100), m = TL.shots.find(m => tt < m.t1) || TL.shots[TL.shots.length - 1], loc = tt - m.t0, k = loc / (m.t1 - m.t0), e = k * k * (3 - 2 * k) * 0.5 + k * 0.5, close = m.cam === 'close';
    const u1 = G[1].userData; u1.dust.rotation.y = tt * 0.05; u1.s.rotation.z = 0.05 + 0.02 * Math.sin(tt * 1.3); u1.halo.material.opacity = 0.3 + 0.1 * Math.sin(tt * 2.6);
    G[0].userData.s.rotation.y = 0.42 + 0.3 * e; PERSON.position.x = 0;
    setPose(close ? 1.3 + loc : loc, true); setWave(m.s === 1 ? tt : null); setFall(m.s === 2 ? loc + 0.2 : 0.94, m.s === 2); setGrind(m.s === 3 ? loc : 0.3);
    draw(m.s, e, MCAM[m.cam || m.s]);
    let w = null; for (const x of m.words) if (tt >= x[0]) w = x; const age = w ? tt - w[0] : 0, q = Math.min(1, age / 0.10), pop = w ? 0.72 + 0.28 * (1 - Math.pow(1 - q, 3)) + 0.06 * Math.sin(q * Math.PI) : 1;
    showText(m.s, m.lab, w ? w[1] : '', w ? !!w[2] : false, pop, m.s === 3); $('note').textContent = m.note && loc > 0.4 ? m.note : ''; return; }
  const s = Math.min(3, Math.floor(t / 10)), k = (t % 10) / 10; PERSON.position.x = 0; setPose(2.4); setWave(null); G[1].userData.s.rotation.z = 0.05; G[0].userData.s.rotation.y = 0.42; setFall(0.62 + 0.32); setGrind(0.3); draw(s, k); showText(s, SHOTS[s].lab, SHOTS[s].cap, SHOTS[s].key); $('note').textContent = '';
};
// ================= cut 2 (2026-12-27): designed from the script, clause by clause =================
// Hero object: the meal. Kitchen after lunch -> inside -> the exit -> a funnel on the same table -> grinding -> sent back -> kitchen at dusk.
const K = new THREE.Group(), IN = new THREE.Group(); scene.add(K, IN); K.visible = IN.visible = false;
const PPAR = PERSON.parent, lerp = (a, b, k) => a + (b - a) * k, sm = k => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
const PX = -0.45, LENS = new V3(PX + 0.07, 1.27, 0.26);
const WALL = std('#e9dcc6', { roughness: 0.95 }), SKY = new THREE.MeshBasicMaterial({ color: '#bfe6ff', toneMapped: false });
{ // the kitchen: built for this script (lunch, hours passing, a funnel on the table)
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(16, 11), WALL); wall.position.set(0, 4, -2.2); wall.receiveShadow = true; K.add(wall);
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(16, 12), std('#9c7650', { map: TEX.floor, roughness: 0.85 })); fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true; K.add(fl);
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(16, 0.16, 0.05), std('#f6efe2')); skirt.position.set(0, 0.08, -2.17); K.add(skirt);
  const win = new THREE.Group(); win.position.set(0.92, 2.2, -2.18); const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.35), SKY); win.add(pane);
  for (const [w, h, x, y] of [[1.26, 0.08, 0, 0.71], [1.26, 0.08, 0, -0.71], [0.08, 1.5, -0.59, 0], [0.08, 1.5, 0.59, 0], [0.05, 1.35, 0, 0], [1.1, 0.05, 0, 0.1]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.07), std('#fbf6ec')); b.position.set(x, y, 0.03); b.castShadow = true; win.add(b); }
  const sill = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.2), std('#fbf6ec')); sill.position.set(0, -0.76, 0.1); win.add(sill); K.add(win);
  const clock = new THREE.Group(); clock.position.set(-1.45, 1.95, -2.16); clock.scale.setScalar(0.8);
  clock.add(new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 40).rotateX(Math.PI / 2), std('#fdfaf3', { roughness: 0.5 })));
  const rimc = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 10, 48), std('#2c3e50', { roughness: 0.4 })); clock.add(rimc);
  for (let i = 0; i < 12; i++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.02, i % 3 ? 0.05 : 0.09, 0.01), std('#2c3e50')); const a = i / 12 * Math.PI * 2; t.position.set(Math.sin(a) * 0.29, Math.cos(a) * 0.29, 0.03); t.rotation.z = -a; clock.add(t); }
  const hand = (len, w, col) => { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.012), std(col)); m.position.y = len / 2 - 0.03; g.add(m); g.position.z = 0.04; clock.add(g); return g; };
  const hh = hand(0.19, 0.035, '#2c3e50'), mh = hand(0.27, 0.022, '#d9772e'); K.add(clock);
  const tb = new THREE.Group(); tb.position.set(0.62, 0, -0.3); const wood = std(PAL.wood, { roughness: 0.6 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.05, 48), wood); top.position.y = 0.78; top.castShadow = top.receiveShadow = true; tb.add(top);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.76, 16), wood); leg.position.y = 0.38; leg.castShadow = true; tb.add(leg);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.04, 32), wood); base.position.y = 0.02; tb.add(base);
  const setting = new THREE.Group(); const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.13, 0.025, 32), std('#f6f2ea', { roughness: 0.35 })); plate.position.set(-0.12, 0.818, 0.12); setting.add(plate);
  for (const [x, z] of [[-0.17, 0.1], [-0.08, 0.17], [-0.11, 0.08]]) { const c = new THREE.Mesh(beadGeo, beadMat); c.scale.setScalar(0.018); c.position.set(x, 0.84, z); setting.add(c); }
  const fork = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.008, 0.2), std('#c9d0d6', { metalness: 0.8, roughness: 0.3 })); fork.position.set(0.1, 0.812, 0.14); fork.rotation.y = 0.3; setting.add(fork);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.042, 0.12, 20), std('#7fd3c6', { roughness: 0.4 })); cup.position.set(0.2, 0.866, -0.14); setting.add(cup); tb.add(setting);
  const sh = contact(0.6, 0.6); sh.position.set(0, 0.01, 0); tb.add(sh); K.add(tb); K.userData.tb = tb;
  const ps = contact(0.5, 0.75); ps.position.set(PX, 0.011, 0); K.add(ps);
  // the window on the torso: the meal, still inside
  const lens = new THREE.Group(); lens.position.copy(LENS);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.19, 48), new THREE.MeshBasicMaterial({ color: '#2a0f16', toneMapped: false })); lens.add(disc);
  const lr = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.012, 10, 64), new THREE.MeshBasicMaterial({ color: '#fff3df', toneMapped: false })); lr.position.z = 0.004; lens.add(lr);
  const mini = stomach('cut'); mini.traverse(o => { if (o.material && o.material.clippingPlanes) o.material.clippingPlanes[0].constant = LENS.z + 0.03; }); mini.scale.setScalar(0.088); mini.position.set(-1.1 * 0.088, -0.9 * 0.088, 0.03); lens.add(mini); lens.add(glow(PAL.amber, 0.7, 0.35)); K.add(lens);
  const mim = mini.children.find(c => c.isInstancedMesh);
  const lamp = new THREE.PointLight('#ffb36b', 0, 9, 1.6); lamp.position.set(1.6, 2.6, 1.2); K.add(lamp);
  const bite = new THREE.Mesh(beadGeo, new THREE.MeshBasicMaterial({ color: '#ffb347', toneMapped: false, depthTest: false })); bite.scale.setScalar(0.035); bite.renderOrder = 20; const bg = glow(PAL.amberHot, 0.5, 0.8); bg.material.depthTest = false; bg.renderOrder = 19; bg.scale.setScalar(9); bite.add(bg); K.add(bite);
  Object.assign(K.userData, { hh, mh, setting, mim, mfull: mim.count, lamp, lens, bite });
}
// the opening's acting and props, built for this script by Blender (act_opening.py), played here
let ACT = null; try { const g = await new GLTFLoader().loadAsync('assets/scene_opening.glb'); ACT = { root: g.scene, mixer: new THREE.AnimationMixer(g.scene), dur: g.animations[0].duration }; g.animations.forEach(c => ACT.mixer.clipAction(c).play());
  g.scene.traverse(o => { if (!o.isMesh) return; o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; const m = o.material; m.envMapIntensity = 2.2; if (m.name === 'hair') { m.transparent = false; m.alphaTest = 0.35; m.side = THREE.DoubleSide; } });
  g.scene.scale.setScalar(1.1); g.scene.position.set(PX, 0, 0); g.scene.visible = false; K.add(g.scene); } catch (e) { console.warn('no Blender scene, using the code-built opening'); }
const S2 = stomach('cut'); S2.scale.setScalar(0.84); S2.position.set(-0.9, 0.5, 0); IN.add(S2); const S2IM = S2.children.find(c => c.isInstancedMesh), S2FULL = S2IM.count;
const EX2 = frame(0.87).P.clone().multiplyScalar(0.84).add(S2.position);
{ const back = glow('#3fd0c4', 12, 0.36); back.position.set(0, 1.3, -3); IN.add(back);
  const ghost = new THREE.Group(); ghost.position.set(0, 1.3, -2.4); const gm = o => new THREE.MeshBasicMaterial({ color: '#cfeef0', transparent: true, opacity: o, depthWrite: false, toneMapped: false });
  ghost.add(new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.03, 8, 96), gm(0.45)));
  for (let i = 0; i < 12; i++) { const t = new THREE.Mesh(new THREE.PlaneGeometry(0.05, i % 3 ? 0.18 : 0.34), gm(0.45)); const a = i / 12 * Math.PI * 2; t.position.set(Math.sin(a) * 2.2, Math.cos(a) * 2.2, 0); t.rotation.z = -a; ghost.add(t); }
  const arc = new THREE.Mesh(new THREE.RingGeometry(1.55, 2.02, 64, 1, 0, 0.01), new THREE.MeshBasicMaterial({ color: PAL.amber, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); ghost.add(arc);
  const gh = new THREE.Group(), ghm = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 1.6), gm(0.7)); ghm.position.y = 0.8; gh.add(ghm); ghost.add(gh); IN.add(ghost);
  const pass = [...Array(5)].map(() => { const m = new THREE.Mesh(beadGeo, beadMat); m.scale.setScalar(0.04); S2.add(m); return m; });
  const eg = glow(PAL.amberHot, 1.4, 0); eg.position.copy(frame(0.87).P); S2.add(eg);
  IN.userData = { ghost, arc, gh, pass, eg }; }
// inside the cutaway (group 3): pieces that really break up, a size check, and a piece thrown back
const CS = G[3].userData.s, lumpM = new THREE.MeshStandardMaterial({ color: '#c9561a', emissive: '#a83a08', emissiveIntensity: 0.35, roughness: 0.6, flatShading: true });
const CHUNK = [0.5, 0.6, 0.7].map(u => { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 0), lumpM); m.userData.u = u; CS.add(m); return m; });
const GBIT = [...Array(24)].map((_, i) => { const m = new THREE.Mesh(beadGeo, beadMat); m.scale.setScalar(0.034); m.userData = { c: i % 3, n: Math.floor(i / 3) % 4, k: Math.floor(i / 12) }; CS.add(m); return m; });
const SAMPLE = new THREE.Mesh(beadGeo, beadMat); SAMPLE.scale.setScalar(0.034); SAMPLE.position.copy(onCurve(0.79, 0.0)); CS.add(SAMPLE);
const RULER = new THREE.Mesh(new THREE.PlaneGeometry(0.068 * 9, 0.11), new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthTest: false, map: canvasTex(900, 162, (x, w, h) => { x.fillStyle = 'rgba(250,246,236,0.96)'; x.fillRect(0, 0, w, h); for (let i = 0; i <= 18; i++) { const px = i * 50; x.fillStyle = (i === 8 || i === 10) ? '#e07a1a' : '#22323f'; x.fillRect(px - (i === 8 || i === 10 ? 4 : 2), 0, i === 8 || i === 10 ? 8 : 4, i % 2 ? 50 : 86); } x.fillStyle = 'rgba(224,122,26,0.25)'; x.fillRect(400, 0, 100, h); }, [1, 1], true) }));
RULER.renderOrder = 9; RULER.position.copy(onCurve(0.69, 0.0)).add(new V3(0, -0.2, 0.08)); CS.add(RULER);
const BACKP = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 0), lumpM); CS.add(BACKP);
const GC = onCurve(0.69, 0.0), PIECE = [...Array(8)].map((_, i) => { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), lumpM); m.userData.b = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]; CS.add(m); return m; });
const SPLIT = [0.62, 1.38, 2.1], PSC = [0.30, 0.2, 0.12, 0.036], PDIR = [[0.17, 0.02], [0.03, 0.11], [0.085, -0.03]];
const CRACK = glow('#fff6dc', 1.2, 0); CRACK.position.copy(GC); CS.add(CRACK);
function crack(loc) { let lv = 0, sc = PSC[0], hit = 0; const off = [0, 0, 0]; SPLIT.forEach((t0, L) => { const p = sm((loc - t0) / 0.28); off[L] = p; if (loc > t0) lv = L + 1; hit = Math.max(hit, Math.exp(-Math.pow((loc - t0) * 9, 2))); sc = lerp(sc, PSC[L + 1], p); });
  const pre = Math.max(...SPLIT.map(t0 => Math.exp(-Math.pow((loc - t0 + 0.12) * 11, 2))));
  PIECE.forEach((m, i) => { const b = m.userData.b; m.visible = true; m.position.copy(GC); for (let L = 0; L < 3; L++) { m.position.x += PDIR[L][0] * b[L] * off[L]; m.position.y += PDIR[L][1] * b[L] * off[L]; } m.position.z = GC.z - 0.01 * i; m.rotation.set(i + loc * 0.5 * b[0], i * 2 + loc * 0.4, i); m.scale.set(sc * (1 + 0.22 * pre), sc * (1 - 0.3 * pre), sc); });
  CRACK.material.opacity = 0.85 * hit; CRACK.scale.setScalar(0.7 + 1.1 * hit); return pre; }
const RING3 = CS.children.find(c => c.isGroup), LOBE = RING3.children.filter(c => c.isMesh).map(m => [m, m.position.clone()]);
const setRing = c => LOBE.forEach(([m, p]) => { m.position.copy(p).multiplyScalar(1 - 0.62 * c); m.scale.setScalar(1.15 + 0.35 * c); });
const FLASH = glow('#fff1cf', 1.3, 0); FLASH.position.copy(frame(0.87).P); CS.add(FLASH);
const FLOOR2 = G[2].children.find(c => c.geometry && c.geometry.parameters && c.geometry.parameters.radiusTop === 2.3), SPOT2 = G[2].children.filter(c => c.isSprite && c.scale.x > 5);
const WORDS = TL.shots.flatMap(s => s.words), at = (w, n = 0) => WORDS.filter(x => x[1].toLowerCase() === w)[n][0];
const T = { b: TL.shots[1].t0, c1: TL.shots[2].t0, c2: at('funnel') - 0.1, d1: TL.shots[3].t0, d1b: at('two') - 0.1, d2: at('most') - 0.1, e: TL.shots[4].t0, end: TL.dur };
const SEQ = [['a', 0, T.b, 'After lunch'], ['b', T.b, T.c1, 'Inside your stomach'], ['c1', T.c1, T.c2, 'The exit'], ['c2', T.c2, T.d1, 'Kitchen model'], ['d1', T.d1, T.d1b, 'Inside your stomach'], ['d1b', T.d1b, T.d2, 'Zoomed in'], ['d2', T.d2, T.e, 'Too big'], ['e', T.e, T.end, 'Hours later']];
const DAY = [new THREE.Color('#bfe6ff'), new THREE.Color('#ffd08a'), new THREE.Color('#3d4378')], KEYC = [new THREE.Color('#fff1dc'), new THREE.Color('#ffb37a'), new THREE.Color('#8f9fd8')], WALLC = [new THREE.Color('#e9dcc6'), new THREE.Color('#e8c9a6'), new THREE.Color('#8f8aa3')];
const tri = (arr, d, out) => d < 0.5 ? out.copy(arr[0]).lerp(arr[1], d * 2) : out.copy(arr[1]).lerp(arr[2], d * 2 - 1);
function kitchen(day, mealLeft, lampOn) { const u = K.userData; tri(DAY, day, SKY.color); tri(KEYC, day, key.color); tri(WALLC, day, WALL.color);
  const hrs = 12.5 + 4.3 * day; u.hh.rotation.z = -(hrs / 12) * Math.PI * 2; u.mh.rotation.z = -(hrs % 1) * Math.PI * 2;
  u.mim.count = Math.max(6, Math.round(u.mfull * mealLeft)); u.lamp.intensity = lampOn * 14; key.intensity = lerp(2.6, 1.0, day); hemi.intensity = lerp(1.5, 0.75, day); key.position.set(3.5, 5.5, 5); key.target.position.set(0, 1, 0); }
function idle(t, nod = 0, eat = 0, look = 0) { setPose(0); if (eat > 0) { addRot(BONE('upperarm01R'), -0.9 * eat, 0, 0.3 * eat); addRot(BONE('lowerarm01R'), -2.0 * eat, 0, 0.4 * eat); addRot(BONE('head'), 0.12 * eat, 0, 0); } if (look) addRot(BONE('head'), -0.1 * look, 0.55 * look, 0); const br = Math.sin(t * 2.2); for (const n of ['spine03', 'spine02']) addRot(BONE(n), -0.008 * br, 0.012 * Math.sin(t * 0.7), 0); addRot(BONE('head'), 0.16 * nod + 0.01 * br, 0.05 * Math.sin(t * 0.5), 0); addRot(BONE('upperarm01R'), 0.012 * br, 0, 0); addRot(BONE('upperarm01L'), 0.012 * br, 0, 0); }
function grind(loc) { // wall squeezes pass; at each one the pieces shrink and shed bits that drift to the exit
  CHUNK.forEach((m, j) => { const steps = Math.max(0, Math.min(4, Math.floor((loc - 0.45 - j * 0.22) / 0.95) + 1)), ph = ((loc - 0.45 - j * 0.22) / 0.95) % 1, sq = loc > 0.45 + j * 0.22 ? Math.exp(-ph * 9) : 0;
    const u = m.userData.u + 0.025 * Math.sin(loc * 1.7 + j * 2); m.position.copy(onCurve(u, (j - 1) * 0.07)); m.rotation.set(loc * 1.4 + j, loc * 0.9, j); const sc = Math.max(0.3, 1 - 0.19 * steps); m.scale.set(sc * (1 + 0.25 * sq), sc * (1 - 0.3 * sq), sc); m.visible = true; });
  GBIT.forEach(b => { const { c, n, k } = b.userData, born = 0.45 + c * 0.22 + n * 0.95, age = loc - born; b.visible = age > 0; if (!b.visible) return; const u0 = CHUNK[c].userData.u, u = Math.min(1, u0 + 0.05 + age * 0.085), burst = Math.min(1, age * 5);
    b.position.copy(onCurve(u, ((c - 1) * 0.07 + (k ? 0.09 : -0.07) * burst) * Math.max(0.15, 1 - Math.max(0, u - 0.78) * 9))); b.position.z -= 0.02 * k; }); }
function sentBack(loc) { const P = 1.3, ph = (loc % P) / P; let u, off = 0;
  if (ph < 0.36) u = 0.6 + 0.235 * sm(ph / 0.36); else if (ph < 0.44) u = 0.835; else { const q = (ph - 0.44) / 0.56; u = 0.835 - 0.36 * (1 - Math.pow(1 - q, 2.2)); off = -0.2 * Math.sin(q * Math.PI); }
  BACKP.position.copy(onCurve(u, off)); BACKP.rotation.set(loc * 3, loc * 2, 0); const hit = ph >= 0.34 && ph < 0.5 ? Math.sin((ph - 0.34) / 0.16 * Math.PI) : 0, close = sm((ph - 0.2) / 0.14) * (1 - sm((ph - 0.62) / 0.2));
  BACKP.scale.set(1.25 * (1 - 0.3 * hit), 1.25 * (1 + 0.2 * hit), 1.25); FLASH.material.opacity = 0.9 * hit; FLASH.scale.setScalar(1.0 + 1.0 * hit); setRing(close);
  GBIT.forEach((b, i) => { b.visible = i < 7; if (!b.visible) return; const p = (loc * 0.42 + i / 7) % 1; b.position.copy(onCurve(0.87 + 0.13 * p, 0.02 * Math.sin(i * 2.3))); }); }
function text2(lab, tt, note, tag) { let w = null; for (const x of WORDS) if (tt >= x[0]) w = x; const age = w ? tt - w[0] : 0, q = Math.min(1, age / 0.10), pop = w ? 0.72 + 0.28 * (1 - Math.pow(1 - q, 3)) + 0.06 * Math.sin(q * Math.PI) : 1;
  $('lab').innerHTML = `<span>${lab}</span>`; const dk = K.visible && SKY.color.b > 0.45 && WALL.color.r > 0.8; $('logo').style.display = dk ? 'none' : ''; $('logoD').style.display = dk ? '' : 'none'; $('cap').textContent = w ? w[1] : ''; $('cap').className = w && w[2] ? 'key' : ''; $('cap').style.transform = `scale(${pop})`; $('cap').style.opacity = 1; $('note').textContent = note || '';
  $('tags').innerHTML = ''; if (tag) { const p = tag.at.clone().project(cam), d = document.createElement('div'); d.className = 'tag'; d.textContent = tag.t; d.style.left = ((p.x + 1) / 2 * 1080 + tag.dx) + 'px'; d.style.top = ((1 - p.y) / 2 * 1920 + tag.dy) + 'px'; $('tags').appendChild(d); } }
const EX3 = frame(0.87).P.clone().multiplyScalar(0.84).add(new V3(-0.8, 0.14, 0)), SMP = () => SAMPLE.getWorldPosition(new V3());
function cut2(tt) { tt = Math.min(TL.dur - 0.001, Math.max(0, tt)); const q = SEQ.find(s => tt < s[2]) || SEQ[SEQ.length - 1], [id, t0, t1, lab] = q, loc = tt - t0, k = loc / (t1 - t0), e = sm(k) * 0.5 + k * 0.5;
  const kit = id === 'a' || id === 'e' || id === 'c2'; K.visible = kit; IN.visible = id === 'b' || id === 'c1'; G.forEach((g, i) => g.visible = (i === 3 && id[0] === 'd') || (i === 2 && id === 'c2'));
  if (PERSON.parent !== K) { K.add(PERSON); PERSON.rotation.y = 0; } PERSON.position.set(PX, 0, 0); PERSON.visible = id !== 'c2';
  G[2].scale.setScalar(id === 'c2' ? 0.3 : 1); G[2].position.set(id === 'c2' ? 0.62 : 0, id === 'c2' ? 0.805 : 0, id === 'c2' ? -0.3 : 0); if (FLOOR2) FLOOR2.visible = id !== 'c2'; SPOT2.forEach(s => s.visible = id !== 'c2'); K.userData.setting.visible = id !== 'c2'; K.userData.lens.visible = id !== 'c2';
  [...CHUNK, ...GBIT, ...PIECE, SAMPLE, RULER, BACKP].forEach(o => o.visible = false); if (ACT) ACT.root.visible = false; K.userData.tb.visible = true; FLASH.material.opacity = 0; CRACK.material.opacity = 0; setRing(0); G[3].userData.grind.BIG.forEach(o => o.visible = false); G[3].userData.grind.BITS.forEach(o => o.visible = false);
  key.color.set('#ffe6c8'); key.intensity = 2.4; hemi.intensity = 0.95; K.userData.lamp.intensity = 0; setWave(null); let note = '', tag = null; scene.background = BG[0];
  if (id === 'a') { const hrs = sm((tt - (at('hours') - 0.25)) / 1.3); kitchen(0.04 + 0.5 * hrs, 1 - 0.1 * hrs, 0); const eat = ACT ? 0 : sm(tt / 0.4) * (1 - sm((tt - 0.7) / 0.45)); idle(tt, 0, eat); if (ACT) { ACT.root.visible = true; PERSON.visible = false; K.userData.tb.visible = false; ACT.mixer.setTime(Math.min(ACT.dur - 0.001, tt)); }
    const u = K.userData, sw = sm((tt - 0.6) / 0.55), open = sm((tt - 1.1) / 0.22); u.bite.visible = tt > 0.58 && tt < 1.22; u.bite.position.set(lerp(PX, LENS.x, sw), lerp(1.66, LENS.y + 0.1, sw), 0.3); u.lens.scale.setScalar(Math.max(0.001, open * (1 + 0.18 * Math.sin(open * Math.PI))));
    const z = sm(k * 1.15); cam.position.set(lerp(-0.1, LENS.x + 0.08, z), lerp(1.5, 1.3, z), lerp(5.4, 3.3, z)); cam.lookAt(lerp(-0.2, LENS.x, z), lerp(1.42, 1.22, z), 0); }
  if (id === 'b') { const u = IN.userData, hr = 4 * sm(k * 1.08); u.ghost.visible = true; u.gh.rotation.z = -(hr / 12) * Math.PI * 2; u.arc.geometry.dispose(); u.arc.geometry = new THREE.RingGeometry(1.55, 2.02, 64, 1, Math.PI / 2 - (hr / 12) * Math.PI * 2, (hr / 12) * Math.PI * 2 + 0.001);
    S2IM.count = Math.round(S2FULL * (1 - 0.5 * sm(k))); S2.rotation.y = 0; u.pass.forEach((p, i) => { const ph = (tt * 0.5 + i / 5) % 1; p.position.copy(onCurve(0.84 + 0.16 * ph, 0)); }); u.eg.material.opacity = 0.25;
    cam.position.set(0.3 - 0.3 * e, 1.2, 11.2 - 1.2 * e); cam.lookAt(0, 0.82, 0); key.position.set(4, 6, 6); key.target.position.set(0, 0.5, 0); }
  if (id === 'c1') { const u = IN.userData; u.ghost.visible = false; S2IM.count = Math.round(S2FULL * 0.5); S2.rotation.y = 0; let pulse = 0; u.pass.forEach((p, i) => { const ph = (tt * 0.55 + i / 5) % 1; p.position.copy(onCurve(0.80 + 0.2 * ph, 0)); pulse = Math.max(pulse, Math.exp(-Math.pow((ph - 0.35) * 9, 2))); }); u.eg.material.opacity = 0.2 + 0.6 * pulse;
    cam.position.set(EX2.x - 0.1 + 0.3 * e, EX2.y + 0.9 - 0.3 * e, 6.6 - 1.7 * e); cam.lookAt(EX2.x - 0.42 + 0.14 * e, EX2.y + 0.5 - 0.14 * e, 0); key.position.set(4, 6, 6); key.target.position.set(1, 0, 0); }
  if (id === 'c2') { kitchen(0.3, 1, 0); K.userData.bite.visible = false; setFall(loc + 0.2, true); const ry = 0.805 + 1.7 * 0.3; cam.position.set(0.62 + 0.35 - 0.2 * e, ry + 0.34, 2.75 - 0.45 * e); cam.lookAt(0.62 - 0.1, ry - 0.02, -0.3); }
  if (id[0] === 'd') { scene.background = BG[3]; key.position.set(3, 5, 7); key.target.position.set(0, 0, 0); }
  const GW = () => GC.clone().multiplyScalar(0.84).add(new V3(-0.8, 0.14, 0));
  if (id === 'd1') { setWave(tt, 0.2); crack(loc); const g = GW(); cam.position.set(g.x - 0.5 + 0.3 * e, g.y - 0.1, 6.6 - 2.0 * e); cam.lookAt(g.x - 0.5 + 0.4 * e, g.y - 0.2, 0); }
  if (id === 'd1b') { setWave(tt, 0.06); crack(T.d1b - T.d1 + loc); RULER.visible = true; RULER.material.opacity = sm(loc / 0.2); const g = GW(); cam.position.set(g.x, g.y - 0.05, 2.9 - 0.3 * e); cam.lookAt(g.x, g.y - 0.12, 0); tag = { t: '2 mm', at: g.clone().add(new V3(0, -0.17, 0)), dx: 0, dy: 62 }; }
  if (id === 'd2') { setWave(tt, 0.1); BACKP.visible = true; sentBack(loc + 0.05); tag = { t: 'Exit muscle', at: EX3, dx: -190, dy: -120 }; cam.position.set(EX3.x - 0.7 + 0.15 * e, EX3.y + 0.1, 5.4 - 0.5 * e); cam.lookAt(EX3.x - 0.7 + 0.15 * e, EX3.y - 0.28, 0); }
  if (id === 'e') { const nod = Math.exp(-Math.pow((tt - at('thorough') - 0.22) * 4.5, 2)); kitchen(1, 0.1, 1); idle(tt, nod, 0, sm(loc / 0.35) * (1 - sm((loc - 1.0) / 0.4))); K.userData.bite.visible = false; K.userData.lens.scale.setScalar(1); note = loc > 0.4 ? 'Not personal advice' : '';
    cam.position.set(lerp(LENS.x + 0.08, -0.1, e), lerp(1.3, 1.5, e), lerp(3.3, 6.0, e)); cam.lookAt(lerp(LENS.x, -0.2, e), lerp(1.22, 1.45, e), 0); }
  cam.updateMatrixWorld(); renderer.render(scene, cam); text2(lab, tt, note, tag); }
const OLD_RENDER = window.renderAt;
window.renderAt = t => { if (t >= 100) return cut2(t - 100); K.visible = IN.visible = false; if (PERSON.parent !== PPAR) { PPAR.add(PERSON); PERSON.rotation.y = Math.PI; } PERSON.visible = true; G[2].scale.setScalar(1); G[2].position.set(0, 0, 0); if (FLOOR2) FLOOR2.visible = true; SPOT2.forEach(s => s.visible = true); key.color.set('#ffe6c8'); OLD_RENDER(t); };
window.SEQ = SEQ;
await Promise.all([...document.images].map(i => i.decode().catch(() => 0)));
document.fonts.ready.then(() => { renderAt(0); window.ready = true; });
