/* The stage: builds one visit to a world, paints its still layers once, and draws it through a camera.
 * The camera is {x, y, z, r, go}: sideways, up and down, forwards (so near things grow faster), a slight roll, and distance along a tunnel. */
(() => {
const { P, clamp } = K;
K.PAN = [250, 150]; K.BACK = 0.3;                          // how far any camera may pan from the middle, and pull back
let alive = [];                                            // visits whose layers are painted. Only a few are kept, so memory stays flat

/** lay: where the main subject goes, from the middle of the frame: {hx, hy, hr}. Everything else comes from the seed */
K.makeScene = (name, o) => {
  const hw = K.W / 2, hh = K.H / 2, make = K.WORLDS[name]; if (!make) throw new Error("unknown world");
  const q = { wide: K.W > K.H, hw, hh, R: K.rng(o.seed), view: 0, mix: 0, ...o, door: { x: o.lay.hx, y: o.lay.hy, r: o.lay.hr * 0.5 } };
  const sc = K.locked(1, () => make(q)); sc.name = name; sc.o = q;
  /* the colours used outside the place (the caption shade, scene-change rims) are locked too */
  if (sc.tone) sc.tone = K.lock(sc.tone, 0.55); if (sc.base) sc.base = K.lock(sc.base, K.depthDim(8)); if (sc.door?.col) sc.door = { ...sc.door, col: K.lock(sc.door.col, 0.9) };
  const deep = v => (typeof v === "string" ? K.lock(v, 1) : Array.isArray(v) ? v.map(deep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v); if (sc.pal) sc.pal = deep(sc.pal);   // numbers and tracks use the place's colours, so those are locked as well
  return sc;
};
K.prepare = sc => {
  if (K.ctx.dry) return;
  alive = [sc, ...alive.filter(s => s !== sc)]; for (const old of alive.splice(3)) for (const l of old.layers) l.bmp = null;
  for (const l of sc.layers) if (l.paint && !l.bmp) {
    const w = l.tile ? l.tile / 2 : Math.ceil((K.W / 2 + K.PAN[0] / l.Z) * (l.Z + K.BACK) / l.Z) + 8, h = Math.ceil((K.H / 2 + K.PAN[1] / l.Z) * (l.Z + K.BACK) / l.Z) + 8;
    const paint = l.tile ? () => { for (const m of [-1, 1, 0]) { K.ctx.save(); K.ctx.translate(m * l.tile, 0); l.paint(w, h); K.ctx.restore(); } } : () => l.paint(w, h);   // a tile repeats, so its edges must meet
    l.bmp = K.locked(l.dim ?? K.depthDim(l.Z), () => P.still(w, h, paint, { res: l.res, blur: l.blur, grain: l.grain }));
  }
};
/** the camera's transform at one depth. Returns false once the layer has passed behind the lens */
K.lens = (cam, Z) => {
  const c = K.ctx, d = Z - cam.z; if (d < 0.05) return false; const k = Z / d;
  c.translate(K.W / 2, K.H / 2); if (cam.r) c.rotate(cam.r); c.scale(k, k); c.translate(-cam.x / Z, -cam.y / Z); return true;
};
/** extra: more things to draw at their own depths, as [{Z, draw}] */
K.drawScene = (sc, t, cam, extra = []) => {
  const c = K.ctx; K.prepare(sc); const lockWas = [K.LOCK.on, K.LOCK.dim]; K.LOCK.on = true;
  try {
  if (!c.dry) { K.unlocked(() => { c.fillStyle = sc.base; }); c.fillRect(0, 0, K.W, K.H); }
  for (const l of [...sc.layers, ...extra].sort((a, b) => b.Z - a.Z)) {
    if (c.dry && !l.logs) continue;
    c.save();
    K.LOCK.dim = l.dim ?? (l.free ? 0.66 : l.logs ? 1 : K.depthDim(l.Z));
    if (l.free) { c.translate(K.W / 2, K.H / 2); if (cam.r) c.rotate(cam.r); l.draw(t, cam); } else {
      const a = l.bmp && l.tile && l.Z > 50 ? 1 : clamp((l.Z - cam.z - 0.05) / (l.Z < 0.9 ? 0.25 : 0.6)) * (cam.near !== undefined && l.Z < cam.nearZ ? cam.near : 1); c.globalAlpha *= a;       // things fade as they near the lens
      if (a > 0.004 && K.lens(cam, l.Z)) {
        const m = l.move ? l.move(t) : [0, 0]; if (m) c.translate(m[0], m[1]);
        if (!m) { /* it has moved out of the way */ } else if (l.bmp && l.tile) { const d = l.Z - cam.z, half = K.W * 0.56 * d / l.Z, slide = l.slide ? l.slide(t) : 0, mid = cam.x / l.Z - slide, from = Math.floor((mid - half) / l.tile + 0.5), to = Math.ceil((mid + half) / l.tile - 0.5); for (let i = from; i <= to; i++) { c.save(); c.translate(i * l.tile + slide, 0); P.put(l.bmp); c.restore(); } } else if (l.bmp) P.put(l.bmp); else if (l.draw) l.draw(t, cam); }
    }
    c.restore();
  }
  } finally { [K.LOCK.on, K.LOCK.dim] = lockWas; }
};
})();
