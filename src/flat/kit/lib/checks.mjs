// Drawing checks: they read what every frame really draws (places, objects, words and lines, with positions and opacity).
// Each check has an id, and tests/faults.mjs plants a fault for every id. Messages never print the script's words.
import { CAT, MEDS, OWN_PARTS, allowedText, sameWay } from "./plan.mjs";
import { OnScreen } from "./onscreen.mjs";
import { clean, squash } from "./text.mjs";

const lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const boxes = (a, b, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const touches = (box, [x, y, r], pad = 0) => Math.hypot(Math.max(box.x - x, 0, x - box.x - box.w), Math.max(box.y - y, 0, y - box.y - box.h)) < r + pad;
const base = id => String(id).split("#")[0], own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const bounds = list => { const x = Math.min(...list.map(b => b.x)), y = Math.min(...list.map(b => b.y)); return { x, y, w: Math.max(...list.map(b => b.x + b.w)) - x, h: Math.max(...list.map(b => b.y + b.h)) - y }; };
const hullBox = o => bounds(o.hull.map(([x, y, r]) => ({ x: x - r, y: y - r, w: 2 * r, h: 2 * r })));
const BANNED = /(^|-)(needle|syringe|scale|belly|weight|person|face|hand|brand)(-|$)/i;   /* names of places and subjects only: the person part draws its own "figure", allowed only in a person shot (below), so a subject or place named after a person, face or hand stays refused */
const PASSERS = new Set(["red-cells", "cells", "fold", "bend", "nerve", "trunk", "water", "opening", "stripes", "zoom-through", "whip"]);
/** full-frame covers: one place at a time, and a cover that fills the whole frame between them (2026-12-21) */
export const COVERS = ["stripes", "zoom-through", "whip"];
const DIM = 0.02;                                          // anything fainter than this can't be seen
// Written out again here on purpose, so a mistake in the drawing code can't hide: atoms, bonds [elements, order] and the angle
const CHEM = {
  "carbon-dioxide": { atoms: "COO", bonds: ["CO2", "CO2"], mid: "C", angle: [178, 182] },
  "water-molecule": { atoms: "HHO", bonds: ["HO1", "HO1"], mid: "O", angle: [102, 107] },
  oxygen: { atoms: "OO", bonds: ["OO2"] },
  bicarbonate: { atoms: "CHOOO", bonds: ["CO2", "CO1", "CO1", "HO1"] },
};
/** Reading time (read-time) and the advice line's time (advice), in seconds. The producer gives the same numbers to the shot
 * planner up front (src/flat/make.ts READ_TIME, ADVICE_BRIGHT; flat-make-selftest compares them), so a plan meets them first time. */
export const READ_TIME = { base: 0.15, perWord: 0.23, least: 1, most: 5, limitLeast: 2, limitPerWord: 0.24 };
export const ADVICE_BRIGHT = 3.5;
export const readNeed = (words, limit = false) => (limit ? Math.max(READ_TIME.limitLeast, READ_TIME.limitPerWord * words) : Math.min(READ_TIME.most, Math.max(READ_TIME.least, READ_TIME.base + READ_TIME.perWord * words)));
export const CHECKS = {
  "text-fits": "all words fit their space at a readable size", "text-cut": "text stays inside the safe area, clear of the app buttons, and inside its page", "text-overlap": "no text, label, limit, caption or logo overlaps another", "text-shots": "words from two shots never share the screen, not even faintly", "headline": "one headline style in 9:16: off-white, centred on the frame", "wipe-label": "words inside a place never meet a scene change's edge", "one-note": "one note box at a time, and nothing touches it", "scale-note": "molecules, drawn far larger than life, always show a 'not to scale' or 'simplified' note", "note-early": "a note comes only with the scene it qualifies, never while an earlier scene is still being said",
  "text-size": "text is at least 36 px in 9:16 and 34 px in 16:9", "text-contrast": "text printed on an object has a contrast of at least 4.5", "read-time": "every text is fully bright long enough to read",
  "limits": "a scene's limits are fully bright whenever its place or words show", "advice": "the advice line is fully bright for at least 3.5 s, with a calm, moving picture",
  "under-label": "no object is ever behind text that isn't printed on it", "caption-clear": "captions stay clear of every object, label and limit",
  "even-fade": "joined parts (a label and its thread) fade together", "pop": "nothing appears, disappears or jumps in one frame", "blink": "nothing shows for only a moment",
  "full-screen": "places and scene changes always fill the whole frame, and every place is one from the catalogue", "subject-size": "every shot has one large main subject", "change": "something useful changes at least every 3 s, and new content arrives at least every 6.5 s",
  "on-word": "each important action starts close to its own spoken word", "repeat": "compositions don't repeat too soon or too often", "panels": "words sit in the place itself: no windows or panels, and few pages", "trend": "a path's shape matches its words, and is marked 'Not to scale'",
  "molecule": "molecules are correct and have no glow", "countable": "the edge always cuts into every crowd of cells", "joined": "a label's thread ends on its own object, which is already clear",
  "text-source": "every word drawn comes from that shot, its limits or the fixed labels", "onscreen": "the list of on-screen words is complete", "all-frames": "the checks looked at every frame",
  "banned": "only listed pictures are drawn, and none is banned", "frame0": "frame 0 has one large subject and its full title, and moves within 0.5 s", "hook-frame": "frame 0 is the TikTok cover: a Short's hook title shows there whole, fully bright and inside the 3:4 crop, and no caption shows yet",
  "loop": "a Short's last frame matches its first", "captions": "captions hold every word in order, light each one on time and don't blink", "medicine-still": "medicine, and everything in its place, never moves. It only shows in its listed form",
  "cause-first": "a warning's cause, or an urgent sign, is whole and fully bright before its scene's first caption and until its last one. No other words, and no lit phone, ever show without it",
  "equal-pair": "compared things have the same size, height and opacity", "vessel-entry": "a vessel enters a lung only at its hilum, on the inner side, hidden behind it", "organ-cells": "no cells of any kind are drawn in a picture with an organ", "co2-place": "among the air sacs, carbon dioxide is only inside a sac or its airway", "molecule-overlap": "molecules never touch one another", "correction": "a correction is larger and brighter than its claim", "chart": "bars start together and match their numbers", "no-rhythm": "in breathing scenes and around lungs, nothing swells, shrinks or zooms", "wrong-place": "an organ never sits among cells of another tissue (such as fat cells), or inside a world of its own smaller parts (the lungs in air sacs), which would put it in the wrong place or at the wrong scale", "in-frame": "the subject is never cut off by the frame",
  "join-frame": "a full-frame cover (stripes, zoom-through, whip) shows one place at a time, draws its own cover in every frame of the change and fills the whole frame with it at least once; and no scene change ever draws a place see-through over another (a double image)",
  "transitions": "one transition grammar: the outgoing shot's own subject carries the next place in, as a ring or iris, or a full-frame cover hides the swap, never a panel or seam inside the frame, never the same way twice in a row and no kind above about 40%; changes beside breathing, warnings, advice or medicine stay gentle, and a crowd of cells covering the whole frame covers a change of limits", "camera": "no slow push-ins or slow zooms: every camera move is quick and clear", "reward": "the last shot holds one large, clear subject for the whole last line, larger than any other picture after the hook", "look": "one look card: each world keeps its colours for the whole video, and every caption has the one caption style",
};
/** which parts must act on their own words, and how close: [prop, earliest, latest], in seconds after the word starts */
const ACTS_ON = { number: ["value", -0.2, 0.5], signal: ["bind", -0.1, 0.8], wave: ["word", -0.1, 1] };

/** an organ among fat cells, or inside a world of its own smaller parts: why that's wrong, or null. objs: drawn objects; worlds: places (and a change's crowd) with their topic and share */
export function wrongPlace(objs, worlds, organs = []) {
  const o = objs.find(q => organs.includes(q.kind) && q.a > DIM); if (!o) return null;
  if (worlds.some(w => w.topic === "fat-cells" && w.share > 0.04)) return `the ${o.kind} among fat cells, as if fat sat there`;
  const w = worlds.find(q => OWN_PARTS[o.kind]?.includes(q.name) && q.share > 0.04); return w ? `the ${o.kind} inside its own ${w.name}: its smaller parts are drawn larger than it` : null;
}
export class DrawChecks {
  constructor(plan, info) {
    this.plan = plan; this.info = info; this.found = new Map(); this.wide = plan.W > plan.H; this.allowed = allowedText(plan).map(a => [...new Set(a)]); this.screen = new OnScreen(plan); this.seen = 0;
    this.prev = new Map(); this.vel = new Map(); this.runs = new Map(); this.read = new Map(); this.spans = new Map(); this.changes = [[0, "content"]]; this.states = new Map(); this.flips = new Map(); this.told = new Set(); this.cams = []; this.capFrames = []; this.poses = []; this.sheetFrames = 0; this.big = new Map(); this.steady = null;
    this.mixes = new Map(); this.own = new Map(); this.slow = 0; this.capWords = plan.captions.flatMap((c, i) => c.words.map((w, n) => ({ ...w, card: i, n, first: null }))); this.memo = new Map(); this.adviceRun = 0; this.adviceBest = 0;
    for (const s of info.shots) if (!s.fits) this.bad("text-fits", `shot ${s.id}: its words or limits don't fit`, Math.round(Math.max(0, s.t0) * 60));
    this.repeats();
  }
  bad(id, msg, f) { const k = id + "|" + msg, q = this.found.get(k); if (q) { q.frames++; q.last = f; } else this.found.set(k, { id, msg, first: f, last: f, frames: 1 }); }
  source(r) {                                              // is this row of text allowed in this shot?
    const s = squash(r.s), key = `${r.role === "limit" ? "limit" : r.sh}|${s}`; if (this.memo.has(key)) return this.memo.get(key);
    const pool = r.role === "limit" ? [...this.plan.scenes.flatMap(x => x.limits.map(squash)), ...CAT.fixedLabels.map(squash)] : r.sh === "loop" ? this.allowed[0] : this.allowed[r.sh] || [], ok = pool.some(a => a.includes(s)); this.memo.set(key, ok); return ok;
  }
  /** a composition never comes back within 2 places, or takes more than its share. A scene change never happens twice running */
  repeats() {
    const { visits, joins } = this.info, count = new Map();
    visits.forEach((v, i) => { count.set(v.sig, (count.get(v.sig) || 0) + 1); for (const d of [1, 2]) if (visits[i - d]?.sig === v.sig && !(i - d === 0 && i === visits.length - 1 && joins.at(-1)?.loop && v.name === visits[0].name) /* a Short that ends where it began shows the same room again, on purpose */) this.bad("repeat", "the same composition comes back too soon", Math.round(v.t0 * 60)); });
    for (const n of count.values()) if (n > Math.max(2, Math.ceil(visits.length / 5))) this.bad("repeat", "one composition is used too often", 0);
    const free = joins.filter(j => !j.hold), share = new Map(); for (const j of free) share.set(j.kind, (share.get(j.kind) || 0) + 1);
    const GENTLE = ["cell-carries", "tissue-opens", "glass-carries", "drop-carries"], RING = ["carry", "out", ...GENTLE, "into-part", "out-of-part", "through-lens", "through-arch"], fits = j => (j.hold ? ["cells"] : j.loop ? ["cells", "whip"] : j.calm || j.medicine ? [...GENTLE, "cells"] : j.quick ? RING : [...RING, ...COVERS]);   /* a cover only for a plain change: never beside care or medicine, or between the opening's quick shots. The loop is always a cover that fills the frame (cells, or a whip after cells): a ring there showed the first place inside the last one (2026-12-25) */
    joins.forEach((j, n) => { if (!fits(j).includes(j.kind)) this.bad("transitions", j.loop ? `a ${j.kind} change at the loop: the loop back to the opening is a cover that fills the frame (cells or whip), so the first place is never seen inside the last one` : j.calm || j.medicine ? `a ${j.kind} change beside breathing, a warning or a medicine: those changes stay gentle (${GENTLE.join(", ")})` : `a ${j.kind} change: every change is a ring or iris carried by one object (into the old subject, out of the new one, or a cell, ring of tissue or lens gliding in), or on a plain change a full-frame cover (${COVERS.join(", ")}), never a panel or seam inside the frame; cells cover a change of limits`, Math.round(j.t0 * 60));
      if (n && !j.loop && !j.hold && !joins[n - 1].hold && joins[n - 1].kind === j.kind) this.bad("transitions", `the same ${j.kind} change twice in a row: vary it`, Math.round(j.t0 * 60)); });
    if (free.length >= 5) for (const [k, c] of share) if (c > Math.ceil(0.4 * free.length)) this.bad("transitions", `the ${k} change is ${c} of ${free.length} changes: no kind may be more than about 40%`, 0);   // one transition grammar
  }
  frame(i, rec) {
    const { plan, wide } = this, W = plan.W, H = plan.H, by = k => rec.filter(r => r.k === k), bad = (id, msg) => this.bad(id, msg, i), t = i / 60; this.seen++; this.screen.frame(i, rec);
    const text = by("text"), caps = by("cap"), objs = by("obj"), docks = by("dock"), tags = by("tag"), sheets = by("sheet"), logo = by("logo")[0], mols = by("mol"), worlds = by("world"), pass = by("pass")[0], boxed = by("limits"), joining = this.info.joins.some(j => t >= j.t0 - 1e-6 && t < j.t1);
    const name = r => `shot ${r.sh === undefined ? "-" : r.sh === "loop" ? "loop" : plan.shots[r.sh].id} ${base(r.id)}`, settled = objs.filter(o => o.part === undefined), shotOf = r => plan.shots[r.sh === "loop" ? 0 : r.sh];

    /* places: always full-screen, always from the catalogue, and always the one this shot chose */
    const cover = worlds.reduce((s, w) => s + w.share, 0) + (pass ? pass.cover : 0); if ((!worlds.length && !pass) || Math.abs(cover - 1) > 0.02) bad("full-screen", "the places and changes don't fill the frame");
    for (const w of worlds) { if (!CAT.worlds.includes(w.name) || BANNED.test(w.name)) bad("full-screen", "a place that isn't in the catalogue"); else if (shotOf(w) && shotOf(w).world !== w.name) bad("full-screen", `shot ${shotOf(w).id}: it's drawn in another place`); }
    if (pass && !PASSERS.has(pass.kind)) bad("banned", "something that isn't allowed crosses the frame");
    { const n = this.info.joins.findIndex(j => t >= j.t0 - 1e-6 && t < j.t1), j = this.info.joins[n];   /* join-frame: a cover's frames, and no place drawn see-through in any change */
      if (j && COVERS.includes(j.kind)) {
        const live = new Set(worlds.filter(w => w.share > 0.001).map(w => w.id)); if (live.size > 1) bad("join-frame", `a ${j.kind} change shows two places at once: a seam inside the frame`);
        if (!pass || pass.kind !== j.kind) bad("join-frame", `a ${j.kind} change doesn't draw its cover`); else if (pass.cover >= 0.999 && !live.size) (this.covered ??= new Set()).add(n);
      }
      if (j) for (const w of worlds) if (w.share > 0.001 && w.ga !== undefined && w.ga < 0.999) { bad("join-frame", `a place drawn see-through during a ${j.kind} change: a double image`); break; } }
    if (rec.some(r => r.k === "carrier" || r.k === "window" || r.k === "panel")) bad("panels", "a window or panel"); if (sheets.some(s => s.a > 0.5)) this.sheetFrames++;

    /* text: place, size, contrast, source and overlaps */
    const safe = wide ? { l: 60, r: 1860, t: 34, b: 1012 } : { l: 40, r: 1040, t: 196, b: 1546 };
    for (const r of text) {
      const still = r.part === undefined, buttons = !wide && r.y + r.h > 900 && r.x + r.w > 958 && !["axis", "value"].includes(r.role);
      if (still && r.a > DIM && (r.x < safe.l || r.x + r.w > safe.r || r.y < safe.t || r.y + r.h > safe.b || buttons)) bad("text-cut", `${name(r)}: outside the safe area`);
      if (r.on === "sheet" && r.a > 0.3 && sheets[0] && (r.x < sheets[0].x + 10 || r.x + r.w > sheets[0].x + sheets[0].w - 10 || r.y < sheets[0].y + 4 || r.y + r.h > sheets[0].y + sheets[0].h - 4)) bad("text-cut", `${name(r)}: crosses the edge of its page`);
      if (still && r.a > 0.5 && r.size < (wide ? 34 : 36) - 0.5) bad("text-size", `${name(r)}: ${r.size.toFixed(0)} px`);
      if (r.bg && contrast(r.color, r.bg) < 4.5) bad("text-contrast", `${name(r)}: contrast ${contrast(r.color, r.bg).toFixed(1)}`);
      if (!this.source(r)) bad("text-source", `${name(r)}: words that aren't from this shot`);
    }
    const solid = text.filter(r => r.a > DIM), same = (a, b) => a.sh === b.sh && base(a.id) === base(b.id);
    for (let a = 0; a < solid.length; a++) {
      for (let b = a + 1; b < solid.length; b++) if (boxes(solid[a], solid[b], -2) && !same(solid[a], solid[b]) && !(solid[a].group && solid[a].group === solid[b].group)) bad("text-overlap", `${name(solid[a])} and ${name(solid[b])}`);
      for (const q of tags) if (q.a > DIM && !same(q, solid[a]) && boxes(solid[a], q, -2)) bad("text-overlap", `${name(solid[a])} and a label`);
      if (logo && solid[a].part === undefined && boxes(solid[a], logo, 4)) bad("text-overlap", `${name(solid[a])} and the logo`);
      if (solid[a].role !== "limit" && solid[a].part === undefined) for (const q of boxed) if (q.a > DIM && boxes(solid[a], q, -1)) bad("text-overlap", `${name(solid[a])} and the limits`);
    }
    if (!joining && (mols.some(m => m.a > 0.5) || by("chain").some(c => c.a > 0.5)) && !text.some(x => x.role === "limit" && x.a > 0.9 && /nottoscale|simplif/i.test(squash(x.s)))) bad("scale-note", "molecules show without a 'not to scale' or 'simplified' note");
    this.said ??= plan.captions.flatMap(c => c.words.map(w => ({ s: w.start, e: w.end, k: plan.scenes.findIndex(x => x.id === c.scene) })));
    for (const q of boxed) if (q.a > DIM && typeof q.sh === "number" && this.said.some(w => w.k < plan.shots[q.sh].scene && t > w.s + 0.02 && t < w.e - 0.02)) { bad("note-early", "a note shows while an earlier scene is still being said"); break; }
    { const live = boxed.filter(q => q.a > DIM); if (live.length > 1) bad("one-note", "two note boxes on screen at once"); for (const q of live) for (const r of [...text.filter(x => x.role !== "limit" && x.part === undefined), ...tags]) if (r.a > DIM && boxes(r, q, 10)) { bad("one-note", `${name(r)}: it touches the note box`); break; } }
    if (joining) for (const r of [...text, ...tags]) if (r.part !== undefined && r.part < 0.9 && r.a > DIM && r.role !== "limit")   /* once the change's edge is well inside the frame */ bad("wipe-label", `${name(r)}: words inside a place show while a scene change crosses it`);
    if (!wide) for (const r of text) if (r.role === "title" && r.part === undefined && r.a >= 0.97 && (Math.abs(r.x + r.w / 2 - W / 2) > 8 || String(r.color).toLowerCase() !== "#f2f1f0")) bad("headline", `${name(r)}: a headline that isn't off-white and centred`);
    const faint = text.filter(r => r.a > 0.004 && r.role !== "limit" && r.sh !== undefined);           // ghost words: two shots' words on top of each other, however faint
    for (let a = 0; a < faint.length; a++) for (let b = a + 1; b < faint.length; b++) if (faint[a].sh !== faint[b].sh && boxes(faint[a], faint[b], 0)) bad("text-shots", `${name(faint[a])} and ${name(faint[b])}: words from two shots on top of each other`);
    for (const r of [...solid, ...tags.filter(q => q.a > DIM)].filter(q => q.part === undefined)) {     // nothing behind words, except what they are printed on
      for (const o of settled) if (o.a > DIM && o.hull.some(c => touches(r, c, -3))) bad("under-label", `${name(r)}: ${o.kind} is behind it`);
      for (const d of docks) if (d.a > DIM && d.part === undefined && touches(r, d.c, -4)) bad("under-label", `${name(r)}: ${d.id} is behind it`);
      if (r.k === "text" && !r.on) for (const q of sheets) if (q.a > DIM && q.part === undefined && boxes(r, q, -2)) bad("under-label", `${name(r)}: a page is behind it`);
    }

    /* captions: clear of everything, except while a scene change passes behind them */
    for (const r of caps) {
      if (r.x < safe.l || r.x + r.w > safe.r || r.y + r.h > (wide ? safe.b : 1536) || (!wide && r.x + r.w > 958)) bad("text-cut", "a caption is outside the safe area");   // 9:16: above the bottom 20%, where the Shorts and Reels buttons and titles sit
      if (r.size < 44) bad("text-size", "a caption is too small");
      for (const q of solid) if ((q.part === undefined || q.role === "limit") && boxes(r, q, 2)) bad("caption-clear", `${name(q)} is too close`);
      for (const q of [...tags, ...boxed, ...sheets]) if (q.a > DIM && (q.part === undefined || q.k === "limits") && boxes(r, q, 2)) bad("caption-clear", "a label, page or limit is too close");
      for (const o of settled) if (o.a > DIM && o.hull.some(c => touches(r, c, 0))) bad("caption-clear", `${o.kind} is behind a caption`);
      if (r.on) { const w = this.capWords.find(q => q.card === r.card && q.n === r.n); if (!w) bad("captions", "a lit word isn't in the script"); else { if (clean(w.w) !== clean(r.raw) || r.s !== w.w.toUpperCase()) bad("captions", "a caption word doesn't match the script"); if (w.first === null) w.first = i; } }
    }
    this.capFrames.push(caps.length ? caps[0].card : -1);

    /* the whole cause or sign, with every caption, other word and lit phone in its scene */
    const card = caps.length ? plan.captions[caps[0].card]?.scene : null;
    plan.shots.forEach((s, sh) => {
      const key = { warning: "cause", "urgent-help": "sign" }[s.part]; if (!key) return;
      const mine = r => r.sh === sh || (sh === 0 && r.sh === "loop"), isCause = r => base(r.id) === s.props[key].key, rows = text.filter(r => mine(r) && isCause(r)), other = text.some(r => mine(r) && !isCause(r) && !["limit", "foot"].includes(r.role) && r.a > DIM), lit = rec.some(r => r.k === "call" && mine(r) && r.a > DIM);
      if ((other || lit || card === plan.scenes[s.scene].id) && (squash(rows.map(r => r.s).join("")) !== squash(s.props[key].text) || rows.some(r => r.a < 0.97))) bad("cause-first", `shot ${s.id}: ${other ? "other words show" : lit ? "a lit phone shows" : "a caption shows"} without its whole ${key}`);
    });
    for (const r of rec) if (r.k === "call" && r.a > DIM && shotOf(r)?.part !== "urgent-help") bad("cause-first", `shot ${shotOf(r)?.id}: a lit phone outside urgent help`);
    for (const s of plan.scenes) if (["warning", "urgent"].includes(s.care) && card === s.id && !plan.shots.some(x => plan.scenes[x.scene].id === s.id && ["warning", "urgent-help"].includes(x.part))) bad("cause-first", "a warning or urgent scene has captions, but no cause or sign on screen");

    /* limits: fully bright while any of that scene shows, including the first and last sliver of its place */
    const full = text.filter(r => r.role === "limit" && r.a >= 0.97).map(r => squash(r.s)).join("");
    for (const r of rec) if (r.sh !== undefined && r.k !== "limits" && r.role !== "limit" && !["focus", "set", "state", "pass"].includes(r.k) && (r.k === "world" ? r.share > 0.04 :   /* a last sliver of an old place, under 4% of the frame, isn't its picture any more */ r.a === undefined ? false : r.a > DIM)) { const s = shotOf(r); if (s && s.limits.length && !s.limits.every(l => full.includes(squash(l)))) { bad("limits", `shot ${s.id}: its limits aren't fully bright`); break; } }

    /* fades, pops, jumps and blinks. During a scene change, the part of the frame a place fills counts as its opacity */
    const groups = new Map(), now = new Map(), label = (k, q) => (k.startsWith("hero") || k.startsWith("limit|") ? k.split("|")[0] : name(q.r));
    for (const r of rec) {
      if (r.group) { const k = `${r.sh}|${r.group}`, g = groups.get(k); if (!g) groups.set(k, [r.a, r.a]); else { g[0] = Math.min(g[0], r.a); g[1] = Math.max(g[1], r.a); if (g[1] - g[0] > 0.04) bad("even-fade", `${name(r)}: its parts fade unevenly`); } }
      if (!["text", "obj", "tag", "dock", "pointer", "bar", "sheet"].includes(r.k)) continue;
      const k = r.id === "hero" ? `hero|${r.kind}` : r.role === "limit" ? `limit|${r.s}` : `${r.k}|${r.sh ?? ""}|${r.id}`, a = r.a * (r.part ?? 1), [x, y] = r.pose || r.c || r.to || (r.x !== undefined ? [r.x + (r.w || 0) / 2, r.y + (r.h || 0) / 2] : [null, null]);
      if (!now.has(k) || now.get(k).a < a) now.set(k, { a, x: r.part === undefined ? x : null, y, r });
    }
    if (i > 0) {
      for (const [k, q] of now) {
        const p = this.prev.get(k), pa = p ? p.a : 0; if (Math.abs(q.a - pa) > 0.26) bad("pop", `${label(k, q)}: opacity changes by ${Math.round(100 * Math.abs(q.a - pa))}% in one frame`);
        if (p && q.x !== null && p.x !== null && Math.min(q.a, pa) > 0.1) { const v = [q.x - p.x, q.y - p.y], u = this.vel.get(k); if (Math.hypot(...v) > 90 || (u && Math.hypot(v[0] - u[0], v[1] - u[1]) > 16)) bad("pop", `${label(k, q)}: jumps`); this.vel.set(k, v); } else this.vel.delete(k);
      }
      for (const [k, p] of this.prev) if (!now.has(k) && p.a > 0.26) bad("pop", `${label(k, p)}: disappears in one frame`);
    }
    for (const [k, q] of now) { if (q.a < 0.1) continue; const run = this.runs.get(k); if (run && run.last === i - 1) { run.last = i; run.max = Math.max(run.max, q.a); } else { if (run) this.endRun(k, run); this.runs.set(k, { start: i, last: i, max: q.a }); } }
    for (const [k, run] of this.runs) if (run.last < i) { this.endRun(k, run); this.runs.delete(k); }
    this.prev = now;

    /* useful changes: new words, objects and states, scene changes and clear camera moves */
    for (const r of rec) {
      if (r.k === "state") { const k = `${r.sh}|${r.id}`; if (this.states.has(k) && this.states.get(k) !== r.v) { this.changes.push([i, "content"]); if (!this.flips.has(r.sh)) this.flips.set(r.sh, i); } this.states.set(k, r.v); }
      if (["text", "obj", "tag", "dock", "bar"].includes(r.k) && r.role !== "limit" && r.role !== "foot" && r.a >= 0.5) { const k = r.id === "hero" ? `h|${r.sh}|${r.kind}` : `${r.sh}|${base(r.id)}`; if (!this.spans.has(k)) { this.spans.set(k, i); if (i) this.changes.push([i, "content"]); } }
    }
    const main = worlds[0], cam = main && !joining ? main : null, old = this.cams[i - 60]; this.cams.push(cam);
    /* slow zooms: the zoom keeps creeping the same way, slowly, for 2 s */
    if (cam && this.zPrev?.id === cam.id) { const dz = cam.cam[2] - this.zPrev.z, slow = Math.abs(dz) > 1e-5 && Math.abs(dz) < 4e-4; this.slow = slow && Math.sign(dz) === this.slowWay ? this.slow + 1 : slow ? 1 : 0; this.slowWay = Math.sign(dz); if (this.slow === 120) bad("camera", `shot ${plan.shots[cam.sh]?.id}: a slow zoom or push-in`); } else this.slow = 0;
    this.zPrev = cam ? { id: cam.id, z: cam.cam[2] } : null;
    for (const w of worlds) { const m = this.mixes.get(w.name); if (m === undefined) this.mixes.set(w.name, w.mix); else if (m !== w.mix) bad("look", `${w.name} changes its colours within the video`); }
    for (const r of caps) if (!Number.isInteger(r.size) || r.size < 44 || r.size > 52 || (!wide && ![44, 48, 52].includes(r.size))) bad("look", "a caption isn't in the one caption style");
    if (cam && old && cam.id === old.id && i - (this.lastMove ?? -99) > 60 && (Math.abs(cam.cam[2] - old.cam[2]) > 0.055 || Math.hypot(cam.cam[0] - old.cam[0], cam.cam[1] - old.cam[1]) > 40 || Math.abs(cam.cam[3] - old.cam[3]) > 0.7)) { this.changes.push([i - 30, "move"]); this.lastMove = i; }
    plan.shots.forEach((s, n) => { const q = ACTS_ON[s.part], f = this.flips.get(n), w = q && s.props[q[0]]?.t; if (w !== undefined && f !== undefined && !this.told.has(n)) { this.told.add(n); if (f / 60 < w + q[1] || f / 60 > w + q[2]) bad("on-word", `shot ${s.id}: it acts ${(f / 60 - w).toFixed(1)} s from its word`); } });

    /* reading time: how long each text is fully bright without a break */
    const reading = new Map(); for (const r of text) if (r.sh !== "loop") { const k = `${r.sh ?? "L"}|${base(r.id)}`, g = reading.get(k) || { min: 1, words: [], role: r.role, r }; g.min = Math.min(g.min, r.part === undefined || r.role === "limit" ? r.a : 0); g.words.push(r.s); reading.set(k, g); }
    for (const [k, g] of reading) { const q = this.read.get(k) || { run: 0, best: 0, words: 0, last: -1, rows: 0 }; q.rows = Math.max(q.rows, g.words.length); const okNow = g.min >= (g.role === "claim" ? 0.6 : 0.97) && g.words.length === q.rows; q.run = okNow ? (q.last === i - 1 ? q.run + 1 : 1) : 0; if (okNow) q.last = i; q.best = Math.max(q.best, q.run); q.words = Math.max(q.words, g.words.join(" ").split(/\s+/).length); q.role = g.role; q.name = name(g.r); this.read.set(k, q); }
    const adv = plan.shots.findIndex(s => s.part === "advice");
    if (adv >= 0) {
      const rows = text.filter(r => r.sh === adv && /^props\.text/.test(r.id)), want = squash(plan.shots[adv].props.text.text), got = squash(rows.filter(r => r.a >= 0.97).map(r => r.s).join("")), hero = objs.find(o => o.sh === adv && o.a >= 0.9), place = worlds.find(w => w.sh === adv && w.share > 0.99);
      this.poses.push(place ? [...place.cam.slice(0, 3), hero?.pose[0], hero?.pose[1]] : null); const before = this.poses[this.poses.length - 13], moves = !before || !place || Math.abs(place.cam[0] - before[0]) + Math.abs(place.cam[1] - before[1]) + 400 * Math.abs(place.cam[2] - before[2]) > 0.1; this.frozen = moves ? 0 : (this.frozen || 0) + 1;
      this.adviceRun = got === want && hero && place && this.frozen < 30 ? this.adviceRun + 1 : 0; this.adviceBest = Math.max(this.adviceBest, this.adviceRun);
    }

    /* molecules, crowds and label threads */
    for (const m of mols) {
      const c = CHEM[m.type], el = m.atoms.map(a => a.el), ok = c && [...el].sort().join("") === c.atoms && m.bonds.map(([a, b, n]) => [el[a], el[b]].sort().join("") + n).sort().join() === [...c.bonds].sort().join();
      let shape = true; if (ok && c.angle) { const mid = m.atoms.find(a => a.el === c.mid), [p, q] = m.atoms.filter(a => a !== mid), d = Math.abs(Math.atan2(p.y - mid.y, p.x - mid.x) - Math.atan2(q.y - mid.y, q.x - mid.x)) * 180 / Math.PI, an = Math.min(d, 360 - d); shape = an >= c.angle[0] && an <= c.angle[1]; }
      if (!ok || !shape) bad("molecule", `${String(m.type).slice(0, 20)}: wrong structure`); if (m.glow) bad("molecule", "a molecule glows");
    }
    for (const c of by("chain")) { if (c.a <= DIM) continue; if (c.h.some((n, k) => n !== (k === 0 ? 3 : k === c.h.length - 1 ? (c.acid ? 0 : 3) : 2))) bad("molecule", "a fat chain needs two hydrogens on each inner carbon (CH2), three on its end (CH3), and its acid group (COOH) or another CH3 at the other end"); for (const m of mols) if (m.type === "oxygen" && m.a > DIM && m.atoms.some(q => c.atoms.some(([x, y, r]) => Math.hypot(q.x - x, q.y - y) < (q.r + r) * 1.05))) bad("molecule", "oxygen drawn bonded onto the fat chain: it stays free"); }   // chemistry: CH2 units, and O2 never bonded to the chain
    const kinds = mols.filter(m => m.a > DIM && !m.set).map(m => `${m.sh}|${m.type}`);   /* a stream that the edge cuts is checked as a crowd instead */ if (kinds.length !== new Set(kinds).size) bad("countable", "more than one molecule of a kind, which could be counted");   // in one shot
    for (const r of by("set")) if (r.a > DIM && r.cut < 2) bad("countable", `${r.id}: the whole crowd can be counted`);
    for (const r of by("pointer")) {
      if (r.a < 0.06 || r.part !== undefined) continue; const d = docks.find(q => q.id === r.target && q.sh === r.sh), o = objs.find(q => q.id === r.target && q.sh === r.sh), b = o && o.a >= 0.9 && hullBox(o);
      const near = b && r.to[0] > b.x - 30 && r.to[0] < b.x + b.w + 30 && r.to[1] > b.y - 70 && r.to[1] < b.y + b.h, edge = d && d.a >= 0.9 && Math.abs(Math.hypot(r.to[0] - d.c[0], r.to[1] - d.c[1]) - d.c[2]) <= 44;
      if (!near && !edge) bad("joined", `${name(r)}: its thread doesn't end on a clear object`);
    }

    /* pictures: allowed kinds, medicine, pairs, corrections, charts and paths */
    for (const o of objs) {
      const shot = shotOf(o);
      if (BANNED.test(o.kind) || (!own(CAT.subjects, o.kind) && !(o.medicine && shot?.form === o.kind) && !(o.kind === "figure" && shot?.part === "person"))) bad("banned", `${String(o.kind).slice(0, 20)} isn't an allowed picture`);
      if (o.medicine) {
        const w = worlds.find(q => q.sh === o.sh), key = o.fixed?.join(), p = this.prevMed; if (!shot || shot.form !== o.kind || !MEDS.some(m => m.forms[o.kind]) || shot.world !== "shelf") bad("medicine-still", "a medicine form that isn't in the list, or isn't on the shelf");
        const named = shot?.props.name?.t; if (named !== undefined && o.a > DIM && t < named - 0.02) bad("medicine-still", "a medicine shows before its name is said");
        if (!w?.still || !o.fixed) bad("medicine-still", "a medicine is in a place that isn't still"); else if (p && p.sh === o.sh && p.key !== key) bad("medicine-still", "a medicine moves"); this.prevMed = { key, sh: o.sh };
      }
      if (!joining && o.a >= 0.97 && o.part === undefined && o.hull.some(([x, y, r]) => x - r < -6 || x + r > W + 6 || y - r < -6 || y + r > H + 6)) bad("in-frame", `${o.kind} is cut off`);
    }
    if (!joining) for (const m of mols) if (m.a >= 0.97 && m.part === undefined && !m.set && m.atoms.some(q => q.x - q.r < -6 || q.x + q.r > W + 6 || q.y - q.r < -6 || q.y + q.r > H + 6)) bad("in-frame", `a ${m.type} molecule is cut off by the frame`);   // subjects and molecules stay whole, through every camera beat
    const pair = by("pair"); if (pair.length && pair[0].part === undefined && (pair.length !== 2 || ["a", "y", "size", "r"].some(k => Math.abs(pair[0][k] - pair[1][k]) > (k === "a" ? 0.01 : 2.5)))) bad("equal-pair", "the two sides aren't equal");
    const cl = text.filter(r => r.role === "claim"), co = text.filter(r => r.role === "correction" && r.a > 0.97); if (cl.length && co.length && this.read.get(`${co[0].sh}|${base(co[0].id)}`)?.run > 30 && (co[0].size <= cl[0].size || Math.max(...cl.map(r => r.a)) > 0.75)) bad("correction", "the correction isn't clearer than its claim");
    const bars = by("bar").filter(b => b.done && b.part === undefined); for (const b of bars) { const a = bars[0]; if (Math.abs(b.from - a.from) > 0.6 || Math.abs(b.len / b.value - a.len / a.value) > 0.01 * a.len / a.value || Math.abs(b.lowLen / b.low - a.len / a.value) > 0.01 * a.len / a.value || !plan.shots[b.sh]?.props.bars?.some(q => q.value.hi === b.value && q.value.lo === b.low)) bad("chart", "a bar doesn't match its number or its start"); }
    for (const r of by("trend")) {
      const st = shotOf(r)?.props.stages || []; if (st.length !== r.dirs.length || r.ys.length !== st.length + 1) { bad("trend", "the path has the wrong number of stages"); continue; }
      const rise = st.map((_, k) => r.ys[k] - r.ys[k + 1]), soft = q => q.direction.includes("gently"), way = q => q.direction.split("-")[0];
      st.forEach((q, k) => {
        if (!sameWay(q.text.text, q.direction) || (way(q) === "flat" ? Math.abs(rise[k]) > 4 : way(q) === "up" ? rise[k] < 20 : rise[k] > -20)) bad("trend", `stage ${k + 1} doesn't match its words`);
        for (let m = 0; m < k; m++) if (way(st[m]) === way(q) && soft(st[m]) !== soft(q) && Math.abs(rise[soft(q) ? k : m]) >= Math.abs(rise[soft(q) ? m : k])) bad("trend", "a gentle stage is as steep as a steep one");
      });
      const s = typeof r.sh === "number" && this.info.shots[r.sh]; if (s && r.part === undefined && t > s.full + 0.1 && t < s.hide && !text.some(x => (x.role === "foot" ? x.sh === r.sh : x.role === "limit") && x.a > 0.97 && squash(x.s).includes(squash("Not to scale")))) bad("trend", "'Not to scale' isn't showing");
    }
    { const why = wrongPlace(objs, [...(joining ? [] : worlds), ...(pass ? [{ topic: pass.topic, share: 1, name: null }] : [])], plan.organs);   /* during a change only its crowd counts: the old place leaving isn't where the organ is */ if (why) bad("wrong-place", why); }   // medical: a picture never puts an organ where it isn't, in a place or in a change's crowd of cells
    /* breathing scenes and lungs: the camera only slides, and nothing changes size */
    const hero = objs.find(o => o.id === "hero"), lungs = objs.find(o => o.kind === "lungs" && o.a > DIM), quiet = main && !joining && typeof main.sh === "number" && (plan.shots[main.sh].care === "breathing" || !!lungs);   // lungs anywhere in the picture, as the hero or inside a part
    /* a linear molecule is always one straight unit, never bent into an L, and no two molecules touch */
    { const LINEAR = new Set(["carbon-dioxide", "oxygen"]), shown = mols.filter(m => m.a > 0.3 && m.atoms?.length);
      for (const m of shown) if (LINEAR.has(m.type) && m.atoms.length >= 3) { const p1 = m.atoms.find(q => q.el === "C") || m.atoms[1], [p0, p2] = m.atoms.filter(q => q !== p1), a1 = Math.atan2(p0.y - p1.y, p0.x - p1.x), a2 = Math.atan2(p2.y - p1.y, p2.x - p1.x), bend = Math.PI - Math.abs((((a1 - a2 + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI); if (bend > 0.12) { bad("molecule", `${m.type} is bent (${Math.round(bend * 180 / Math.PI)} degrees): a linear molecule is one straight unit`); break; } }
      /* two molecules never touch or nearly touch (a gap of at least about one atom's radius): close atoms read as one branched molecule or a chain (a T, an L). Scene changes included */
      outer: for (let x = 0; x < shown.length; x++) for (let y = x + 1; y < shown.length; y++) if (shown[x].atoms.some(p => shown[y].atoms.some(q => Math.hypot(p.x - q.x, p.y - q.y) < (p.r + q.r) * 1.4 && (p.x + q.x) / 2 > 0 && (p.x + q.x) / 2 < W && (p.y + q.y) / 2 > 0 && (p.y + q.y) / 2 < H)))   /* where they touch is in the frame */ { bad("molecule-overlap", `two molecules touch, so they read as one branched molecule (${shown[x].type} and ${shown[y].type})`); break outer; } }
    /* among the air sacs, carbon dioxide is only inside a sac or the airway: never in the dark between or outside the clusters */
    for (const z of by("sacs")) for (const m of mols) if (m.set && m.a > DIM && m.type === "carbon-dioxide") { const c = m.atoms.find(q => q.el === "C"); if (!c || c.x < 0 || c.y < 0 || c.x > W || c.y > H) continue; const seg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy); }; const inSac = z.sacs.some(([x, y, r]) => Math.hypot(c.x - x, c.y - y) < r), inWay = z.way.some((q, k) => k && seg([c.x, c.y], z.way[k - 1], q) < z.w); if (!inSac && !inWay) { bad("co2-place", `carbon dioxide drawn outside the air sacs and their airway (at ${Math.round(c.x)}, ${Math.round(c.y)})`); break; } }
    /* an organ is never drawn among cells: no drifting, background or corner cells in any frame that shows one, a scene change included. Plain bokeh and star dots are fine */
    if (objs.some(o => (plan.organs || []).includes(o.kind) && o.a > DIM) && worlds.some(w => w.cells && w.share > 0.001)) bad("organ-cells", "cells are drawn in a picture with an organ, so the organ reads as the size of a cell");
    /* a vessel meets each lung at its hilum: hidden behind the lung, on its inner side, at or below its middle. Never at an outer edge, where it reads as a stub entering from outside */
    if (lungs?.hull) { const [cx, cy] = lungs.pose, half = Math.max(...lungs.hull.map(([x, , r]) => Math.abs(x - cx) + r)); for (const e of by("route-end")) for (const [x, y] of e.ends) if (Math.abs(x - cx) > 0.55 * half || y < cy - 0.1 * half || !lungs.hull.some(([hx, hy, r]) => Math.hypot(x - hx, y - hy) < r)) { bad("vessel-entry", "a vessel meets a lung away from its hilum (inner side, middle), or shows past its edge"); break; } }
    if (quiet) { const q = [main.cam[2], (lungs || hero) ? (lungs || hero).pose[2] : 0]; if (this.steady?.id === main.id) { if (q.some((v, k) => Math.abs(v - this.steady.q[k]) > 0.004)) bad("no-rhythm", "something changes size like a breath"); } else this.steady = { id: main.id, q }; } else if (!joining) this.steady = null;

    /* the main subject: the largest thing a settled shot is about */
    const size = b => Math.max(Math.min(b.x + b.w, W) - Math.max(b.x, 0), Math.min(b.y + b.h, H) - Math.max(b.y, 0)) / Math.min(W, H), values = text.filter(r => r.role === "value" && r.a > 0.5), heroes = settled.filter(o => o.id === "hero"), items = settled.filter(o => o.id !== "hero");
    const large = Math.max(0, ...heroes.map(o => size(hullBox(o))), items.length ? size(bounds(items.map(hullBox))) : 0, ...docks.map(d => 2 * d.c[2] / Math.min(W, H)), ...sheets.map(size), values.length ? size(bounds(values)) : 0, by("bar").length ? 0.5 : 0, ...(heroes.length ? [] : by("focus").map(size)));
    if (!joining && main && typeof main.sh === "number") { const s = this.info.shots[main.sh]; if (t > s.full && t < s.hide) this.big.set(main.sh, Math.max(this.big.get(main.sh) || 0, large)); }
    const molBox = m => bounds(m.atoms.map(q => ({ x: q.x - q.r, y: q.y - q.r, w: 2 * q.r, h: 2 * q.r }))), subject = Math.max(0, ...heroes.map(o => size(hullBox(o))), ...items.map(o => size(hullBox(o))), ...docks.filter(d => d.part === undefined).map(d => 2 * d.c[2] / Math.min(W, H)), ...mols.filter(m => m.part === undefined && m.a > 0.5).map(m => size(molBox(m)))), place = heroes.length ? 0 : Math.max(0, ...by("focus").map(size));   // pictures only: pages, numbers and bars are words. place: the place's own picture, when it has no subject
    if (!joining && main && typeof main.sh === "number") { const s = this.info.shots[main.sh], last = main.sh === plan.shots.length - 1; if (t > s.full && t < s.hide && (!last || t >= plan.scenes.at(-1).start)) { const q = this.own.get(main.sh) || []; q.push(subject || (last ? place : 0)); this.own.set(main.sh, q); } }   // the subject's own size (one item, one molecule), not the whole build; for the last shot, while its last line is said, and its place's own picture if it has no subject. Pages, numbers and bars count for no shot

    /* frame 0 and the loop */
    if (i === 0) {
      if (joining || worlds.length !== 1 || large < 0.36) bad("frame0", "no large subject"); if (plan.hook && !text.some(r => r.role === "title" && r.a >= 0.97)) bad("frame0", "its hook title isn't complete"); if (text.filter(r => r.role === "title" && r.sh === 0).map(r => r.s).join(" ").split(/\s+/).length > 6) bad("frame0", "its hook title has more than 6 words");
      /* hook-frame: frame 0 is the TikTok cover, so this refuses (it is never look-only): half a title or a caption there reads as a claim of its own */
      if (plan.loop) {
        const titles = text.filter(r => r.role === "title" && r.sh === 0), low = x => squash(x).toLowerCase(), want = low(plan.hookText ?? "");
        if (plan.hook && (!titles.length || titles.some(r => r.a < 0.97) || low(titles.map(r => r.s).join(" ")) !== want)) bad("hook-frame", "the hook title isn't whole and fully bright on frame 0, the TikTok cover");
        const top = (H - W * 4 / 3) / 2 + 16, low34 = (H + W * 4 / 3) / 2 - 16;   /* the same crop and room as the logo on a cover (cover.mjs) */
        if (titles.some(r => r.y < top || r.y + r.h > low34 || r.x < 16 || r.x + r.w > W - 16)) bad("hook-frame", "the hook title is outside the middle 3:4 of frame 0, which is all TikTok's grid shows of its cover");
        if (rec.some(r => r.k === "cap" && r.a > DIM)) bad("hook-frame", "a caption shows on frame 0, the TikTok cover");
      }
      this.zero = { rec, cam: main?.cam };
    }
    if (i === 30 && this.zero?.cam) { const c = main?.cam, z = this.zero.cam; if (!c || (Math.abs(c[2] - z[2]) < 0.012 && Math.hypot(c[0] - z[0], c[1] - z[1]) < 10 && Math.abs(c[3] - z[3]) < 0.1)) bad("frame0", "nothing clearly moves in the first 0.5 s"); }
    if (plan.loop && i === plan.N - 1) {
      const key = r => `${r.k}|${r.id}`, keep = l => l.filter(r => ["text", "obj", "tag", "world"].includes(r.k) && (r.a === undefined || r.a > 0.1)), A = keep(this.zero.rec), B = keep(rec), pos = v => (v.cam ? [v.cam[0], v.cam[1], 400 * v.cam[2]] : v.pose ? v.pose.slice(0, 2) : [v.x + v.w / 2, v.y + v.h / 2]);
      for (const r of A) { const q = B.find(x => key(x) === key(r)); if (!q || Math.abs((q.a ?? 1) - (r.a ?? 1)) > 0.06 || Math.hypot(...pos(q).map((v, k) => v - pos(r)[k])) > 7) bad("loop", `${base(r.id)} doesn't match the first frame`); }
      if (B.length !== A.length) bad("loop", "something extra is on the last frame");
    }
  }
  endRun(k, run) { if (run.start > 0 && run.max > 0.3 && run.last - run.start + 1 < 10 && run.last < this.plan.N - 1) this.bad("blink", `${k.split("|").slice(0, 2).join(" ")}: shows for only ${run.last - run.start + 1} frames`, run.start); }
  finish() {
    const { plan } = this, N = plan.N;
    if (this.seen !== N) this.bad("all-frames", `the drawing checks looked at ${this.seen} of ${N} frames`, 0);
    for (const q of this.read.values()) { const need = readNeed(q.words, q.role === "limit"); if (q.best / 60 < need - 0.02) this.bad("read-time", `${q.name}: fully bright for ${(q.best / 60).toFixed(2)} s, needs ${need.toFixed(2)} s: choose a phrase said earlier in its shot, a shorter phrase, or a longer shot`, Math.max(0, q.last)); }
    if (plan.shots.some(s => s.part === "advice") && this.adviceBest < Math.round(ADVICE_BRIGHT * 60)) this.bad("advice", `fully bright for only ${(this.adviceBest / 60).toFixed(2)} s, and it needs 3.5 s on screen before the video ends or the next shot: give the advice line and what follows it more time (a longer pause, or a longer closing line on the advice shot)`, 0);
    const end = plan.shots.length - 1; if ((this.big.get(end) || 0) < 0.42) this.bad("reward", `shot ${plan.shots[end].id}: the last picture is only ${Math.round(100 * (this.big.get(end) || 0))}% of the frame's short side. It needs one large subject (42% or more)`, Math.round(plan.shots[end].t0 * 60));
    { const typical = q => [...q].sort((a, b) => a - b)[Math.floor(q.length / 2)] || 0, L = plan.shots.length - 1, mine = typical(this.own.get(L) || []), best = [...this.own].map(([sh, q]) => [sh, typical(q)]).filter(([sh]) => sh !== L && this.info.shots[sh].t0 >= 3 && !plan.shots[sh].fore).reduce((m, [sh, v]) => (v > m.v ? { sh, v } : m), { sh: -1, v: 0 });   // the reward is the largest picture after the hook
      if (best.v > mine * 1.02 + 0.005) this.bad("reward", `shot ${plan.shots[L].id}: the last line's own subject is ${Math.round(100 * mine)}% of the frame's short side, but shot ${plan.shots[best.sh].id}'s is ${Math.round(100 * best.v)}%. The reward must be the largest picture after the hook`, Math.round(plan.shots[L].t0 * 60)); }
    for (const [sh, big] of this.big) if (big < 0.34) this.bad("subject-size", `shot ${plan.shots[sh].id}: its main subject is only ${Math.round(100 * big)}% of the frame's short side`, Math.round(this.info.shots[sh].t0 * 60));
    plan.shots.forEach((s, n) => { if (ACTS_ON[s.part] && !this.flips.has(n)) this.bad("on-word", `shot ${s.id}: its action never happens`, Math.round(s.t0 * 60)); });
    if (N > 1800 && this.sheetFrames > 0.3 * N) this.bad("panels", `pages are on screen for ${Math.round(100 * this.sheetFrames / N)}% of the video`, 0);
    const c = [...this.changes, ...this.info.joins.filter(j => !j.loop).flatMap(j => [[Math.round(Math.min(j.B, j.t0 + 0.15) * 60), "content"], [Math.round(j.t1 * 60), "move"]])   /* a scene change counts from when the picture starts to change, and the new place arriving whole is a change too */, [N, "content"]].sort((a, b) => a[0] - b[0]); let any = 0, content = 0;
    const most = plan.loop ? 120 : 186; for (const [f, kind] of c) { if (f - any > most) this.bad("change", `nothing useful changes from ${(any / 60).toFixed(1)} to ${(f / 60).toFixed(1)} s`, any); any = f; if (kind === "content") { if (f - content > 396) this.bad("change", `no new content from ${(content / 60).toFixed(1)} to ${(f / 60).toFixed(1)} s`, content); content = f; } }
    let lastWord = -1;
    for (const w of this.capWords) { if (w.first === null) { this.bad("captions", "a spoken word is never lit", Math.round(w.start * 60)); continue; } if (w.first < lastWord) this.bad("captions", "words light out of order", w.first); lastWord = w.first; const lead = w.start - w.first / 60; if (w.first > 0 && (lead < 0.04 || lead > 0.12)) this.bad("captions", `a word lights ${lead.toFixed(2)} s early (0.04 to 0.12 allowed)`, w.first); }
    for (const w of this.capWords) for (const f of [Math.ceil(w.start * 60), Math.min(N - 4, Math.floor(w.end * 60) - 1)]) if (f >= 0 && f < N - 3 && this.capFrames[f] !== w.card && this.capFrames[f] !== w.card + 1) this.bad("captions", "a caption is missing while its word is spoken", f);
    for (let i = Math.max(1, this.capFrames.findIndex(x => x >= 0)), gap = 0; i < N; i++) { if (this.capFrames[i] === -1) gap++; else { if (gap > 0 && gap < 18 && i - gap > 0) this.bad("captions", `captions blink off for ${gap} frames`, i - gap); gap = 0; } }
    this.info.joins.forEach((j, n) => { if (COVERS.includes(j.kind) && !this.covered?.has(n)) this.bad("join-frame", `a ${j.kind} change never fills the whole frame with its cover, so the swap shows`, Math.round(j.t0 * 60)); });
    this.onscreen = this.screen.finish(); for (const p of this.screen.problems) this.bad("onscreen", p.msg, p.first);
    return [...this.found.values()];
  }
}
