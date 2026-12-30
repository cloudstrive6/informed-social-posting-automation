/* Puts a whole film together. A "visit" is one or more shots in the same place. Fixed code chooses each visit's composition, colours,
 * camera moves and scene changes from the piece's ID, so every video has its own, and no composition repeats until the others have been used.
 * Around a scene change: the old words leave, any new limits arrive, the change carries one place into the next, and the new words arrive. */
(() => {
const { C, P, clamp, lerp, sm, pr, A, G, at, fill, rr, circ } = K, LEAD = 0.08;                // captions and words lead the voice by this much
let plan = null, shots = [], visits = [], joins = [], notes = [], caps = [], logo = null, cards = new Map(), dark = null;
const NO_LOW = [["top", "left", "right"], undefined], ROOM_LAYOUTS = { kitchen: NO_LOW, desk: NO_LOW, consult: NO_LOW, help: NO_LOW, shelf: NO_LOW, bedroom: [["top", "left"], ["right", "top"]] };
const SPOKEN = new Set(["number", "chart", "notes", "items", "compare", "signal"]);   // these have words inside the place itself
const GROUND = new Set(["number", "chart", "items", "compare"]), STANDS = { consult: 0.7, help: 0.86 };
const words = s => s.split(/\s+/).length, STEP = 0.03, reads = text => Math.max(1, 0.15 + 0.23 * words(text)) + 0.36 + STEP * words(text);   // how long a phrase needs, with its arrival

/* ---------- limits: one quiet box above the captions */
const noteRows = (limits, wide) => { const size = wide ? 38 : 40, out = []; for (const l of limits) out.push(...K.fit(l, wide ? 1180 : 812, 9, [size, size]).rows); return out; };
const noteBox = (rows, wide) => { const lh = wide ? 48 : 50, size = wide ? 38 : 40, h = rows.length * lh + 14, w = Math.max(...rows.map(r => K.textW(r, size))) + 48, bottom = wide ? 924 : 1398; return { x: wide ? 960 : 500, y: bottom - h / 2, w, h, size, lh }; };

/* ---------- compositions, made separately for each format. R is the space for the picture, from the middle of the frame */
const HOOK_TOP = 250;   // a Short's first frame is its TikTok cover, which the profile grid crops to the middle 3:4 (from 240 px down): the hook title starts inside it, and the quick shots it stays up through keep the same space
const LAYOUTS = wide => (wide ? ["left", "right", "top"] : ["top", "left", "right"]);   // in 9:16 the words always sit at the top, centred: one headline position
function layout(V, kind, wide) {
  const W = K.W, H = K.H, top = wide ? 122 : !V.i || V.shots[0].fore ? HOOK_TOP : 210, foot = 0 /* a shot's small label now sits in the note box, whose space is kept below */, bottom = V.bottom - foot, width = wide ? (kind === "top" ? 1480 : 780) : kind === "low" ? 860 : 900;
  const sets = V.shots.map(s => { const blocks = s.act.texts.map(b => K.block(b, width, wide)); return { blocks, st: K.stackUp(blocks) }; }), th = Math.max(0, V.reserve || 0, ...sets.map(q => q.st.h)), gap = th ? (wide ? 34 : 44) : 0, ok = sets.every(q => q.blocks.every(b => b.ok));
  let r = { x0: 40, x1: W - 40, y0: top + th + gap, y1: bottom }, dx = 0;
  if (wide && kind !== "top") r = kind === "left" ? { x0: 960, x1: W - 70, y0: top, y1: bottom } : { x0: 70, x1: W - 960, y0: top, y1: bottom };
  if (wide && kind === "top") r = { ...r, x0: 150, x1: W - 150 };
  if (kind === "low") r = { ...r, y0: top + 6, y1: bottom - th - gap };
  if (!wide && kind === "left") dx = 64; if (!wide && kind === "right") dx = -64;
  const R = { x0: r.x0 - W / 2 + 36, x1: r.x1 - W / 2 - 36, y0: r.y0 - H / 2, y1: r.y1 - H / 2 }, hr = Math.min(wide ? 390 : V.i ? 410 : 440, (R.x1 - R.x0) / 2 / 1.22 - Math.abs(dx) * 0.8, (R.y1 - R.y0) / 2 / 1.24), low = GROUND.has(V.shots[0].part);
  const lay = { hx: (R.x0 + R.x1) / 2 + (low ? 0 : dx), hy: low ? R.y1 - 40 - hr * 0.93 : (R.y0 + R.y1) / 2, hr };
  for (const { st } of sets) { const h = st.h; if (wide && kind !== "top") K.placeStack(st, kind === "left" ? 120 : W - 120 - Math.min(width, st.w + 40), clamp((top + bottom) / 2 - h / 2, top, Math.max(top, bottom - h)), "left"); else K.placeStack(st, kind === "low" ? 505 : W / 2, kind === "low" ? bottom - h : top, "center"); }
  return { kind, lay, R, sets, ok: ok && hr >= (V.shots[0].act.track || V.shots[0].act.view !== undefined ? 130 : wide ? 190 : 200) && (!wide || kind === "top" || th <= bottom - top), footY: V.bottom - (wide ? 20 : 24) };
}

K.NOTE_READ = 2;   // seconds a note must be fully bright (lib/checks.mjs READ_TIME.limitLeast; the faults test compares them)
/* ---------- plan the whole film once */
K.setup = (p, keep = new Set()) => {   // keep: plain shots that keep the scale note of the shots before them (see the end of this function)
  plan = p; K.T = p.T; K.W = p.W; K.H = p.H; cards = new Map(); K.onWorld = null;
  const variant = p.seed % K.VARIANTS.length; if (K.LOCK.variant !== variant) { K.LOCK.variant = variant; P.clearSprites(); }   // one palette variant for the whole video
  const wide = p.W > p.H, R = K.rng(p.seed), seedOf = k => (p.seed ^ Math.imul(k + 1, 0x9E3779B1)) >>> 0;
  shots = p.shots.map((s, i) => {
    const q = { ...s, i, key: s.limits.join("|"), rows: noteRows(s.limits, wide), move: s.camera, fore: !!s.fore, calm: s.care !== "none", steady: s.care === "breathing", show: s.t0, hide: s.t1 };
    q.reads = x => reads(x.text); q.when = (x, early = 0.9, end = q.hide) => { if (x.t < q.t0 + 0.7) return q.i ? q.show : Math.max(0.35, x.t - LEAD); const t = x.t - LEAD; return Math.max(q.show, t - early, Math.min(t, end - reads(x.text))); };
    q.note = q.rows.length ? noteBox(q.rows, wide) : null; q.act = K.ACTS[s.part](q); if ((p.molecules || []).includes(q.act.hero) && !/scale|simplif/i.test(s.limits.join(" "))) q.act = { ...q.act, foot: [...[].concat(q.act.foot || []), "Simplified illustration, not to scale"], scaleNote: true };   /* a molecule as the subject is drawn far larger than life too */ q.hero = q.act.hero || null; q.steady ||= q.hero === "lungs" || !!q.act.steady;   // a part that holds the lungs itself (routes into them) is steady too
    return q;
  });
  /* one note box at a time: a shot's small fixed label (such as 'Not to scale') joins its limits' box. Shots in a row with the same limits, or with no limits but labels of their own, share one box with all their labels, so it never flickers. Only the limits decide when the frame is covered */
  { let run = []; const done = () => { const feet0 = [...new Set(run.flatMap(s => [].concat(s.act.foot || [])))], GENERIC = "Simplified illustration, not to scale", feet = feet0.filter(f => f !== GENERIC || !feet0.some(g => g !== GENERIC && /scale|simplif/i.test(g))), all = [...run[0].limits, ...feet]; for (const s of run) { s.rows = noteRows(all, wide); s.note = s.rows.length ? noteBox(s.rows, wide) : null; s.rkey = all.join("|"); } run = []; };
    shots.forEach((s, i) => { const b = shots[i - 1]; if (run.length && !(keep.has(i) || b.key === s.key && (s.key || (b.act.foot && s.act.foot)))) done(); run.push(s); }); done(); }

  /* visits: shots that can share one place */
  visits = [];
  for (const s of shots) {
    const v = visits.at(-1), last = v?.shots.at(-1);
    if (v && v.name === s.world && !s.fore && !last.fore && !s.act.solo && !last.act.solo && v.hero === s.hero && last.key === s.key && v.shots.length < 3 && last.calm === s.calm && last.steady === s.steady) v.shots.push(s); else visits.push({ i: visits.length, name: s.world, hero: s.hero, shots: [s] });
    s.visit = visits.at(-1);
  }
  const nv = visits.length; visits.forEach((v, i) => { v.t0 = v.shots[0].t0; v.t1 = v.shots.at(-1).t1; v.calm = v.shots[0].calm; v.steady = v.shots[0].steady; v.medicine = !!v.shots[0].form; v.wide = wide; });

  caps = p.captions.map((c, i) => { const n = p.captions[i + 1], on = c.words[0].start - LEAD, end = c.words.at(-1).end; let off = end + 0.25; if (n) { const next = n.words[0].start - LEAD; if (next - off < 0.34) off = next; const cause = id => shots.some(s => s.act.causeFirst && p.scenes[s.scene].id === id); if (n.scene !== c.scene && (cause(c.scene) || cause(n.scene))) { const early = Math.min(end + 0.04, next); off = next - early < 0.31 ? next : early; } }   /* captions next to a cause leave with their last word, unless that would leave a gap too short to read as a pause: then they stay to the next caption, never blinking off */ return { ...c, i, on: Math.max(0, on), off: p.loop ? Math.min(off, p.T - 0.05) : off }; });
  const sceneOf = new Map(p.scenes.map((x, k) => [x.id, k])), saidBefore = k => caps.filter(c => sceneOf.get(c.scene) < k), lastWordBefore = k => Math.max(-9, ...saidBefore(k).map(c => c.words.at(-1).end)), lastCaptionBefore = k => Math.max(-9, ...saidBefore(k).map(c => c.off)), firstCaption = sc => Math.min(...caps.filter(c => c.scene === p.scenes[sc].id).map(c => c.on)), lastCaption = sc => Math.max(...caps.filter(c => c.scene === p.scenes[sc].id).map(c => c.off));

  /* when each change happens */
  const LOOP_SHOWS = { whip: 0.6, cells: 0.55, hold: 0.71 };   /* how far through a loop's cover the first place starts to show (changes.js): a whip's streaks hide it until 0.6, a full sweep of bands shows its first edge at 0.558, and a hold's slower sweep at about 0.73. The whip is the loop's own change, beside a care line and after another whip too: after a voice's usual 0.38 s tail, the first place then shows as the last word ends. Under the bands it showed 0.06 s before, with the caption still up for 4 frames (2026-12-25 reviews). Only the two parts that draw vessels onto the lungs keep the bands, because a whip would pull their vessels apart */
  joins = [];
  const join = (a, b, B, loop) => {
    const sa = a.shots.at(-1), sb = b.shots[0], tight = !loop && !!sb.act.causeFirst && (!!sa.act.causeFirst || (sa.key !== sb.key && !!sa.key && !!sb.key)),   /* also when new limits come with a cause: the change sits between the two scenes' captions, so the whole cause is up before its first caption */ hold = tight || (sa.key !== sb.key && !!sa.key && !!sb.key), calm = a.calm || b.calm, early = loop ? 0 : sb.act.causeFirst ? 0.5 : clamp(sb.pause - 0.12, 0, sb.part === "advice" ? 0.36 : 0.22);   // a cause or sign is fully bright before its scene's first caption
    const quick = !loop && (sa.fore || sb.fore) && sa.key === sb.key, len = quick ? 0.5 : hold ? (wide ? 1.8 : 1.3)   /* in the wide frame a sweep that covers the whole frame has further to go: over 1.3 s its edge passed 150 px in a frame, more than the pop scan can follow, and one column too many read as a jump (2026-12-15, a long render at 95.17 s) */ : loop ? 0.9 : calm ? (sa.act.causeFirst && sb.part === "advice" ? 0.85 : 1) : wide ? 0.95 : 0.82, end = quick ? B + 0.16 : loop ? B - 0.04 : B + 0.3 - early, j = { a, b, B, loop, hold, calm, swap: sa.rkey !== sb.rkey, t0: end - len, t1: end, tight, quick, dir: R() < 0.5 ? 1 : -1, seed: Math.floor(R() * 1e6), medicine: a.medicine || b.medicine, steady: a.steady || b.steady };
    /* a cause leaves with its scene's last word, and only then does the next place come in. When another cause follows, the frame is covered while they swap */
    if (tight) { const out = lastCaption(sa.scene), on = firstCaption(sb.scene), mid = out + (on - out) * 0.4;   /* a little nearer the old words than the new: the cause is whole before its first caption */ j.fade = clamp(mid - out, 0.06, 0.18); j.t0 = mid - len / 2; j.t1 = mid + len / 2; j.mid = mid; } else if (!loop && sa.act.causeFirst) { j.t0 = Math.max(j.t0, lastCaption(sa.scene) + 0.12); j.t1 = j.t0 + len; }
    if (loop && hold) { const out = lastCaption(sa.scene) + 0.06; if (out < j.t0) { j.t0 = out; j.t1 = out + len; } }   // the rest of the video then shows the first place, with its limits
    { const pj = joins.at(-1); if (!loop && !hold && pj && !pj.loop && j.t0 < pj.t1 && j.t1 - pj.t1 >= 0.6) j.t0 = pj.t1; }   /* never a hold change: its sweep and its limit notes are timed from its full length, and a shorter one sweeps faster than the pop scan follows (2026-12-16 review; a Short's 1.3 s hold became 1.11 s) */   /* a change starts when the one before it has ended. A calm change takes 1 s and ends before its shot; after a shot of 1.25 s it began 0.25 s before the last change was over, and when that one ended the picture cut into the middle of the next (2026-12-15, a Short render at 22.95 s, 104 patches). It is now the shorter change that is left, never under 0.6 s */
    if (j.swap) { if (hold) { j.oldNote = j.t0 + len / 2 - 0.17; j.newNote = j.oldNote + 0.15; if (tight) { j.fout = j.fin = 0.125; j.newNote = Math.max(lastWordBefore(sb.scene) + 0.04, j.mid - 0.18); j.oldNote = j.newNote - j.fout; j.causeAt = j.newNote + j.fin; } }   /* before a cause, the new limits are up as soon as the old words end: the new place shows early in this change */ else if (sb.key && sa.rows.length) { j.oldNote = j.t0 - 0.25; j.newNote = j.t0 - 0.11; j.fout = 0.13; j.fin = 0.13; j.labels = true; }   /* a box of labels gives way to new limits quickly, just before the change; its place's words leave first */
      else if (sb.key) j.newNote = j.t0 - 0.19; else if (sa.key) { j.oldNote = j.t1 + 0.02; if (sb.rows.length) j.newNote = j.t1 + 0.18; } else { if (sa.rows.length) j.oldNote = j.t0 - 0.02; if (sb.rows.length) j.newNote = sb.act.scaleNote ? j.t0 + (sa.rows.length ? 0.14 : 0.02) : j.t1 - 0.12; }   /* a scale note comes with its close-up's first frame */   /* a box of labels comes with its own place, as the change ends */ }   /* a box of labels only (no limits) may change while the places do */   // the old limits leave with the last sliver of their place, never over the next one
    if (loop && !hold && j.swap && sb.key && !sa.key && !sa.rows.length && !sa.act.scaleNote && j.newNote !== undefined && K.coverFits({ ...j, loop: false, calm: false, medicine: false, quick: false }, "whip")) {   /* only a last place with no note of its own (a label box or scale note there is timed from the cover's start), and only under the whip the loop then gets below: the bands would sweep too fast for the pop scan when shortened */ const at = Math.max(...caps.map(c => c.words.at(-1).end)) + 0.02, full = at + 0.13 + 0.01, last = (p.N - 1) / 60, short = Math.min(len, 2 * (last - full));   /* 0.13 s is the quickest fade the pop check lets a note make. Either cover starts to draw the first place half way through, so the note is full by then */ if (j.newNote < at && short >= 0.36) { if (short < len) { j.t1 = last; j.t0 = last - short; }   /* the cover may then end on the last frame itself */ j.newNote = at; j.fin = 0.13; j.capOff = at; } }   /* a loop from a place with no limits back to the first place's limits: they credit the first claim, so they never show while the last line is still spoken or captioned (2026-12-27, a Short stopped at the follow-up check: the label came 0.7 s before the last word ended). They come as the last word ends, and the cover is shortened so the first place is drawn only when they are fully up. With under about 0.35 s after the last word there is no room for that, and the timing stays as it was */
    if (!loop && !tight && j.swap && (sb.key || sb.act.scaleNote) && j.newNote !== undefined && sa.scene !== sb.scene) { const late = Math.min(Math.max(lastWordBefore(sb.scene) + 0.04, lastCaptionBefore(sb.scene)) - j.newNote, Math.max(0, b.t1 - 0.9 - j.t1)); if (late > 0) { j.t0 += late; j.t1 += late; j.newNote += late; if (j.oldNote !== undefined) j.oldNote += late; j.shift = late; } }   // new limits never come while any earlier scene is still being said (a short scene may have no shot of its own): the change waits for the last word and caption before them, but never into the next change (plan.mjs keeps such shots long enough)
    return j;
  };
  visits.forEach((v, i) => { if (i) joins.push(join(visits[i - 1], v, v.t0, false)); }); if (p.loop) { const j = join(visits.at(-1), visits[0], p.T, true); joins.push(j); }   /* a loop back to the opening never shows the first place inside the last one, or under the last line's caption: a magnifying glass grew a pancreas out of a brain while the caption still said "brain" (2026-12-25, a Short stopped by the trust check). Its change is always a cover that fills the frame, and the last caption leaves as the first place starts to show (below, where the kinds are chosen) */
  joins.forEach((j, n) => { const k = joins[n + 1], over = j.shift && k ? j.t1 - (k.t0 - 0.1) : 0; if (over > 0) { const d = Math.min(over, j.shift); j.t0 -= d; j.t1 -= d; j.newNote -= d; if (j.oldNote !== undefined) j.oldNote -= d; } });   /* a change that waited for its limits never runs into the next one (plan.mjs keeps such shots long enough) */
  for (const j of joins) j.spoken = !!j.labels || [...j.a.shots, ...j.b.shots].some(s => SPOKEN.has(s.part));
  visits.forEach((v, i) => {
    v.from = i ? joins[i - 1] : null; v.to = joins[i] || null;
    v.shots.forEach((s, n) => {
      const first = n === 0, last = n === v.shots.length - 1;
      s.show = first ? (v.from ? v.from.t1 - 0.06 : -9) : s.t0 - 0.02; s.full = first ? (v.from ? v.from.t1 : 0) : s.t0 + 0.28;
      s.hide = last ? (v.to ? (s.part === "advice" ? v.to.t0 + (v.to.loop ? Math.min(0.36, 0.6 * (v.to.t1 - v.to.t0) - 0.18)   /* under a shortened loop cover the advice still leaves before the first place shows; 0.36 s at the usual 0.9 s */ : 0.2) : v.to.t0 - (v.to.labels ? 0.55 : v.to.spoken ? 0.2 : 0.02)) : p.T + 9) : s.t1 - 0.22; if (s.act.causeFirst && last && v.to) s.hide = Math.max(s.hide, lastCaption(s.scene)); s.fade = last && v.to?.tight ? v.to.fade : 0.18; s.gone = s.hide + s.fade; if (first && v.from?.tight) { s.show = Math.max(v.from.mid, v.from.causeAt ?? -9); s.quick = v.from.fade; }   // a cause never shows before its limits are fully up
    });
    if (v.shots.some(s => s.fore)) { const h = shots[0]; h.hide = Math.max(h.hide, v.t1 - 0.6); h.gone = h.hide + h.fade; }   // the hook title stays up through the quick shots
    const before = visits[i - 1]?.shots.at(-1); if (before?.act.causeFirst && !v.from.tight) v.shots[0].show = Math.max(v.shots[0].show, before.gone + 0.02);
    const near = [v, visits[i - 1] || (p.loop && visits.at(-1)), visits[i + 1] || (p.loop && visits[0])].filter(Boolean).flatMap(q => q.shots).filter(s => s.note).map(s => s.note.y - s.note.h / 2 - (wide ? 22 : 26));
    v.bottom = Math.min(wide ? 900 : 1386, ...near);       // neighbours' limits keep their space too
  });

  /* each visit's composition: the least used one that fits, never the one just before it */
  const used = new Map(), seen = new Map(), bump = (m, k) => m.set(k, (m.get(k) || 0) + 1); let prev = null;
  /* a Short that ends in the place it began ends in the same room: the same things, on the same sides, with the same view (2026-12-26: a desk whose books changed at the loop was refused twice). Words that pin their own view still rule. This covers the rooms (worlds-places.js), whose things depend only on what v.room lists; a study or tissue place also follows its own shots (topic, organ, clear) */
  const optsOf = v => Object.assign({}, ...v.shots.map(s => (s.act.opts ? s.act.opts(s) : {}))), home = !!p.loop && visits.length > 1 && visits.at(-1).name === visits[0].name, homeBare = home && [visits[0], visits.at(-1)].some(v => optsOf(v).bare), sideOf = l => (l.hx > 0 ? -1 : 1);   // a place puts its things by the side its subject stands on
  for (const v of visits) {
    if (v.shots[0].fore) v.reserve = visits[0].hookH;   // a quick shot keeps the hook title's space clear
    const acts = v.shots.map(s => s.act), room = ROOM_LAYOUTS[v.name]?.[wide ? 1 : 0], allow = v.shots[0].fore ? [visits[0].layout] : [...acts.map(a => a.layouts), room].filter(Boolean).reduce((a, b) => a.filter(x => b.includes(x)), LAYOUTS(wide)), pinned = v.shots.map(s => s.view).filter(x => x !== undefined), view = pinned.length ? (v.name === "cell-surface" && new Set(pinned).size > 1 ? 0 /* its shots name different kinds of receptor: the plain one */ : Math.min(...pinned)) : acts.find(a => a.view !== undefined)?.view /* the words' own layout first (plan.mjs, placeView); shots that share a place and differ take the first layout */, nth = seen.get(v.name) || 0, same = home && v === visits.at(-1), start = (p.seed >>> 3) + K.hash(v.name);
    const every = allow.map(k => layout(v, k, wide)).flatMap((q, n) => (view === undefined ? same ? [visits[0].view] : (v.name === "drifting-cells" && !GROUND.has(v.shots[0].part) ? [0, 1, 2] : [0, 1]) : [view]).map(w => ({ q, w, sig: `${v.name}|${w}|${q.kind}`, cost: (q.ok ? 0 : 1000) + 30 * (used.get(`${v.name}|${w}|${q.kind}`) || 0) + 9 * (used.get(`${v.name}|${w}`) || 0) + (prev === q.kind ? 7 : 0) + 2 * (used.get(q.kind) || 0) / Math.max(1, v.i) * 3 + ((start + n * 5 + w * 3 + nth) % 7) * 0.6 + (!v.i ? (w !== 0 ? 60 : 0) + (430 - q.lay.hr) / 4 : 0) + (q.lay.hr < 260 ? (260 - q.lay.hr) / 12 : 0) })));
    if (same) for (const x of every) if (x.sig === visits[0].sig) x.cost -= 30;   // the opening's own composition is welcome back here
    const fit = every.filter(x => x.q.ok), pool = fit.length ? fit : every, mine = same ? pool.filter(x => sideOf(x.q.lay) === sideOf(visits[0].lay)) : pool, options = mine.length ? mine : pool;   // words that fit come first: a layout on the other side that fits beats one on the same side that does not
    const pick = options.sort((a, b) => a.cost - b.cost)[0], { q } = pick; Object.assign(v, { lay: q.lay, R: q.R, footY: q.footY, layout: q.kind, view: pick.w, mix: variant, sig: pick.sig, fits: q.ok && v.shots.every(s => s.rows.length <= (wide ? 3 : 4)) });
    if (!v.i) v.hookH = Math.max(0, ...q.sets.map(x => x.st.h));
    for (const k of [pick.sig, `${v.name}|${pick.w}`, q.kind]) bump(used, k); bump(seen, v.name); prev = q.kind;
    v.shots.forEach((s, n) => { s.blocks = q.sets[n].blocks; if (SPOKEN.has(s.part)) for (const b of s.blocks) b.tight = true; });
    const organOf = x => x.shots.some(q => (p.organs || []).includes(q.hero) || (p.organs || []).includes(p.shots[q.i].props?.end));   /* a visit whose subject is an organ */
    v.seed = seedOf(same ? 0 : v.i) % 9973; const so = { seed: v.seed, view: v.view, mix: v.mix, lay: v.lay, since: v.t0, topic: v.shots.some(s => (p.organs || []).includes(s.hero) || (p.organs || []).includes(p.shots[s.i].props?.end) || ["reaction", "oxygen-in"].includes(s.part)) ? null : p.backdrop,   /* burning happens in working cells, not where fat is stored: never among fat cells */ organ: organOf(v), organNear: [visits[v.i - 1] || (p.loop && visits.at(-1)), visits[v.i + 1] || (p.loop && visits[0])].some(x => x && x !== v && organOf(x)), track: v.shots.some(s => s.act.track), empty: !v.hero && !GROUND.has(v.shots[0].part), ...optsOf(v), ...(homeBare && (same || !v.i) ? { bare: true } : {}) }; v.scene = K.makeScene(v.name, so); v.room = [so.seed, so.view, so.mix, sideOf(so.lay), !!so.bare].join("|");   // what a place reads to choose and put its things
    v.rest = v.scene.rest ?? v.R.y1; for (const s of v.shots) if (s.act.panels) v.scene.layers.push(...s.act.panels(v));
    v.extra = v.shots.flatMap(s => (s.act.build ? s.act.build(v, s).map(l => (s.act.scaleNote && l.draw ? { ...l, draw: (t, ...r) => { const was = K.molFade; K.molFade = Math.min(pr(t, (s.visit.from?.newNote ?? s.full - 0.4) + 0.16, 0.12), 1 - pr(t, s.hide + (s.fade ?? 0.18), 0.12)); try { return l.draw(t, ...r); } finally { K.molFade = was; } } } : l)) : []));   /* molecules leave with their shot's words, before their scale note does */ if (v.hero) v.extra.push(heroLayer(v));
  }
  shots.forEach(timeWords); visits.forEach(moveCamera);

  /* choose the changes: one that fits, and not one that was just used */
  const past = [], count = new Map(), RING = ["carry", "out", "cell-carries", "tissue-opens", "glass-carries"], GENTLE = ["cell-carries", "tissue-opens", "glass-carries"], MEDS = ["cell-carries", "glass-carries"];   /* rings and irises, and full-frame covers: a slide, rise, whip, skin or page put a panel edge or seam inside the frame, and a dissolve ghosted. A cover never shows two places at once */ let nth = 0, lastKind = null, lastFam = null;
  const fam = n => (K.COVERS.includes(n) ? "cover" : "ring");   /* 2026-12-21, the owner: "why are the transitions repetitive?". Every change read as a circle wipe: a plain change now takes turns between a ring or iris and a full-frame cover (stripes, zoom-through, whip), when a cover fits it */
  for (const j of joins) {
    const sa = j.a.shots.at(-1), advShort = sa.part === "advice" && (j.loop ? j.t0 - sa.show < 3.8 : j.t0 + 0.2 - (sa.act.texts[0]?.t ?? sa.t0) < 4.8);
    const limit = Math.ceil(0.4 * joins.filter(q => !q.hold).length), fresh = l => l.filter(n => n !== lastKind && (count.get(n) || 0) < limit), pick = (cands, extra = []) => { const pool = [fresh(cands), fresh([...cands, ...extra]), cands.filter(n => n !== lastKind), cands].find(l => l.length); return pool.map((n, i) => ({ n, s: (count.get(n) || 0) * 10 + ((p.seed + nth + i) % pool.length) })).sort((a, b) => a.s - b.s)[0].n; };   // the least used so far, never the last one again: no kind takes over
    if (j.hold) j.kind = "cells";   // plain bands cover the whole frame while the limits change
    else { const solo = v => v.hero === "figure";   /* a person is never a doorway: going into one or out of one grew the next place over the face (2026-12-21 demo) */ j.kind = j.loop ? (K.coverFits({ ...j, loop: false, calm: false, medicine: false, quick: false }, "whip") ? "whip" : "cells") : advShort ? "cells" : !j.calm && !j.medicine && j.a.scene.door?.prefer && lastKind !== "carry" && !solo(j.a) ? "carry" : j.medicine ? pick(MEDS, ["tissue-opens"]) : j.calm ? pick(GENTLE) : (() => { const rings = RING.filter(n => !(n === "carry" && solo(j.a)) && !(n === "out" && solo(j.b))).filter(K.W < K.H ? n => n === "out" ? j.b.heroC : n !== "carry" || j.a.heroC : n => n !== "out" || j.b.heroC || j.b.scene.door), covers = K.COVERS.filter(n => K.coverFits(j, n));
      if (wide && !j.quick && !j.steady && !j.spoken) {
        // Prefer a real route through a visible object or a camera sweep. Keep
        // the existing eligibility, alternation and repetition limits.
        const routes = rings.filter(n => n === "carry" ? j.a.heroC || j.a.scene.door : n === "out"),
          travel = covers.filter(n => n !== "stripes"),
          first = lastFam === "ring" ? travel : routes, other = lastFam === "ring" ? routes : travel;
        if (fresh(first).length) return pick(first);
        if (fresh(other).length) return pick(other);
      }
      return lastFam === "cover" || !covers.length ? pick(rings, covers) : pick(covers, rings); })();   /* in the tall frame only (the wide frame keeps its own doors: 5b40a34e), a way in or out goes through a subject, near the middle of the frame. Through a place's own small door, often near the top, the camera both crossed the frame and magnified it: a bed went by at about 500 px a frame, a ledge at 250 and a window sill at 150, and the pop scan can follow 120 (2026-12-15, four Short renders refused with 7 to 29 patches flashing) */   /* the opening question's door only carries a plain change; medicine changes borrow the third gentle kind when two would pass 40% */ j.full = j.kind === "cells"; nth++; lastKind = j.kind; lastFam = fam(j.kind); }   // after a short advice line, cells cover the frame so the line stays fully bright; beside breathing, warnings and advice, a gentle opening; the rest, a ring or iris carried by one object
    if (j.loop) { const c = caps.at(-1); c.off = Math.min(c.off, Math.max(c.words.at(-1).end + 0.02, j.t0 + LOOP_SHOWS[j.hold ? "hold" : j.kind] * (j.t1 - j.t0))); if (j.capOff !== undefined) c.off = Math.min(c.off, j.capOff); }   // the last caption never stays over the first place
    if (!j.hold) { past.push(j.kind); bump(count, j.kind); } j.topic = null;   /* no change draws a crowd of cells any more (changes.js: the cells cover is plain bands), so none says which cells it shows */ const own = q => (K.BODY.has(q.name) ? q.scene.door?.col : null), PASS = ["#2f9fa8", "#7f74e0", "#e0708f", "#3f8fd0", "#e89a4f"], k = j.seed % 5; j.cols = [own(j.a) || PASS[k], own(j.b) || PASS[(k + 2) % 5]]; if (K.CHANGES[j.kind].up) j.dir = -1;
  }

  /* after an "out" change, the new place's first move waits for the change to end: the change's own pull-back and a move already under way met in a one-pixel bounce at 60 fps */
  for (const j of joins) if (j.kind === "out" && !j.loop) { const b0 = j.b.beats.find(b => !b.cut && b.t < j.t1 && b.t >= j.t1 - 0.6); if (b0) { const next = j.b.beats[j.b.beats.indexOf(b0) + 1]; b0.t = Math.max(b0.t, Math.min(j.t1 - 0.05, next ? next.t - 0.05 : Infinity)); } }   // never past the next beat (2026-12-16 review)
  notes = [];                                              // one box per run of visits with the same limits
  visits.forEach((v, i) => { const s = v.shots[0]; if (!s.rows.length) return; const last = notes.at(-1); if (last && last.end === i - 1 && !joins[i - 1].swap) last.end = i; else notes.push({ start: i, end: i, rows: s.rows, box: s.note, sh: s.i }); });
  for (const n of notes) { n.in = n.start ? joins[n.start - 1].newNote : -9; n.fin = n.start ? joins[n.start - 1].fin : undefined; const j = joins[n.end]; if (j && j.swap) n.fout = j.fout; n.out = j && j.swap ? j.oldNote : 1e9; }
  if (p.loop && joins.at(-1).newNote !== undefined) { const fin = joins.at(-1).fin || 0.16; notes.push({ rows: shots[0].rows, box: shots[0].note, in: Math.min(joins.at(-1).newNote, (p.N - 1) / 60 - fin - 0.001), fin: joins.at(-1).fin, out: 1e9, sh: 0, loop: true, key: notes.find(n => n.start === 0)?.in }); }   /* the loop's limits are the first frame's own, fully up by the last frame: the same box, words and name, so the last frame meets the first by construction (2026-12-15). They were read at the start, so they need no reading time of their own */
  /* a scale note needs its reading time too. When a box that holds only a scale note (no limits) leaves before it can be read, it stays over the next place as well, if that place is plain: no limits or labels of its own, not the advice, not a warning's cause, and not the video's last place. Whole places only, and later ones only: a place before it would show the note with no molecule yet, and frame 0 never carries it. Nothing changes for a video whose scale notes could already be read (2026-12-28 S23: a 1.3 s molecule close-up after a place with limits had its note fully bright for 0.53 s) */
  if (keep.size < 9) for (const n of notes) { if (n.loop || n.in === undefined || shots[n.sh].key || !visits.slice(n.start, n.end + 1).some(v => v.shots.some(q => q.act.scaleNote))) continue;
    const next = visits[n.end + 1], bright = n.out - (Math.max(n.in, 0) + (n.fin ?? 0.16)), plainPlace = next && n.end + 1 < visits.length - 1 && next.shots.every(q => !q.key && !q.act.foot && q.part !== "advice" && !q.act.causeFirst && !keep.has(q.i));
    if (bright < K.NOTE_READ - 0.07 && plainPlace)   /* the frame check measures about 0.05 s more than this and allows 0.02 s: a note it passes is never moved */ return K.setup(p, new Set([...keep, ...next.shots.map(q => q.i)])); }
  if (!K.ctx.dry) dark = null;
  return { shots: shots.map(s => ({ id: s.id, part: s.part, world: s.world, move: s.move || null, fore: s.fore, visit: s.visit.i, t0: s.t0, t1: s.t1, show: s.show, full: s.full, hide: s.hide, gone: s.gone, fits: s.visit.fits, calm: s.calm, events: s.events })),
    look: { mixes: Object.fromEntries(visits.map(v => [v.name, v.mix])), font: "Montserrat", captions: "white capitals, the spoken word in yellow, a dark outline and a soft shadow" }, visits: visits.map(v => ({ name: v.name, room: v.room, view: v.view, mix: v.mix, layout: v.layout, sig: v.sig, t0: v.t0, t1: v.t1, shots: v.shots.map(s => s.i), beats: v.beats.map(b => b.t) })), joins: joins.map(j => ({ B: j.B, t0: j.t0, t1: j.t1, loop: j.loop, swap: j.swap, hold: j.hold, kind: j.kind, calm: !!j.calm, medicine: !!j.medicine, quick: !!j.quick, ...(wide ? { dir: j.dir, steady: !!j.steady, spoken: !!j.spoken } : {}), a: j.a.i, b: j.b.i })) };
};

/* words arrive as they are said, or up to 0.9 s early if they need longer to read */
function timeWords(s) {
  for (const b of [...s.blocks].reverse()) { const n = b.next && s.blocks.find(q => q.id === b.next); b.from = !s.i && b.k === "title" && b === s.blocks[0] ? -2 : s.when(b, 0.9, n ? n.from - 0.19 : undefined); }
  /* the cause or sign comes first, and the action also leaves first */
  const cause = s.blocks.find(b => b.cause); if (cause) { cause.from = s.i ? s.show : -2; cause.rise = s.quick || 0.16; for (const b of s.blocks) if (b.after) { b.from = Math.max(b.from, cause.from + 0.34); b.until = s.hide - 0.2; } s.wake = cause.from + 0.34; }
  const first = Math.min(...s.blocks.map(b => b.from)); if (!cause && s.i && s.blocks.length && first - s.show < 0.9) for (const b of s.blocks) if (b.from === first) b.from = s.show;   // a place doesn't wait long for its first words
  const prev = shots[s.i - 1]; if (prev && !s.act.causeFirst) for (const b of s.blocks) b.from = Math.max(b.from, prev.gone + 0.02);   // no ghost text: the words before are fully gone first
  for (const b of s.blocks) if (b.next) { const n = s.blocks.find(q => q.id === b.next); n.from = Math.max(n.from, Math.min(n.from + 0.5, b.from + reads(b.text) + 0.12)); }   // the next words wait a moment if these still need it
  for (const b of s.blocks) if (b.next) b.until = s.blocks.find(q => q.id === b.next).from - 0.19;
  /* the advice, when the last line shares its shot: fully bright for 3.5 s and more, then it leaves, so the last line's picture can fill the frame */
  const line = plan.scenes.at(-1); if (s === shots.at(-1) && s.part === "advice" && s.scene !== plan.scenes.length - 1 && Math.max(...s.blocks.map(b => b.from + 4.0)) < line.end - 1.2) { for (const b of s.blocks) b.until = Math.max(b.from + 4.0, line.start - 0.1); s.visit.open = Math.max(...s.blocks.map(b => b.until)) + 0.2; }
  // When staggered letters would cost reading time, bring the entire phrase in together.
  if (!cause) for (const b of s.blocks) {
    const room = Math.min(b.until ?? Infinity, s.hide, plan.T) - b.from;
    const need = s.part === "advice" ? 3.5 : Math.min(5, Math.max(1, 0.15 + 0.23 * words(b.text)));
    if (room < need + 0.3 + STEP * words(b.text)) {
      b.quick = true;
      b.rise = clamp(room - need - 0.02, 0.125, 0.26);
    }
  }
  const ev = s.act.events.map(e => ({ ...e, t: Math.max(e.t, s.i ? s.t0 : 0) })).filter(e => e.t < s.hide);
  s.events = [...ev, ...(s.peak === null ? [] : [{ t: s.peak, kind: "peak", weight: 1 }])].map(e => ({ ...e, shot: s.i })).sort((a, b) => a.t - b.t);
}

/* ---------- camera: each visit has its own chain of framings. Moves start on events, and no more than about 2.2 s apart */
/* ---------- the camera. Each shot has one named move from the catalogue's 'cameras', done quickly (never a slow push-in or zoom).
 * Then it reframes on the shot's events, crisply, at least every 1.7 s in a Short and 2.3 s in a long video.
 * A move: [zoom at its start, zoom after it, sideways, then up and down, at its start and after it, roll at its start and after it, seconds] */
const MOVES = {
  "dolly-in": [1, 1.22, 0, 0, 0, 0, 0, 0, 1.1], "fast-push": [1, 1.3, 0, 0, 0, 0, 0, 0, 0.5], "dolly-out": [1.24, 0.98, 0, 0, 0, 0, 0, 0, 1.2],
  crane: [1.1, 0.98, 0, 0, 110, -30, 0, 0, 1.3], "tilt-reveal": [1.02, 1, 0, 0, -190, 0, 0, 0, 1.2], pedestal: [1.03, 1.03, 0, 0, 100, -40, 0, 0, 1.2],
  truck: [1.05, 1.05, -130, 90, 0, 0, 0, 0, 1.3], "whip-pan": [1.03, 1.03, 560, 0, 0, 0, 0, 0, 0.42], orbit: [1.12, 1.2, 120, -80, 0, 0, 0.03, -0.02, 1.4],
  "rack-focus": [1.16, 1.18, 0, 0, 0, 0, 0, 0, 1.1], "handheld-drift": [1.17, 1.17, 0, 0, 0, 0, 0, 0, 0.6], "static-locked": [1.1, 1.1, 0, 0, 0, 0, 0, 0, 0.6],
};
const REWARD = 0.85, ZOOMS = new Set(["dolly-in", "fast-push", "dolly-out", "crane", "orbit"]), ACCENTS = [[0.12, -90, 14], [-0.08, 90, -12], [0.11, -40, 20], [-0.09, 70, -16]];   // each beat is clearly different from the one before, and they never add up into a drift
K.MOVES = MOVES;
function moveCamera(v) {
  const short = !K.wide(), gap = short ? 1.25 : 2.0, end = (v.to ? v.to.t0 : plan.T) - 0.35, hold = v.shots.some(s => SPOKEN.has(s.part)), steady = v.steady || v.hero === "lungs" || v.medicine;
  const B = bounds(v), cap = v.heroC ? Math.min((B[2] - B[0]) / 2 / v.heroC[2], (B[3] - B[1]) / 2 / v.heroC[2]) - 0.12 : 9;   // with a large subject, moves stop short of the frame's edge, leaving room for the beats
  const pose = (m, at) => { const z = steady ? 0 : hold ? 0.3 : 1, k = Math.min(cap, 1 + (m[at ? 1 : 0] - 1) * z); return [k, m[at ? 3 : 2] * (hold ? 0.6 : 1), m[at ? 5 : 4] * (hold ? 0.15 : 1), m[at ? 7 : 6]]; };   // builds with words inside barely move up or down
  const first = MOVES[v.shots[0].move || "dolly-in"]; v.start = pose(first, 0); v.beats = [];
  v.shots.forEach((s, n) => {
    const m = MOVES[s.move || "dolly-in"], begin = n ? s.t0 - 0.05 : v.from ? v.from.t1 - Math.min(0.3, (v.from.t1 - v.from.t0) * 0.6) : 0, stop = n < v.shots.length - 1 ? v.shots[n + 1].t0 - 0.05 : end, to = pose(m, 1);
    // Long-form stays on the same track inside one place. Interpolate from the live
    // framing to the next target instead of a one-frame reset to the lens preset.
    if (short && n && !v.hero) v.beats.push({ t: begin - 0.01, f: pose(m, 0), d: 0.01, cut: true });            // a new move starts from its own first framing, inside the same place. A subject that stays never jumps: its new move starts from where it is
    v.beats.push({ t: begin, f: to, d: m[8] }); if (s.move === "static-locked") return;
    /* beats spread evenly up to the next change (the next shot, or the next scene change), each on an event when one is near */
    const last = begin + Math.min(m[8], 0.6), until = n < v.shots.length - 1 ? v.shots[n + 1].t0 : v.to ? v.to.B : plan.T, room = (v.to ? v.to.t0 : plan.T - 0.3) - 0.15, cut = until > room, span = (cut ? room : until) - last, count = span < 0.5 ? 0 : Math.max(0, Math.ceil(span / gap) - (cut ? 0 : 1));   // a quick shot too short for a clear beat gets none
    for (let i = 1; i <= count; i++) { const even = last + span * i / (cut ? count : count + 1), near = s.events.map(e => e.t).find(t => Math.abs(t - even) < 0.3 && t > last + 0.5 && t <= room), at = near ?? even, a = ACCENTS[(i + s.i) % 4], z = steady ? 0 : s.calm ? 0.8 : hold ? 0.3 : 1,   /* calm shots: gentler beats, under 10%, never the 12% ones */ w = hold ? 0.6 : 1; v.beats.push({ t: at, f: [to[0] + a[0] * z, to[1] + (hold ? (i % 2 ? 46 : -46) : a[1] * w), to[2] + a[2] * (hold ? 0 : 1), to[3]], d: Math.max(0.45, Math.min(0.75, span / (count + 1) * 0.8)) }); }
  });
  const last = shots.at(-1), line = plan.scenes.at(-1), own = v.shots.includes(last) && v.heroC && !steady;
  if (own) {                                               // one clear reframe as the last line starts: the subject then fills most of the frame's short side
    const t = v.open ?? Math.max(line.start - 0.6, (v.from ? v.from.t1 : 0) + 0.2), B2 = bounds(v, 1e9), room = Math.min((B2[2] - B2[0]) / 2 / v.heroC[2], (B2[3] - B2[1]) / 2 / v.heroC[2]), k = Math.min((v.open === undefined ? cap + 0.12 : room) - 0.12, REWARD * Math.min(K.W, K.H) / (2 * v.heroC[2])), at = v.beats.filter(b => b.t <= t).at(-1)?.f || v.start;
    const after = v.beats.filter(b => b.t > t).map((b, i) => ({ ...b, f: [k + (i % 2 ? 0 : -0.12), b.f[1] * 0.3, b.f[2] * 0.3, b.f[3]] }));   // later beats keep the closer framing, and still breathe in and out a little
    v.beats = [...v.beats.filter(b => b.t <= t), { t, f: [Math.max(k, at[0]), at[1] * 0.3, at[2] * 0.3, at[3]], d: 0.8 }, ...after]; last.reward = v.rewardT = t;
  }
  for (const s of v.shots) s.moves = v.beats.filter(b => !b.cut && b.t >= s.t0 - 0.4 && b.t < s.t1).map(b => b.t);
}
/* where the main subject may be, from the frame's middle: [left, top, right, bottom]. The bottom is the top of the captions */
const bounds = (v, t = -1e9) => [Math.max(-K.W / 2 + 14, v.R.x0 - 40), Math.max(-K.H / 2 + 14, lerp(v.R.y0, (K.W > K.H ? 122 : 210) - K.H / 2, v.open === undefined ? 0 : sm((t - v.open) / 0.8)) - 30), Math.min(K.W / 2 - 14, v.R.x1 + 40), Math.min(K.H / 2 - 14, v.R.y1 + 24)];   // the picture's own space in the layout, so it never goes under words or captions
function camera(v, t) {
  const own = v.shots.find(s => s.act.cam), { hx, hy } = v.lay, go = v.shots.reduce((s, q) => s + (q.act.go ? q.act.go(t) : 0), 0);
  if (own) { own.camAt ||= own.act.cam(v); const c = own.camAt(t); return { ...c, go: 0 }; }
  let [k, dx, dy, r] = v.start, far = 0;
  for (const b of v.beats) { if (t < b.t) break; const q = b.cut ? 1 : sm((t - b.t) / b.d); k = lerp(k, b.f[0], q); dx = lerp(dx, b.f[1], q); dy = lerp(dy, b.f[2], q); r = lerp(r, b.f[3], q); far += b.cut ? 0 : 0.6 * q; }
  const s = v.shots.filter(q => q.t0 <= t + 0.05).at(-1) || v.shots[0];
  { const sway = Math.max(0, ...v.shots.map((q, n) => q.move !== "handheld-drift" ? 0 : (n ? sm((t - q.t0 + 0.05) / 0.5) : 1) * (n < v.shots.length - 1 ? sm((v.shots[n + 1].t0 - 0.05 - t) / 0.5) : 1)));   /* between two shots of one place the sway comes and goes over half a second. It used to start and stop with its shot, and beside another shot of the same place the picture jumped by up to 13 px in one frame (2026-12-15, a Short render at 20.05 s: two shots of one jug, 152 patches). At a place's first and last shot nothing changes: the scene change covers it */
    if (sway) { dx += sway * (9 * Math.sin(t * 2.3 + v.i) + 4 * Math.sin(t * 5.3)); dy += sway * (7 * Math.sin(t * 1.9 + 2) + 3 * Math.sin(t * 4.7)); r += sway * 0.004 * Math.sin(t * 1.4); }
    if (sway < 1 && s.move !== "static-locked") { dx += (1 - sway) * 3 * Math.sin(t * 0.6 + v.i); dy += (1 - sway) * 3 * Math.sin(t * 0.5 + v.i * 2); } }
  if (K.wide() && !v.heroC && s.move !== "static-locked") { dx += 6 * Math.cos(t * 0.9 + v.i); dy += 6 * Math.sin(t * 0.9 + v.i); }   /* a wide place with no subject: a slow circle, so the camera never rests. The two slow drifts above both pause at once now and then, and a quiet place then stood still for 0.5 s (2026-12-15, a long render: "landmark" at 38.08 s, 464.53 s and 506.05 s) */
  if (v.heroC) {                                           // the main subject stays in the frame and above the captions. A soft limit, so it never stops dead
    const [x0, y0, hr] = v.heroC, B = bounds(v, t), soft = (d, c, lo, hi) => { lo -= c; hi -= c; const mid = (lo + hi) / 2, half = (hi - lo) / 2; return mid + Math.max(half, 12) * Math.tanh((d - mid) / Math.max(half, 48)); };   /* one curve for any room: with a rule for no room and another for some, the subject jumped by up to 12 px in the frame its zoom reached the edge of its space (2026-12-15, a long render at 97.65 s, 133 patches) */
    k = Math.min(k, (B[2] - B[0]) / 2 / hr, (B[3] - B[1]) / 2 / hr); const cx = (x0 - v.lay.hx) * k + v.lay.hx, cy = (y0 - v.lay.hy) * k + v.lay.hy;
    dx = soft(dx, cx, B[0] + hr * k, B[2] - hr * k); dy = soft(dy, cy, B[1] + hr * k, B[3] - hr * k);
  }
  if (v.heroC && s.move !== "static-locked") { dx += 5 * Math.sin(t * 0.9 + v.i); dy += 4 * Math.sin(t * 0.7 + v.i * 2); }   // a subject that fills its space still drifts a little, so the picture never freezes
  if (v.rewardT !== undefined && t >= v.rewardT) { const e = sm((t - v.rewardT) / 0.8); dx += 10 * e * Math.sin(t * 1.3); dy += 8 * e * Math.sin(t * 1.1 + 1); }
  return { x: hx - (hx + dx) / k, y: hy - (hy + dy) / k, z: 1 - 1 / k, r, go: go + far * (v.scene.tunnel ? 0.8 : 0.5) };
}
/* rack focus is the camera's own move only (MOVES above). It once slid nine big, dim discs across the frame from near the lens; at a quarter size their blur was too small to read as out of focus, so they showed as hard see-through circles over the subject, its limits and the desk for about a second (2026-12-27, a Short stopped by two picture must-fixes). Nothing is drawn over the subject now */

/* ---------- the main object in a place. It answers each event with a small lift. Medicine never moves at all */
/* where a place's main subject stands, and its size: {x, y, r}. Parts that draw onto the subject (routes into the lungs) use this too, so they always meet it */
K.heroAt = v => {
  const art = K.ART[v.hero], inside = v.name === "organ-space", r0 = v.lay.hr * (v === visits.at(-1) ? (inside ? 1 : 0.97) : (inside ? 1 : STANDS[v.name] || 0.97)), reach = art.reach ?? Math.max(...art.hull.map(h => Math.hypot(h[0], h[1]) + h[2])) / 100, r = v === visits.at(-1) || v.i === 0 ? r0 : Math.min(r0, 0.25 * Math.min(K.W, K.H) / reach), low = Math.max(...art.hull.map(h => h[1] + h[2])) / 100, talk = v.hero === "talk";
  return { x: v.lay.hx, y: inside ? v.lay.hy : (talk && v.name === "consult" ? v.rest - r * 1.16 : v.rest - r * Math.min(1, low) * 0.98), r };
};
function heroLayer(v) {
  const art = K.ART[v.hero]; if (!art && !K.ctx.dry) throw new Error("unknown subject"); const { x, y, r } = K.heroAt(v), inside = v.name === "organ-space", talk = v.hero === "talk", fixed = art.medicine || v.steady;
  const mid = (Math.max(...art.hull.map(h => h[1] + h[2])) + Math.min(...art.hull.map(h => h[1] - h[2]))) / 2; v.heroC = [x, y + r * mid / 100, r * (art.tall ? (Math.max(...art.hull.map(h => h[1] + h[2])) - Math.min(...art.hull.map(h => h[1] - h[2]))) / 2 : Math.max(...art.hull.map(h => Math.hypot(h[0], h[1] - mid) + h[2]))) / 100 + (art.tall ? 57 : 30)];   /* a tall subject (a person) is framed by its height, not a circle round it, with a wider margin: it stands a little larger than before and stays smaller than a typical reward subject, which must be the largest picture after the hook (2026-12-21) */   // its middle and reach, for the camera
  /* a molecule as the subject shows only while its scale note does, as a molecule part does: after a place with limits the note can only come when those have left, and before limits it leaves just ahead of the change */
  const mol = (plan.molecules || []).includes(v.hero) && v.shots.some(q => q.act.scaleNote), noteIn = mol && v.from?.newNote > v.from.t1 ? v.from.newNote : undefined,   /* only a note that comes after the change has ended: any other is up before its place is */ noteOut = mol && v.to?.labels ? v.to.oldNote : undefined;
  return { Z: 1.1, logs: true, draw: t => { const was = K.molFade; if (mol) K.molFade = Math.min(was ?? 1, noteIn === undefined ? 1 : pr(t, noteIn + 0.16, 0.12), noteOut === undefined ? 1 : 1 - pr(t, noteOut - 0.16, 0.12)); try { return heroDraw(t); } finally { K.molFade = was; } } };
  function heroDraw(t) {
    let up = 0, tip = 0, grow = 0, side = 0; if (v.i === 0) { const e = 1 - sm((t + 0.1) / 1.4); side = 46 * e; tip += 0.07 * e; }   /* the hook's subject itself glides in from frame 0, and the loop's last frame meets it */
    const c = K.ctx, s = v.shots.filter(q => q.t0 <= t + 0.2).at(-1) || v.shots[0], walk = v.hero === "shoe" && s.acts?.some(w => w.startsWith("walk"));
    if (walk) { const ph = t * 0.9, f = ph - Math.floor(ph); up += r * 0.15 * Math.max(0, Math.sin(f * K.TAU)); tip += 0.15 * Math.sin(f * K.TAU + 1.2);   // a step, heel to toe
      if (!c.dry) for (let j = 0; j < 6; j++) { const age = f + j, n = Math.floor(ph) - j, a = 0.75 * K.clamp(age * 3) * K.clamp((6 - age) / 1.6); A(a, () => P.fill(P.oval(x - r * 0.35 - age * r * 0.42, v.rest + 14 + (n % 2 ? 10 : -10), r * 0.13, r * 0.05), C.mint)); } }
    if (!fixed) for (const q of v.shots) { if (!v.calm && !q.act.quiet) q.events.forEach((e, n) => { const b = K.hop(t, e.t, e.kind === "peak" ? 1.3 : 0.95), w = e.kind === "peak" ? 1.9 : 1; up += 26 * w * b; tip += (n % 2 ? 1 : -1) * 0.035 * w * b; grow += 0.03 * w * Math.max(0, b); }); if (q.act.lift) up += 30 * (pr(t, q.act.lift, 1.1) - pr(t, q.act.lift + 2.4, 1.2)); if (q.act.tilt) tip += 0.12 * (pr(t, q.act.tilt[0], 1.2) - pr(t, Math.min(q.act.tilt[1], q.hide - 1), 1)); }
    if (!c.dry) {
      if (!inside && !talk) A(0.45, () => P.fill(P.oval(x + 22, v.rest + 12, r * (0.74 - up / 900), 26), "#12061a"));
      if (art.medicine) { if (v.hero === "pen") P.form(P.poly([[x - r * 0.92, v.rest + 4], [x + r * 0.92, v.rest + 4], [x + r * 0.92, y - r * 0.28], [x + r * 0.8, y - r * 0.28]]), "#f2dcb8", "#a3794f", 16, [x - r, y - r, 2 * r, 2.4 * r]); else P.block(x - r * 0.95, v.rest - r * 0.16, r * 1.9, r * 0.2, 14, "#f2dcb8", "#a3794f", 10); }
      const ring = s.act.ring; if (ring !== undefined && t > ring) for (let i = 0; i < 3; i++) { const u = ((t - ring) * 0.28 + i / 3) % 1; A((0.5 + (s.act.lift ? 0.4 * pr(t, s.act.lift, 0.8) : 0)) * pr(t, ring, 0.6) * (1 - u) * Math.min(1, u * 6), () => { circ(x, y - r * 0.12, r * (0.5 + 0.75 * u)); c.lineWidth = 9; c.strokeStyle = C.mint; c.stroke(); }); }
    }
    const off = v.hero === "phone" && s.wake !== undefined ? 1 - Math.min(pr(t, s.wake, 0.5), 1 - pr(t, s.hide - 0.4, 0.35)) : 0; if (v.hero === "phone") K.log({ k: "call", id: "call", a: (1 - off) * K.alpha() }); K.phoneOff = off;
    const named = art.medicine ? Math.min(...v.shots.map(q => q.props.name?.t ?? 1e9)) : -1e9;   // a medicine is never shown before its name is said
    K.subject(v.hero, t, x + side, y - up, r * (art.medicine ? 0.84 : 1) * (1 + grow), { rot: tip, steady: fixed || v.calm && v.steady, id: "hero", scene: s.scene, a: art.medicine ? pr(t, named, 0.3) : 1, ...(s.act?.figure ? { ...s.act.figure, look: K.personLook(plan.seed) } : {}) }); K.phoneOff = 0;
    const q = v.shots.find(z => z.act.search !== undefined); if (q && !c.dry) { const u = sm((t - q.t0) / Math.max(1.4, q.t1 - q.t0 - 1)), k = r / 100, rows = q.act.search ? [-44, -27, -10, 7] : [-42, -25, -8, 9]; A(0.4, () => at(x, y - up, k, tip - 0.035, () => rows.forEach((yy, i) => { const w = clamp(u * 4 - i); if (w > 0) P.fill(P.rr(-50, yy - 5, 92 * w, 14, 6), C.hi); }))); }   // a marker pen moves along its lines
  }
}

/* ---------- drawing */
function place(v, t, move = {}, share = 1) {
  const c0 = camera(v, t), q = move.set, cam = q ? { ...q, go: c0.go } : { x: c0.x + (move.x || 0), y: c0.y + (move.y || 0), z: c0.z + (move.z || 0), r: c0.r, go: c0.go + (move.go || 0) }, part = K.part, cur = K.cur, s = v.shots.filter(z => z.t0 <= t + 1e-6).at(-1) || v.shots[0];
  K.part = share < 0.9999 ? share : undefined; K.cur = t < 0 ? "loop" : s.i;
  K.log({ k: "world", id: `w${v.i}`, name: v.name, topic: v.scene.o?.topic || null, cells: v.scene.cells ?? ["cell-surface", "fat"].includes(v.name), sig: v.sig, mix: v.mix, move: s.move || null, share, ga: K.alpha(), still: v.medicine, cam: [cam.x, cam.y, cam.z, cam.go] });
  K.ctx.save(); if (K.lens(cam, 1)) { const { hx, hy, hr } = v.lay; if (!v.shots.some(z => z.act.track)) K.log({ k: "focus", id: "focus", a: 1, ...K.box(hx - hr, hy - hr, 2 * hr, 2 * hr) }); } K.ctx.restore();
  for (const z of v.shots) if (z.act.state && z === s) K.log({ k: "state", id: "state", v: z.act.state(t) });
  K.placeTone = K.tone = v.scene.tone; K.world = K.lensNow = cam; const pw = K.placeWords; if (share >= 0.9999 && v.from && !v.from.loop) K.placeWords = Math.min(pw, pr(t, v.from.t1, 0.22));   /* words inside a new place arrive just after its change */
  const boxes = K.drawnBoxes; K.drawnBoxes = []; try { K.drawScene(v.scene, t, cam, v.extra); } finally { K.placeWords = pw; } K.drawnBoxes = boxes; K.part = part; K.cur = cur;
}
/* only the very corners are a little darker, like a lens. The scene fills the rest of the frame, right to the bottom */
function lensShade() {
  const c = K.ctx, W = K.W, H = K.H; if (c.dry) return;
  dark ||= P.still(W / 2, H / 2, () => { const ink = a => `rgba(3,12,26,${a})`; K.ctx.fillStyle = P.rad(0, 0, Math.min(W, H) * 0.62, Math.hypot(W, H) * 0.56, [[0, ink(0)], [1, ink(0.34)]]); K.ctx.fillRect(-W / 2, -H / 2, W, H); }, { res: 0.25, grain: 0 });
  c.save(); c.translate(W / 2, H / 2); P.put(dark); c.restore();
}
function drawNotes(t) {
  for (const n of notes) {
    const a = Math.min(pr(t, n.in, n.fin || 0.16), 1 - pr(t, n.out, n.fout || 0.14)); if (a <= 0.004) continue; const b = n.box;
    G(a, () => {
      rr(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 18); K.ctx.fillStyle = C.note; K.ctx.fill(); K.ctx.strokeStyle = "#2f6a78"; K.ctx.lineWidth = 2; K.ctx.stroke();
      const id = `limit${n.key ?? n.in}`, was = K.cur; if (n.loop) K.cur = "loop";
      try { n.rows.forEach((r, i) => K.text(r, b.x, b.y + (i - (n.rows.length - 1) / 2) * b.lh, b.size, C.off, { bg: C.note, role: "limit", id: `${id}#${i}`, group: id })); } finally { K.cur = was; }
      K.log({ k: "limits", id, a: K.alpha(), sh: n.sh, ...K.box(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h) });
    }, [b.x, b.y, b.w / 2 + 4, b.h / 2 + 4]);
  }
}
function drawWords(t) {
  const live = []; for (const s of shots) { const out = 1 - pr(t, s.hide, s.fade); if (t < s.show - 0.3 || out <= 0.004) continue; live.push([s, t, out]); }
  if (plan.loop && t > joins.at(-1).t1 - 0.26) { const a = pr(t, joins.at(-1).t1 - 0.22, 0.22); live.push([shots[0], t - K.T, a]); }
  for (const [s, tt, out] of live) for (const b of s.blocks) K.shadeBlock(b, tt, out, s.visit.scene.tone);   // all the shadows first, so none falls on other words
  K.sampleBlocks(live.flatMap(([s, tt, out]) => s.blocks.map(b => [b, out])), t);
  for (const [s, tt, out] of live) {
    K.cur = tt < 0 ? "loop" : s.i;
    for (const b of s.blocks) K.drawBlock(b, tt, out * (b.dimAt !== undefined ? 1 - 0.38 * pr(tt, b.dimAt, 0.4) : 1));
    if (false && s.act.foot) { const wide = K.W > K.H, size = wide ? 38 : 40, a = Math.min(out, pr(tt, Math.max(s.show, s.full - 0.12), 0.12)), x = wide ? 960 : 505, w = K.textW(s.act.foot, size); if (a > 0.004) A(a, () => { K.shadeBox(x, s.visit.footY, w * 1.4 + 60, 170, 0.9); K.text(s.act.foot, x, s.visit.footY, size, "#e3f1f4", { role: "foot", id: "foot", shadow: true }); }); }
    K.cur = null;
  }
}

/* ---------- captions: white capitals, dark outline and soft shadow, no box, spoken word in yellow */
function layCard(c) {
  const wide = K.W > K.H, list = c.words.map(w => w.w.toUpperCase()), max = wide ? 1240 : 840, len = list.join(" ").length, sizes = [52, 48, 44], size = wide ? Math.max(44, Math.min(52, Math.floor(52 * max / K.textW(list.join(" "), 52, 900)))) : len <= 26 ? sizes[0] : len <= 40 ? sizes[1] : sizes[2];
  const tw = x => K.textW(x, size, 900), sp = tw(" "), wid = (a, b) => list.slice(a, b).reduce((s, x) => s + tw(x), 0) + sp * Math.max(0, b - a - 1);
  let cut = 0; if (!wide && wid(0, list.length) > max) for (let i = 1, best = 1e9; i < list.length; i++) { const m = Math.max(wid(0, i), wid(i, list.length)); if (m < best) { best = m; cut = i; } }   // the most even two rows
  const all = list.map((_, n) => n), rows = cut ? [all.slice(0, cut), all.slice(cut)] : [all], pos = [], base = wide ? 988 : 1518, mid = wide ? 960 : 500;
  rows.forEach((row, ri) => { const rw = row.reduce((s, n) => s + tw(list[n]), 0) + sp * (row.length - 1); let x = mid - rw / 2; const y = base - (rows.length - 1 - ri) * size * 1.14; for (const n of row) { pos[n] = { x, y, w: tw(list[n]), s: list[n] }; x += pos[n].w + sp; } });
  return { size, pos };
}
/* the captions' shadow follows each card smoothly, so it never jumps when a card changes */
const measure = c => { const l = layCard(c), ys0 = [...new Set(l.pos.map(p => p.y))]; c.shape = { rows: ys0.map(v => l.pos.filter(p => p.y === v).map(p => p.s).join(" ")), size: l.size, weight: 900, align: "center", lh: 1.14, deep: true, w: 0, h: 0 }; const xs = l.pos.map(p => p.x), ys = l.pos.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...l.pos.map(p => p.x + p.w)), y0 = Math.min(...ys) - l.size * 0.74, y1 = Math.max(...ys) + l.size * 0.2; c.shape.w = x1 - x0; c.shape.h = y1 - y0; return [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0]; };
function captionShade(t) {
  if (K.ctx.dry) return; let a = 0, x = 0, y = 0, w = 0, h = 0;
  for (const c of caps) { const v = Math.min(pr(t, c.on - 0.14, 0.28), 1 - pr(t, c.off - 0.14, 0.28)); if (v <= 0.003) continue; const q = (c.size ||= measure(c)); a += v; x += v * q[0]; y += v * q[1]; w += v * q[2]; h += v * q[3]; }
  if (a > 0.003) K.shadeBox(x / a, y / a + 4, w / a * 1.4 + 260, h / a * 1.9 + 190, 0.62 * Math.min(1, a));
  const now = caps.find(q => t >= q.on && t < q.off); if (now) { now.size ||= measure(now); K.halo(now.shape, now.size[0], now.size[1], 0.96); }   // the halo belongs to the card's own letters, so it changes with them
}
function captions(t) {
  const c = caps.find(q => t >= q.on && t < q.off); if (!c) return;
  if (!cards.has(c.i)) { if (cards.size > 4) cards.clear(); cards.set(c.i, layCard(c)); }
  const q = cards.get(c.i), ctx = K.ctx; let lit = -1; c.words.forEach((w, n) => { if (t >= w.start - LEAD - 1e-6) lit = n; });
  q.pos.forEach((p, n) => K.log({ k: "cap", card: c.i, n, s: p.s, raw: c.words[n].w, on: n === lit, a: 1, size: q.size, x: p.x - 4, y: p.y - q.size * 0.74, w: p.w + 8, h: q.size * 0.98 }));
  if (ctx.dry) return;
  if (!q.img) {
    q.img = document.createElement("canvas"); const x0 = Math.min(...q.pos.map(p => p.x)) - 40, y0 = Math.min(...q.pos.map(p => p.y)) - 90; q.ox = Math.floor(x0); q.oy = Math.floor(y0);
    q.img.width = Math.ceil(Math.max(...q.pos.map(p => p.x + p.w)) - x0 + 50); q.img.height = Math.ceil(Math.max(...q.pos.map(p => p.y)) - y0 + 60);
    const g = q.img.getContext("2d"); g.translate(-q.ox, -q.oy); g.font = `900 ${q.size}px Brand`; g.textBaseline = "alphabetic"; g.lineJoin = "round";
    K.letters(() => { for (const p of q.pos) { g.save(); g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 12; g.shadowOffsetY = 4; g.strokeStyle = "rgba(6,20,32,.95)"; g.lineWidth = 8; g.strokeText(p.s, p.x, p.y); g.restore(); }
    for (const p of q.pos) { g.fillStyle = "#fff"; g.fillText(p.s, p.x, p.y); } });
  }
  if (K.onCaption) for (const y of new Set(q.pos.map(p => p.y))) { const row = q.pos.filter(p => p.y === y), x = row[0].x - 4; K.onCaption(x, y - q.size * 0.76, row.at(-1).x + row.at(-1).w + 4 - x, q.size * 0.82); }   // each row by itself
  ctx.drawImage(q.img, q.ox, q.oy); for (const p of q.pos) K.inked(p.s);
  if (lit >= 0) { const p = q.pos[lit]; ctx.font = `900 ${q.size}px Brand`; ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; ctx.fillStyle = C.hi; K.letters(() => ctx.fillText(p.s, p.x, p.y)); }
}
const logoShade = (x, y, w) => K.shadeBox(x + w / 2, y + w * 0.11, w * 2.5, w * 1.35, 0.66);
function drawLogo(x, y, w) { const c = K.ctx, h = w * 51 / 230; if (!c.dry) A(0.95, () => { c.imageSmoothingQuality = "high"; c.drawImage(logo, x, y, w, w * logo.height / logo.width); }); K.log({ k: "logo", id: "logo", a: 0.95, x, y, w, h }); }

K.wide = () => K.W > K.H;
K.hooks = { before: null, after: null, time: null };       // used only by the tests, to plant faults
K.renderAt = (t, o = {}) => {
  const c = K.ctx, W = K.W, H = K.H, wide = W > H; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; K.part = undefined; K.cur = null;
  if (!c.dry) { c.fillStyle = "#000"; c.fillRect(0, 0, W, H); }   // every frame starts empty, so nothing from the frame drawn before can show through
  if (K.hooks.time) t = K.hooks.time(t);
  const j = joins.find(q => t >= q.t0 && t < q.t1), last = joins.at(-1), back = plan.loop && last && t >= last.t1 ? t - K.T : null;
  if (K.hooks.before) K.hooks.before(t, { j, visits }); K.joining = !!j;
  if (j) { const tb = j.loop ? t - K.T : t; K.change(j, (t - j.t0) / (j.t1 - j.t0), (m, sh) => place(j.a, t, m, sh), (m, sh) => place(j.b, tb, m, sh), camera(j.a, t), camera(j.b, tb)); } else if (back !== null) place(visits[0], back); else place(visits.filter(v => !v.from || t >= v.from.t1).at(-1), t);
  const lw = wide ? 190 : 230, lx = wide ? 60 : (W - 230) / 2, ly = wide ? 40 : 118; lensShade();
  K.tone = P.mix(...(j ? [j.a.scene.tone, j.b.scene.tone, sm((t - j.t0) / (j.t1 - j.t0))] : [visits.filter(v => !v.from || t >= v.from.t1).at(-1).scene.tone, "#07152b", 0])); if (back !== null) K.tone = visits[0].scene.tone;
  logoShade(lx, ly, lw); if (o.captions !== false) captionShade(t); drawWords(t); drawNotes(t); drawLogo(lx, ly, lw);
  for (const s of shots) if (t >= s.show && t < s.gone) K.log({ k: "shot", id: s.id, i: s.i, a: 1 - pr(t, s.hide, s.fade), calm: s.calm, form: s.form || null });
  if (K.hooks.after) K.hooks.after(t);
  if (o.captions !== false) captions(t);
  if (K.onLimits && !c.dry) for (const n of notes) if (t > n.in + 0.2 && t < n.out) K.onLimits(n.box);
};

/* ---------- the cover: one place, its main subject large, and up to four words. 9:16 covers also work cropped to 3:4.
 * An action shows only its place, so a cover never shows a result, a comparison or a process */
K.cover = (p, shotId, text) => {
  K.setup(p); const s = shots.find(q => q.id === shotId), v = s.visit, W = K.W, H = K.H, wide = W > H, hero = s.hero || s.props.items?.[0]?.object || (s.part === "compare" ? s.props.left.subject : v.name === "desk" ? "notebook" : null);
  const b = K.block({ k: "title", text, lines: wide ? 4 : 3, sizes: wide ? [250, 176] : [250, 146] }, wide ? 1000 : 930, wide), top = wide ? (H - b.h) / 2 + 30 : 372;
  const R = wide ? { x0: 190, x1: 900, y0: -440, y1: 420 } : { x0: -480, x1: 480, y0: top + b.h + 70 - H / 2, y1: 640 }, hr = Math.min(wide ? 400 : 440, (R.x1 - R.x0) / 2.1, (R.y1 - R.y0) / 2.12);
  const cv = { ...v, hero, R, lay: { hx: (R.x0 + R.x1) / 2, hy: (R.y0 + R.y1) / 2, hr }, shots: [{ ...s, act: {}, events: [], t0: -1e6 }], beats: [], frames: [], start: [1, 0, 0, 0], t0: 5, calm: true, extra: [] };
  cv.scene = K.makeScene(v.name, { seed: v.scene.o.seed, view: v.view, mix: v.mix, lay: cv.lay, topic: (p.organs || []).includes(hero) ? null : p.backdrop, organ: (p.organs || []).includes(hero), since: -20, empty: !hero });   /* an organ never stands among the backdrop's cells, on the cover either */ cv.rest = cv.scene.rest ?? R.y1; if (hero) cv.extra.push(heroLayer(cv));
  const c = K.ctx, x = wide ? 110 : W / 2, lx = wide ? 110 : (W - 300) / 2, ly = wide ? 70 : 268, seen = []; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; K.cur = s.i; K.part = undefined; place(cv, 5); lensShade();
  Object.assign(b, { id: "cover", x, align: wide ? "left" : "center", y: top + b.h / 2, from: -9, hi: text.split(" ").at(-1) }); K.tone = cv.scene.tone; logoShade(lx, ly, 300); K.shadeBlock(b, 99, 1);
  if (!c.dry) { const ink = a => P.rgba(P.mix(K.tone, "#040a1c", 0.4), a), end = wide ? x + b.w + 260 : b.y + b.h / 2 + 230; c.fillStyle = P.lin(0, 0, wide ? end : 0, wide ? 0 : end, [[0, ink(0.9)], [0.62, ink(0.72)], [1, ink(0)]]); c.fillRect(0, 0, wide ? end : W, wide ? H : end); }
  if (!c.dry) sample(c, wide ? x : x - b.w / 2, b.y - b.h / 2, b.w, b.h, q => seen.push(q));
  K.drawBlock(b, 99, 1); drawLogo(lx, ly, 300); K.cur = null;
  return { fits: b.ok, size: b.size, rows: b.rows, box: { x: wide ? x : x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h }, back: seen[0] || null };
};
function sample(c, x, y, w, h, done) { const d = c.getImageData(Math.max(0, Math.floor(x)), Math.max(0, Math.floor(y)), Math.ceil(w), Math.ceil(h)).data, v = []; for (let p = 0; p < d.length; p += 4 * 23) v.push([0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2], d[p], d[p + 1], d[p + 2]]); const mean = v.reduce((s, z) => s + z[0], 0) / v.length, busy = Math.sqrt(v.reduce((s, z) => s + (z[0] - mean) ** 2, 0) / v.length), q = v.sort((m, n) => m[0] - n[0])[Math.floor(v.length * 0.97)]; done("#" + q.slice(1).map(z => z.toString(16).padStart(2, "0")).join(""), busy); }

K.load = async () => {
  const f = new FontFace("Brand", "url(Montserrat.ttf)", { weight: "100 900" }); await f.load(); document.fonts.add(f);
  for (const w of [700, 800, 900]) await document.fonts.load(`${w} 40px Brand`);
  logo = new Image(); logo.src = "logo.png"; await logo.decode();
};
/* a real canvas that is read back often, so Chromium keeps it in normal memory */
K.canvas = p => { let c = document.getElementById("c"); if (!c) { c = document.createElement("canvas"); c.id = "c"; document.body.append(c); } c.width = p.W; c.height = p.H; K.W = p.W; K.H = p.H; K.useCanvas(c.getContext("2d", { willReadFrequently: true, alpha: false })); return c; };
K.open = async p => { await K.load(); K.canvas(p); return K.setup(p); };
/* every frame's records, without painting: frames [from, to) */
K.openDry = async p => { await K.load(); K.useCanvas(K.newDry()); return K.setup(p); };
K.records = (from, to) => { const out = []; for (let i = from; i < to; i++) { K.rec = []; K.renderAt(i / 60); out.push(K.rec); } K.rec = null; return out; };
/* paint one frame and send its raw pixels to the renderer. Some frames also report the colour really behind their words and captions */
K.send = async (i, url, look) => {
  const seen = [], c = K.ctx, boxes = [];   // boxes: every piece of text, so the glow check can leave the words' own shadows out
  K.onText = look ? b => b.rows.forEach((r, i) => { const w = K.textW(r, b.size, b.weight); boxes.push([b.align === "left" ? b.x : b.x - w / 2, b.y + (i - (b.rows.length - 1) / 2) * b.size * 1.12 - b.size * 0.42, w, b.size * 0.84]); sample(c, b.align === "left" ? b.x : b.x - w / 2, b.y + (i - (b.rows.length - 1) / 2) * b.size * 1.12 - b.size * 0.42, w, b.size * 0.84, (back, busy) => seen.push({ color: b.paint || C.off, size: b.size, back, busy, s: r })); }) : null;   // each row by itself
  K.onCaption = look ? (x, y, w, h) => (boxes.push([x, y, w, h]), sample(c, x, y, w, h, (back, busy) => seen.push({ color: "#ffffff", size: 44, back, busy, s: "caption" }))) : null;
  K.onPlain = look ? (b, color, size) => { boxes.push([b.x, b.y, b.w, b.h]); if (K.ctx === c && !K.joining && K.part === undefined && K.alpha() > 0.99 && b.x > 0 && b.y > 0) sample(c, b.x, b.y, b.w, b.h, (back, busy) => seen.push({ color, size, back, busy })); } : null;
  K.onLimits = look ? q => { boxes.push([q.x - q.w / 2, q.y - q.h / 2, q.w, q.h]); const d = c.getImageData(Math.floor(q.x - q.w / 2 + 16), Math.floor(q.y - q.h / 2 + 4), Math.floor(q.w - 32), Math.floor(q.h - 8)).data, W1 = Math.floor(q.w - 32), rows = Math.round((q.h - 14) / q.lh); for (let r = 0; r < rows; r++) { let top = 0; const y0 = Math.floor(r * (d.length / 4 / W1) / rows), y1 = Math.floor((r + 1) * (d.length / 4 / W1) / rows); for (let y = y0; y < y1; y += 2) for (let x = 0; x < W1; x += 2) { const p = (y * W1 + x) * 4; top = Math.max(top, 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]); } seen.push({ limit: top }); } } : null;   // the brightest part of each line
  /* words drawn inside a place: were any covered or dimmed by something drawn later? */
  const taken = [], grab = b => { const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y)), d = c.getImageData(x, y, Math.max(1, Math.min(K.W - x, Math.ceil(b.w))), Math.max(1, Math.min(K.H - y, Math.ceil(b.h)))).data, out = []; for (let p = 0; p < d.length; p += 4 * 13) out.push(d[p], d[p + 1], d[p + 2]); return out; };
  K.onDrawn = look ? (s, b) => { if (K.ctx === c && !K.joining && K.part === undefined && K.alpha() > 0.99 && b.x + b.w > 0 && b.y + b.h > 0) taken.push([s, b, grab(b)]); } : null;
  K.ink = []; K.strays.length = 0; K.renderAt(i / 60); K.onDrawn = null;
  for (const [s, b, was] of taken) { const now = grab(b); let n = 0; for (let p = 0; p < was.length; p += 3) if (Math.max(Math.abs(was[p] - now[p]), Math.abs(was[p + 1] - now[p + 1]), Math.abs(was[p + 2] - now[p + 2])) > 60) n++; seen.push({ covered: n / (was.length / 3), s }); }
   const words = [...new Set([...K.ink, ...K.strays])]; K.ink = null; K.onText = K.onCaption = K.onPlain = K.onLimits = null; const d = K.ctx.getImageData(0, 0, K.W, K.H).data;
  const r = await fetch(`${url}&i=${i}`, { method: "POST", body: new Blob([d]) });   // a Blob is sent about 7 times faster than the bare bytes
  if (!r.ok) throw new Error("frame " + i + " was not saved");
  return { seen, words, boxes };
};
})();
