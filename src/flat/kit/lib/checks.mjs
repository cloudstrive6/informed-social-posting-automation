// Drawing checks: they read what every frame really draws (text, objects, lines, molecules, with places and opacity).
// Each check has an id, and tests/faults.mjs plants a fault for every id. Messages never print the script's words.
import { CAT, MEDS, allowedText } from "./plan.mjs";
import { clean, squash } from "./text.mjs";

const lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const boxes = (a, b, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const touches = (box, [x, y, r], pad = 0) => Math.hypot(Math.max(box.x - x, 0, x - box.x - box.w), Math.max(box.y - y, 0, y - box.y - box.h)) < r + pad;
const base = id => String(id).split("#")[0];
const BANNED = /planet|moon|ringed|world|needle|syringe|scale|body|belly|weight|person|face|hand|brand/i;
const ALLOWED_BG = new Set(["cell", "red-cells", "fat-group", "stomach", "gut", "neuron", "brain", "heart", "alveoli", "lungs", "kidneys", "liver", "pancreas", "muscle-bands", "carbon-dioxide", "water-molecule", "oxygen"]);
// Written out again here on purpose, so a mistake in the drawing code can't hide: atoms, bonds [elements, order] and the angle
const CHEM = {
  "carbon-dioxide": { atoms: "COO", bonds: ["CO2", "CO2"], mid: "C", angle: [178, 182] },
  "water-molecule": { atoms: "HHO", bonds: ["HO1", "HO1"], mid: "O", angle: [102, 107] },
  oxygen: { atoms: "OO", bonds: ["OO2"] },
};
export const CHECKS = {
  "text-fits": "all words fit their space at a readable size", "text-cut": "text stays inside the safe area, clear of the app buttons, and inside its panel", "text-overlap": "no text, label, limit, caption or logo overlaps another",
  "text-size": "text is at least 36 px in 9:16 and 34 px in 16:9", "text-contrast": "boxed text has a contrast of at least 4.5", "read-time": "every text is fully bright long enough to read",
  "limits": "a scene's limits are fully bright whenever its picture or words show", "advice": "the advice line is fully bright for at least 3.5 s, with a calm, moving picture",
  "under-label": "no picture, window or backdrop object is ever behind text that isn't printed on it", "caption-clear": "captions stay clear of every object, label and limit",
  "even-fade": "joined parts (a label with its box or line) fade together", "pop": "nothing appears, disappears or jumps in one frame", "blink": "nothing shows for only a moment",
  "empty": "the carrier is always solid and on screen, it always holds a picture, words or the bead (except beside a medicine), and nothing is missing for over 0.8 s", "change": "something useful changes at least every 3 s, and new content arrives at least every 6.5 s",
  "molecule": "molecules are correct, one size and have no glow", "countable": "the edge always cuts into every set of cells and every backdrop object", "joined": "lines end on their own object, which is already clear",
  "text-source": "every word drawn comes from that shot, its limits or the fixed labels", "banned": "only listed pictures are drawn, and none is banned", "frame0": "frame 0 has one large subject and its full title, and moves within 0.5 s",
  "loop": "a Short's last frame matches its first", "captions": "captions hold every word in order, light each one on time and don't blink", "medicine-still": "medicine never moves, and only shows in its listed form",
  "equal-pair": "compared things have the same size, height and opacity", "cause-first": "a warning's effect or action, and an urgent action, only show with their whole cause or sign", "correction": "a correction is larger and brighter than its claim", "chart": "bars start together and match their numbers", "no-rhythm": "lungs never swell or shrink, and nothing does in a breathing scene", "in-frame": "the subject is never cut off by the frame",
};

export class DrawChecks {
  constructor(plan, info) {
    this.plan = plan; this.info = info; this.found = new Map(); this.wide = plan.W > plan.H; this.allowed = allowedText(plan).map(a => [...new Set(a)]);
    this.prev = new Map(); this.vel = new Map(); this.runs = new Map(); this.read = new Map(); this.spans = new Map(); this.changes = [[0, "content"]]; this.states = new Map(); this.zs = []; this.hollow = 0; this.cap = []; this.capFrames = []; this.poses = []; this.lungs = null; this.capWords = plan.captions.flatMap((c, i) => c.words.map((w, n) => ({ ...w, card: i, n, first: null }))); this.memo = new Map(); this.adviceRun = 0; this.adviceBest = 0;
    for (const s of info.shots) if (!s.fits) this.bad("text-fits", `shot ${s.id}: its words don't fit`, Math.round(Math.max(0, s.t0) * 60));
  }
  bad(id, msg, f) { const k = id + "|" + msg, q = this.found.get(k); if (q) { q.frames++; q.last = f; } else this.found.set(k, { id, msg, first: f, last: f, frames: 1 }); }
  source(r, f) {                                           // is this row of text allowed in this shot?
    const s = squash(r.s), key = `${r.role === "limit" ? "limit" : r.sh}|${s}`; if (this.memo.has(key)) return this.memo.get(key);
    const pool = r.role === "limit" ? this.plan.scenes.flatMap(x => x.limits.map(squash)) : r.sh === "loop" ? this.allowed[0] : this.allowed[r.sh] || [], ok = pool.some(a => a.includes(s)); this.memo.set(key, ok); return ok;
  }
  frame(i, rec) {
    const { plan, wide } = this, W = plan.W, H = plan.H, by = k => rec.filter(r => r.k === k), bad = (id, msg) => this.bad(id, msg, i);
    const text = by("text"), caps = by("cap"), objs = by("obj"), docks = by("dock"), tags = by("tag"), bgs = by("bg"), logo = by("logo")[0], car = by("carrier")[0], mols = by("mol"), name = r => `shot ${r.sh === undefined ? "-" : r.sh === "loop" ? "loop" : plan.shots[r.sh].id} ${base(r.id)}`;

    /* text: place, size, contrast, source and overlaps */
    const safe = wide ? { l: 60, r: 1860, t: 34, b: 1012 } : { l: 40, r: 1040, t: 196, b: 1546 };
    for (const r of text) {
      if (r.x < safe.l || r.x + r.w > safe.r || r.y < safe.t || r.y + r.h > safe.b || (!wide && r.y + r.h > 900 && r.x + r.w > 958)) bad("text-cut", `${name(r)}: outside the safe area`);
      if (r.on === "carrier" && r.a > 0.3 && car && (r.x < car.x + 10 || r.x + r.w > car.x + car.w - 10 || r.y < car.y + 4 || r.y + r.h > car.y + car.h - 4)) bad("text-cut", `${name(r)}: crosses the edge of its panel`);
      if (r.a > 0.5 && r.size < (wide ? 34 : 36) - 0.5) bad("text-size", `${name(r)}: ${r.size.toFixed(0)} px`);
      if (r.bg && contrast(r.color, r.bg) < 4.5) bad("text-contrast", `${name(r)}: contrast ${contrast(r.color, r.bg).toFixed(1)}`);
      if (!this.source(r, i)) bad("text-source", `${name(r)}: words that aren't from this shot`);
    }
    const solid = text.filter(r => r.a > 0.02);
    for (let a = 0; a < solid.length; a++) {
      for (let b = a + 1; b < solid.length; b++) if (boxes(solid[a], solid[b], -2) && !(solid[a].sh === solid[b].sh && base(solid[a].id) === base(solid[b].id))) bad("text-overlap", `${name(solid[a])} and ${name(solid[b])}`);
      for (const q of tags) if (q.a > 0.02 && !(q.sh === solid[a].sh && q.id === base(solid[a].id)) && boxes(solid[a], q, -2)) bad("text-overlap", `${name(solid[a])} and a label`);
      if (logo && boxes(solid[a], logo, 6)) bad("text-overlap", `${name(solid[a])} and the logo`);
    }
    for (const r of [...solid, ...tags.filter(q => q.a > 0.02)]) {     // nothing behind words, except the panel they are printed on
      if (car && !r.on && r.role !== "limit" && boxes(r, shrink(car, 2)) && hitsCarrier(r, car)) bad("under-label", `${name(r)}: the window is behind it`);
      if (car && r.role === "limit" && hitsCarrier(r, car)) bad("under-label", "the limits: the window is behind them");
      for (const o of objs) if (o.a > 0.02 && o.hull.some(c => touches(r, c, -1))) bad("under-label", `${name(r)}: ${o.kind} is behind it`);
      for (const d of docks) if (d.a > 0.02 && touches(r, d.c, -2)) bad("under-label", `${name(r)}: ${d.id} is behind it`);
      for (const b of by("bead")) if (r.a > 0.35 && b.w > 10 && boxes(r, b, -1)) bad("under-label", `${name(r)}: the bead touches it`);
      for (const b of by("block")) if (b.a > 0.02 && boxes(r, b, -1)) bad("under-label", `${name(r)}: ${b.id} is behind it`);
      for (const b of bgs) if (b.a > 0.12 && !r.on && b.hull.some(c => touches(r, c, -4))) bad("under-label", `${name(r)}: backdrop ${b.kind} is behind it`);
    }

    if (logo) { if (hitsCarrier(logo, car || { x: 0, y: -999, w: 1, h: 1, r: 0 })) bad("under-label", "the window is behind the logo"); for (const b of bgs) if (b.a > 0.12 && b.hull.some(c => touches(logo, c, 4))) bad("under-label", `backdrop ${b.kind} is behind the logo`); }

    /* captions */
    for (const r of caps) {
      if (r.x < safe.l || r.x + r.w > safe.r || r.y + r.h > safe.b || (!wide && r.x + r.w > 958)) bad("text-cut", "a caption is outside the safe area");
      if (r.size < (wide ? 44 : 44)) bad("text-size", "a caption is too small");
      for (const q of solid) if (boxes(r, q, 2)) bad("caption-clear", `${name(q)} is too close`);
      for (const q of tags) if (boxes(r, q, 2)) bad("caption-clear", "a label is too close");
      if (car && hitsCarrier(r, car)) bad("caption-clear", "the window is behind a caption");
      for (const b of bgs) if (b.a > 0.12 && b.hull.some(c => touches(r, c, -4))) bad("caption-clear", `backdrop ${b.kind} is behind a caption`);
      for (const o of objs) if (o.hull.some(c => touches(r, c, 0))) bad("caption-clear", `${o.kind} is behind a caption`);
      if (r.on) { const w = this.capWords.find(q => q.card === r.card && q.n === r.n); if (!w) bad("captions", "a lit word isn't in the script"); else { if (clean(w.w) !== clean(r.raw) || r.s !== w.w.toUpperCase()) bad("captions", "a caption word doesn't match the script"); if (w.first === null) w.first = i; } }
    }
    this.capFrames.push(caps.length ? caps[0].card : -1);

    /* limits: fully bright while anything from that scene shows */
    const full = text.filter(r => r.role === "limit" && r.a >= 0.97).map(r => squash(r.s)).join("");
    for (const r of rec) if (r.sh !== undefined && (r.a === undefined ? false : r.a > 0.02)) { const s = plan.shots[r.sh === "loop" ? 0 : r.sh]; if (s && s.limits.length && !s.limits.every(l => full.includes(squash(l)))) { bad("limits", `shot ${s.id}: its limits aren't fully bright`); break; } }

    /* fades, pops, jumps and blinks */
    const groups = new Map(), now = new Map();
    for (const r of rec) {
      if (r.group) { const k = `${r.sh}|${r.group}`, g = groups.get(k); if (!g) groups.set(k, [r.a, r.a]); else { g[0] = Math.min(g[0], r.a); g[1] = Math.max(g[1], r.a); if (g[1] - g[0] > 0.04) bad("even-fade", `${name(r)}: its parts fade unevenly`); } }
      if (!["text", "obj", "tag", "dock", "carrier", "bg", "pointer", "join", "bar"].includes(r.k)) continue;
      const k = r.id === "hero" ? `hero|${r.kind}` : `${r.k}|${r.sh ?? ""}|${r.id}`, x = r.pose ? r.pose[0] : r.c ? r.c[0] : r.x !== undefined ? r.x + (r.w || 0) / 2 : null, y = r.pose ? r.pose[1] : r.c ? r.c[1] : r.y !== undefined ? r.y + (r.h || 0) / 2 : null;
      if (!now.has(k) || now.get(k).a < r.a) now.set(k, { a: r.a, x, y, r });
    }
    if (i > 0) {
      for (const [k, q] of now) {
        const p = this.prev.get(k), pa = p ? p.a : 0; if (Math.abs(q.a - pa) > 0.26) bad("pop", `${k.startsWith("hero") ? k : name(q.r)}: opacity changes by ${Math.round(100 * Math.abs(q.a - pa))}% in one frame`);
        if (p && q.x !== null && p.x !== null && Math.min(q.a, pa) > 0.1) { const v = [q.x - p.x, q.y - p.y], u = this.vel.get(k); if (Math.hypot(...v) > 110 || (u && Math.hypot(v[0] - u[0], v[1] - u[1]) > 28)) bad("pop", `${k.startsWith("hero") ? k : name(q.r)}: jumps`); this.vel.set(k, v); } else this.vel.delete(k);
      }
      for (const [k, p] of this.prev) if (!now.has(k) && p.a > 0.26) bad("pop", `${k.startsWith("hero") ? k : name(p.r)}: disappears in one frame`);
    }
    for (const [k, q] of now) { if (q.a < 0.1) continue; const run = this.runs.get(k); if (run && run.last === i - 1) { run.last = i; run.max = Math.max(run.max, q.a); } else { if (run) this.endRun(k, run, i); this.runs.set(k, { start: i, last: i, max: q.a }); } }
    for (const [k, run] of this.runs) if (run.last < i) { this.endRun(k, run, i); this.runs.delete(k); }
    this.prev = now;

    /* the carrier, empty pictures and useful changes */
    const on = car ? Math.max(0, Math.min(W, car.x + car.w) - Math.max(0, car.x)) * Math.max(0, Math.min(H, car.y + car.h) - Math.max(0, car.y)) / (W * H) : 0;
    if (!car || car.a < 0.99 || on < 0.045) bad("empty", "the carrier is missing, faded or too small");
    const filled = rec.some(r => r.sh !== undefined && ["text", "obj", "dock", "bar", "tag"].includes(r.k) && r.a > 0.3); this.hollow = filled ? 0 : this.hollow + 1; if (this.hollow === 49) bad("empty", "no picture or words for over 0.8 s");
    const inside = rec.some(r => (r.k === "bead" && r.w > 14) || (r.sh !== undefined && ["text", "obj", "dock", "bar", "tag", "block"].includes(r.k) && r.a > 0.12)); this.bare = inside || this.nearMedicine(i) ? 0 : (this.bare || 0) + 1; if (this.bare === 4) bad("empty", "the carrier has no picture, words or bead");
    for (const r of rec) {
      if (r.k === "state") { const k = `${r.sh}|${r.id}`; if (this.states.has(k) && this.states.get(k) !== r.v) this.changes.push([i, "content"]); this.states.set(k, r.v); }
      if (["text", "obj", "tag", "dock", "bar"].includes(r.k) && r.role !== "limit" && r.a >= 0.5) { const k = r.id === "hero" ? `h|${r.sh}|${r.kind}` : `${r.sh}|${base(r.id)}`; if (!this.spans.has(k)) { this.spans.set(k, i); if (i) this.changes.push([i, "content"]); } }
    }
    this.xs = this.xs || []; this.xs.push(car ? car.x + car.w / 2 : 0); this.zs.push(car ? car.z : 0); const z0 = this.zs[i - 66]; const slid = objs.some(o => o.id === "hero" && typeof o.sh === "number" && (o.kind === "lungs" || plan.shots[o.sh].care === "breathing")) && Math.abs(this.xs[i] - this.xs[i - 66]) > 34;   // lungs and breathing shots slide instead of zooming
    if (z0 !== undefined && (Math.abs(this.zs[i] - z0) > 0.08 || slid) && i - (this.lastZ ?? -99) > 66) { this.changes.push([i - 33, "move"]); this.lastZ = i; }

    /* reading time: how long each text is fully bright without a break */
    const groupsT = new Map(); for (const r of text) if (r.sh !== "loop") { const k = `${r.sh ?? "L"}|${base(r.id)}`, g = groupsT.get(k) || { min: 1, words: [], role: r.role, r }; g.min = Math.min(g.min, r.a); g.words.push(r.s); groupsT.set(k, g); }
    for (const [k, g] of groupsT) { const q = this.read.get(k) || { run: 0, best: 0, words: 0, last: -1, rows: 0 }; q.rows = Math.max(q.rows, g.words.length); const okNow = g.min >= 0.97 && g.words.length === q.rows; q.run = okNow ? (q.last === i - 1 ? q.run + 1 : 1) : 0; if (okNow) q.last = i; q.best = Math.max(q.best, q.run); q.words = Math.max(q.words, g.words.join(" ").split(/\s+/).length); q.role = g.role; q.name = name(g.r); this.read.set(k, q); }
    for (const [sh, s] of plan.shots.entries()) {
      const key = { warning: "cause", "urgent-help": "sign" }[s.part]; if (!key) continue;
      const rows = text.filter(r => r.sh === sh && r.role !== "limit"), own = r => base(r.id) === s.props[key].key, cause = rows.filter(own), rest = rows.filter(r => !own(r) && r.a > 0.02); if (!rest.length) continue;
      if (squash(cause.map(r => r.s).join("")) !== squash(s.props[key].text) || Math.min(...cause.map(r => r.a)) < Math.max(...rest.map(r => r.a)) - 0.02) bad("cause-first", `shot ${s.id}: it shows without its whole ${key}`);
    }
    const adv = plan.shots.findIndex(s => s.part === "advice");
    if (adv >= 0) {
      const rows = text.filter(r => r.sh === adv && /^props\.text/.test(r.id)), want = squash(plan.shots[adv].props.text.text), got = squash(rows.filter(r => r.a >= 0.97).map(r => r.s).join("")), hero = objs.find(o => o.sh === adv && o.a >= 0.9);
      this.poses.push(hero ? hero.pose : null); const old = this.poses[this.poses.length - 13], moves = !old || !hero || Math.abs(hero.pose[0] - old[0]) + Math.abs(hero.pose[1] - old[1]) + 200 * Math.abs(hero.pose[3] - old[3]) > 0.12; this.still = moves ? 0 : (this.still || 0) + 1;
      this.adviceRun = got === want && hero && this.still < 30 ? this.adviceRun + 1 : 0; this.adviceBest = Math.max(this.adviceBest, this.adviceRun);
    }

    /* molecules, sets, joined lines */
    const fg = mols.filter(m => m.set !== "backdrop"), bk = mols.filter(m => m.set === "backdrop" && m.a > 0.02);
    for (const m of mols) {
      const c = CHEM[m.type], el = m.atoms.map(a => a.el), ok = c && [...el].sort().join("") === c.atoms && m.bonds.map(([a, b, n]) => [el[a], el[b]].sort().join("") + n).sort().join() === [...c.bonds].sort().join();
      let shape = true; if (ok && c.angle) { const mid = m.atoms.find(a => a.el === c.mid), [p, q] = m.atoms.filter(a => a !== mid), d = Math.abs(Math.atan2(p.y - mid.y, p.x - mid.x) - Math.atan2(q.y - mid.y, q.x - mid.x)) * 180 / Math.PI, an = Math.min(d, 360 - d); shape = an >= c.angle[0] && an <= c.angle[1]; }
      if (!ok || !shape) bad("molecule", `${String(m.type).slice(0, 20)}: wrong structure`); if (m.glow) bad("molecule", "a molecule glows");
    }
    for (const set of [fg, bk]) if (set.length > 1 && Math.max(...set.map(m => m.r)) > 1.03 * Math.min(...set.map(m => m.r)) && set === bk) bad("molecule", "molecules have different sizes");
    if (fg.length && bk.length) bad("molecule", "molecules are in the picture and the backdrop");
    for (const r of by("set")) if (r.a > 0.02 && r.cut < 2) bad("countable", `${r.id}: the whole set can be counted`);
    for (const b of bgs) if (b.a > 0.1 && !b.cut) bad("countable", `backdrop ${b.kind} isn't cut by the edge`);
    if (bgs.filter(b => b.still && b.a > 0.35).length > 1) bad("countable", "more than one medicine in the backdrop");
    const dock = (id, sh) => docks.find(d => d.id === id && d.sh === sh), onEdge = ([x, y], c, pad) => Math.abs(Math.hypot(x - c[0], y - c[1]) - c[2]) <= pad;
    for (const r of by("pointer")) { if (r.a < 0.06) continue; const d = dock(r.target, r.sh); if (!d || d.a < 0.9 * Math.max(0.01, shotAlpha(rec, r.sh)) || !onEdge(r.to, d.c, 34)) bad("joined", `${name(r)}: the line doesn't end on a clear object`); }
    for (const r of by("join")) { const a = dock(r.A, r.sh), b = dock(r.B, r.sh); if (!a || !b || !onEdge(r.from, a.c, 16) || !onEdge(r.to, b.c, 16)) bad("joined", `${name(r)}: a route doesn't reach both stops`); }

    /* pictures: allowed kinds, medicine, pairs, corrections, charts, lungs, frame */
    for (const o of objs) {
      const shot = plan.shots[o.sh === "loop" ? 0 : o.sh];
      if (BANNED.test(o.kind) || (!CAT.subjects[o.kind] && !(o.medicine && shot?.form === o.kind))) bad("banned", `${String(o.kind).slice(0, 20)} isn't an allowed picture`);
      if (o.medicine) { if (!shot || shot.form !== o.kind || !MEDS.some(m => m.forms[o.kind])) bad("medicine-still", "a medicine form that isn't in the list"); const p = this.prevMed; if (p && p.i === i - 1 && p.sh === o.sh && Math.abs(p.pose[0] - o.pose[0]) + Math.abs(p.pose[1] - o.pose[1]) + 100 * Math.abs(p.pose[2] - o.pose[2]) + 100 * Math.abs(p.pose[3] - o.pose[3]) > 0.05) bad("medicine-still", "a medicine moves"); this.prevMed = { i, pose: o.pose, sh: o.sh }; }
      if (o.a >= 0.97 && !o.micro && o.hull.some(([x, y, r]) => x - r < -6 || x + r > W + 6 || y - r < -6 || y + r > H + 6)) bad("in-frame", `${o.kind} is cut off`);
    }
    for (const b of bgs) { if (BANNED.test(b.kind) || !(ALLOWED_BG.has(b.kind) || (b.still && b.kind === plan.backdropForm))) bad("banned", `backdrop ${String(b.kind).slice(0, 20)} isn't allowed`); if (b.a > 0.7) bad("banned", "a backdrop object is too strong"); if (b.still) { const p = this.bgMed?.get(b.id); if (p && Math.hypot(p[0] - b.x, p[1] - b.y) > 0.05) bad("medicine-still", "the backdrop medicine moves"); (this.bgMed ||= new Map()).set(b.id, [b.x, b.y]); } }
    const pair = by("pair"); if (pair.length) { if (pair.length !== 2 || ["a", "y", "size", "r"].some(k => Math.abs(pair[0][k] - pair[1][k]) > (k === "a" ? 0.01 : 0.6))) bad("equal-pair", "the two sides aren't equal"); }
    const cl = text.filter(r => r.role === "claim"), co = text.filter(r => r.role === "correction" && r.a > 0.97); if (cl.length && co.length && (co[0].size <= cl[0].size || Math.max(...cl.map(r => r.a)) > 0.75)) bad("correction", "the correction isn't clearer than its claim");
    const bars = by("bar").filter(b => b.done); for (const b of bars) { const a = bars[0]; if (Math.abs(b.from - a.from) > 0.6 || Math.abs(b.len / b.value - a.len / a.value) > 0.01 * a.len / a.value || Math.abs(b.lowLen / b.low - a.len / a.value) > 0.01 * a.len / a.value || !plan.shots[b.sh]?.props.bars?.some(q => q.value.hi === b.value && q.value.lo === b.low)) bad("chart", "a bar doesn't match its number or its start"); }
    const lung = objs.find(o => o.id === "hero" && o.a > 0.02 && typeof o.sh === "number" && (o.kind === "lungs" || plan.shots[o.sh].care === "breathing")), settled = lung && typeof lung.sh === "number" && i / 60 > this.info.shots[lung.sh].full && i / 60 < this.info.shots[lung.sh].hide;
    if (settled && car) { const q = lung.pose[2], z = car.w; if (this.lungs && this.lungs.sh === lung.sh && (Math.abs(q / this.lungs.q - 1) > 0.004 || Math.abs(z / this.lungs.z - 1) > 0.004)) bad("no-rhythm", "something changes size like a breath"); else if (!this.lungs || this.lungs.sh !== lung.sh) this.lungs = { sh: lung.sh, q, z }; }

    /* frame 0 and the loop */
    if (i === 0) {
      const hero = objs.find(o => o.id === "hero" && o.a >= 0.97), span = hero ? Math.max(...hero.hull.map(c => c[1] + c[2])) - Math.min(...hero.hull.map(c => c[1] - c[2])) : 0;
      if (!hero || span < 0.22 * Math.min(W, H) || on < 0.09) bad("frame0", "no large subject"); if (!text.some(r => r.role === "title" && r.a >= 0.97)) bad("frame0", "its title isn't complete");
      this.zero = { rec, pose: hero?.pose, car };
    }
    if (i === 30 && this.zero?.pose) { const hero = objs.find(o => o.id === "hero"); if (!hero || Math.abs(hero.pose[2] / this.zero.pose[2] - 1) < 0.02 && Math.hypot(hero.pose[0] - this.zero.pose[0], hero.pose[1] - this.zero.pose[1]) < 10) bad("frame0", "nothing clearly moves in the first 0.5 s"); }
    if (plan.loop && i === plan.N - 1) {
      const key = r => (r.k === "bg" ? `bg|${r.kind}|${Math.round(r.x / 60)}` : `${r.k}|${r.id}`), keep = l => l.filter(r => ["text", "obj", "carrier", "tag"].includes(r.k) && r.a > 0.1), A = keep(this.zero.rec), B = keep(rec);
      for (const r of A) { const q = B.find(x => key(x) === key(r)), p = v => (v.pose ? v.pose : [v.x + v.w / 2, v.y + v.h / 2, v.w]); if (!q || Math.abs(q.a - r.a) > 0.06 || Math.hypot(p(q)[0] - p(r)[0], p(q)[1] - p(r)[1]) > 7) bad("loop", `${base(r.id)} doesn't match the first frame`); }
      if (B.length !== A.length) bad("loop", "something extra is on the last frame");
    }
  }
  /** changes beside a medicine have no bead, because it could look like a pill */
  nearMedicine(i) { return this.info.joins.some((j, n) => i / 60 > j.out0 - 0.1 && i / 60 < j.in1 + 0.1 && [n, (n + 1) % this.plan.shots.length].some(q => this.plan.shots[q].form)); }
  endRun(k, run, i) { if (run.start > 0 && run.max > 0.3 && run.last - run.start + 1 < 10 && i < this.plan.N) this.bad("blink", `${k.split("|").slice(0, 2).join(" ")}: shows for only ${run.last - run.start + 1} frames`, run.start); }
  finish() {
    const { plan } = this, N = plan.N;
    for (const q of this.read.values()) { const need = q.role === "limit" ? Math.max(2, 0.24 * q.words) : Math.min(5, Math.max(1, 0.15 + 0.23 * q.words)); if (q.best / 60 < Math.min(need, 5) - 0.02) this.bad("read-time", `${q.name}: fully bright for ${(q.best / 60).toFixed(2)} s, needs ${Math.min(need, 5).toFixed(2)} s`, Math.max(0, q.last)); }
    if (plan.shots.some(s => s.part === "advice") && this.adviceBest < 210) this.bad("advice", `fully bright for only ${(this.adviceBest / 60).toFixed(2)} s`, 0);
    const c = [...this.changes, ...this.info.joins.filter(j => !j.loop).map(j => [Math.round(j.B * 60), "content"]), [N, "content"]].sort((a, b) => a[0] - b[0]); let any = 0, content = 0;
    for (const [f, kind] of c) { if (f - any > 186) this.bad("change", `nothing useful changes from ${(any / 60).toFixed(1)} to ${(f / 60).toFixed(1)} s`, any); any = f; if (kind === "content") { if (f - content > 396) this.bad("change", `no new content from ${(content / 60).toFixed(1)} to ${(f / 60).toFixed(1)} s`, content); content = f; } }
    let lastWord = -1;
    this.capWords.forEach((w, k) => { if (w.first === null) return this.bad("captions", "a spoken word is never lit", Math.round(w.start * 60)); if (w.first < lastWord) this.bad("captions", "words light out of order", w.first); lastWord = w.first; const lead = w.start - w.first / 60; if (w.first > 0 && (lead < 0.04 || lead > 0.12)) this.bad("captions", `a word lights ${lead.toFixed(2)} s early (0.04 to 0.12 allowed)`, w.first); });
    for (const w of this.capWords) for (const f of [Math.ceil(w.start * 60), Math.min(N - 4, Math.floor(w.end * 60) - 1)]) if (f >= 0 && f < N - 3 && this.capFrames[f] !== w.card && !(this.capFrames[f] === w.card + 1)) this.bad("captions", "a caption is missing while its word is spoken", f);
    for (let i = Math.max(1, this.capFrames.findIndex(c => c >= 0)), gap = 0; i < N; i++) { if (this.capFrames[i] === -1) gap++; else { if (gap > 0 && gap < 18 && i - gap > 0) this.bad("captions", `captions blink off for ${gap} frames`, i - gap); gap = 0; } }
    return [...this.found.values()];
  }
}
const shrink = (b, p) => ({ x: b.x + p, y: b.y + p, w: b.w - 2 * p, h: b.h - 2 * p });
const shotAlpha = (rec, sh) => Math.max(0, ...rec.filter(r => r.k === "shot" && r.i === sh).map(r => r.a));
/** does a text box touch the carrier's rounded shape (with its 26 px ring)? */
function hitsCarrier(b, car) {
  const r = car.r;
  const dx = Math.max(b.x - (car.x + car.w - r), car.x + r - (b.x + b.w), 0), dy = Math.max(b.y - (car.y + car.h - r), car.y + r - (b.y + b.h), 0);
  return Math.hypot(dx, dy) < r + 26;
}
