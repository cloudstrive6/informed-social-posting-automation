// Checks script.json, timing.json and shots.json against the catalogue, and turns them into one plan for the drawing page.
// Problems name the shot and the prop, never the script's words, so logs stay private.
import fs from "node:fs"; import path from "node:path";
import { KIT } from "./browser.mjs";
import { CARES, clearWord, peakPlace } from "./music.mjs";
import { chartValue, clean, display, findAll, losesCondition, losesHedge, losesNot, squash, toDigits, tokens } from "./text.mjs";

const load = f => JSON.parse(fs.readFileSync(path.join(KIT, f), "utf8"));
export const CAT = load("catalogue.json"), MEDS = load("medicines.json").medicines;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const FPS = 60;
export const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

/** fixed two-word units: a caption break between them costs far more than any other break (their second word alone can start
 * a different claim), so the captions split one only when no card can hold it whole */
const UNITS = new Set(["building blocks", "blood sugar", "blood pressure", "blood vessel", "blood vessels", "blood cells", "red blood", "side effects", "side effect", "fat cells", "type 1", "type 2"]);
/** Captions: short cards that break at pauses, never split a word, and use every word once. */
export function makeCaptions(scene, wide) {
  const W = scene.words, max = wide ? 38 : 34, ideal = wide ? 28 : 20, n = W.length, best = Array(n + 1).fill(null); best[0] = { cost: 0 };
  const text = (i, j) => W.slice(i, j).map(w => w.w).join(" "), weak = /^(a|an|the|of|to|in|on|and|or|with|for|your|my|is|are|was|not|don't|at|by|from|if|that|than|about|up)$/;
  for (let j = 1; j <= n; j++) for (let i = j - 1; i >= 0 && j - i <= 8; i--) {
    const s = text(i, j); if (s.length > max && j - i > 1) break; if (!best[i]) continue;
    const gapInside = W.slice(i, j - 1).some((w, k) => /[.?!:;]$/.test(w.w) || W[i + k + 1].start - w.end > 0.45), secs = W[j - 1].end - W[i].start, end = j === n;
    let cost = ((s.length - ideal) / 9) ** 2 + (gapInside ? 14 : 0) + (/,$/.test(text(i, j - 1)) ? 1 : 0) + (secs < 0.55 ? 8 : 0);
    if (!end) cost += /[.,;:?!]$/.test(W[j - 1].w) ? -2 : weak.test(clean(W[j - 1].w)) ? 4 : UNITS.has(`${clean(W[j - 1].w)} ${clean(W[j].w)}`) ? 30 : 0.6;   // splitting a fixed two-word unit costs 30 (UNITS)
    if (best[i].cost + cost < (best[j]?.cost ?? Infinity)) best[j] = { cost: best[i].cost + cost, i };
  }
  const out = []; for (let j = n; j > 0; j = best[j].i) out.unshift(W.slice(best[j].i, j));
  return out.map(words => ({ scene: scene.id, words: words.map(w => ({ w: w.w, start: w.start, end: w.end })) }));
}

const UP = /\b(up|higher|highest|rose|rises?|rising|risen|climbing|increas(e|es|ed|ing)|climbed|climbs?|grew|grows?|gained|more common)\b/, DOWN = /\b(down|downward|lower|lowest|fell|falls?|falling|fallen|decreas(e|es|ed|ing)|dropp(ed|ing)|drops?|declin(e|es|ed|ing)|descend(s|ed|ing)?|reduced|eased|lost|fewer|less common)\b/, LEVEL = /\b(flat|level|levels|leveled|levelled|leveling|levelling|plateau|plateaus|plateaued|steady|same|stable|unchanged)\b/, GENTLE = /\b(gentl(e|er|y)|slow(er|ly|ed|s)?|slightly|gradual(ly)?|little)\b/, NOT = /\b(not|never|no|without|n't)\b|n't\b/;
/** Do a stage's own words say the direction it's drawn in? A mixed or negative phrase never counts. */
export function sameWay(text, dir) {
  const t = String(text).toLowerCase().replace(/[‘’]/g, "'"), up = UP.test(t), down = DOWN.test(t), level = LEVEL.test(t); if (NOT.test(t) || +up + +down + +level !== 1) return false;
  return dir === "flat" ? level : dir.startsWith("up") ? up && (dir === "up") !== GENTLE.test(t) : down && (dir === "down") !== GENTLE.test(t);
}
/** Returns {problems, plan}. The plan is null when there are problems. */
export function buildPlan(script, timing, shots) {
  const problems = [], bad = m => problems.push(m), isObj = o => o && typeof o === "object" && !Array.isArray(o);
  const keys = (o, allowed, where) => { for (const k of Object.keys(o)) if (!allowed.includes(k)) bad(`${where}: unknown field "${k.replace(/[^\w-]/g, "").slice(0, 20)}"`); };
  if (![script, timing, shots].every(isObj)) return { problems: ["a file isn't a JSON object"], plan: null };

  /* script */
  keys(script, ["id", "kind", "scenes", "hook_text"], "script");
  if (typeof script.id !== "string" || !/^[A-Za-z0-9._-]{1,120}$/.test(script.id)) bad("script: bad id");
  if (!["short", "long"].includes(script.kind)) bad("script: kind must be short or long");
  const scenes = Array.isArray(script.scenes) ? script.scenes : []; if (!scenes.length) bad("script: no scenes");
  const ids = new Set();
  scenes.forEach((s, i) => {
    if (!isObj(s) || typeof s.id !== "string" || typeof s.text !== "string" || !s.text.trim()) return bad(`scene ${i + 1}: needs an id and text`);
    keys(s, ["id", "text", "care", "limits"], `scene ${s.id}`); if (!CARES.includes(s.care)) bad(`scene ${s.id}: care must be ${CARES.join(", ")}`); if (ids.has(s.id)) bad(`scene ${s.id}: repeated id`); ids.add(s.id);
    if (s.limits !== undefined && !(Array.isArray(s.limits) && s.limits.every(l => typeof l === "string" && l.trim() && l.length <= CAT.limits.maxCharsPerLimit))) bad(`scene ${s.id}: bad limits`);
  });

  /* timing */
  keys(timing, ["fps", "duration", "scenes"], "timing");
  if (timing.fps !== FPS) bad("timing: fps must be 60");
  const N = Math.round(timing.duration * FPS); if (!(timing.duration > 1) || Math.abs(timing.duration * FPS - N) > 1e-3) bad("timing: duration isn't a whole number of frames");
  const ts = Array.isArray(timing.scenes) ? timing.scenes : []; if (ts.length !== scenes.length) bad("timing: wrong number of scenes");
  let last = 0;
  ts.forEach((s, i) => {
    if (!scenes[i] || s.id !== scenes[i].id) return bad(`timing: scene ${i + 1} doesn't match the script`);
    if (!(s.start >= (ts[i - 1]?.end ?? 0) && s.end <= timing.duration + 1e-6)) bad(`timing ${s.id}: scene times overlap or run past the end`);   // the mixer needs this too
    const w = Array.isArray(s.words) ? s.words : [];
    if (!w.length || !w.every(x => typeof x.w === "string" && x.w.trim() && Number.isFinite(x.start) && Number.isFinite(x.end))) return bad(`timing ${s.id}: bad words`);
    if (squash(w.map(x => x.w).join("")) !== squash(scenes[i].text)) bad(`timing ${s.id}: the words don't match the script's text`);
    for (const x of w) { if (x.start < last - 0.02 || x.end <= x.start || x.end > timing.duration + 0.001) { bad(`timing ${s.id}: word times out of order`); break; } last = x.start; }
    if (!(s.start <= w[0].start + 0.05 && s.end >= w.at(-1).end - 0.05 && s.start < s.end)) bad(`timing ${s.id}: scene times don't hold its words`);
  });
  if (problems.length) return { problems, plan: null };

  /* shots */
  keys(shots, Object.keys(CAT.fields), "shots"); for (const k of Object.keys(CAT.fields)) if (CAT.fields[k].required && shots[k] === undefined) bad(`shots: "${k}" is missing. See 'fields' in the catalogue`);
  const fmt = own(CAT.formats, shots.format) ? CAT.formats[shots.format] : null; if (!fmt) bad("shots: format must be 9:16 or 16:9"); else if (fmt.kind !== script.kind) bad(`shots: a ${script.kind} video can't use ${shots.format}`);
  if (!own(CAT.backdrops, shots.backdrop)) bad(`shots: unknown backdrop. Use ${Object.keys(CAT.backdrops).join(", ")}`);
  const list = Array.isArray(shots.shots) ? shots.shots : []; if (!list.length) bad("shots: none listed");
  if (problems.length) return { problems, plan: null };
  const wide = shots.format === "16:9", allWords = new Set(scenes.flatMap(s => [...tokens(s.text), ...tokens(s.text.replace(/-/g, " "))])), hasAny = need => !need.length || need.some(w => allWords.has(w));
  const sceneWords = scenes.map(s => new Set([...tokens(s.text), ...tokens(s.text.replace(/-/g, " "))])), inScene = (i, need) => !need.length || need.some(w => sceneWords[i].has(w));
  const backdropFits = k => hasAny(CAT.backdrops[k].needs) && (CAT.backdrops[k].formats ?? [shots.format]).includes(shots.format);   // a backdrop may be kept to one format
  if (!hasAny(CAT.backdrops[shots.backdrop].needs)) bad("shots: the backdrop doesn't fit the script's topic. Use mixed-cells");
  else if (!backdropFits(shots.backdrop)) bad(`shots: the '${shots.backdrop}' backdrop isn't for a ${shots.format} video. Use ${Object.keys(CAT.backdrops).filter(backdropFits).join(" or ")}`);
  const ti = new Map(ts.map((s, i) => [s.id, i])), seenIds = new Set(), used = {};
  const metas = list.map((s, i) => {
    const where = `shot ${typeof s?.id === "string" ? s.id.slice(0, 20) : i + 1}`;
    if (!isObj(s)) { bad(`${where}: not an object`); return null; }
    keys(s, Object.keys(CAT.fields.shots.each), where);
    if (typeof s.id !== "string" || !s.id || seenIds.has(s.id)) bad(`${where}: missing or repeated id`); seenIds.add(s.id);
    if (!ti.has(s.scene)) { bad(`${where}: unknown scene`); return null; }
    const si = ti.get(s.scene), words = ts[si].words;
    if (!Number.isInteger(s.at) || s.at < 0 || s.at >= words.length) { bad(`${where}: "at" isn't one of the scene's words`); return null; }
    if (!own(CAT.parts, s.part)) { bad(`${where}: unknown part`); return null; }
    return { s, where, si, words, t0: words[s.at].start, world: typeof s.props?.world === "string" ? s.props.world : null };
  });
  if (problems.length) return { problems, plan: null };
  const first = metas[0]; if (first.si !== 0 || first.s.at !== 0) bad(`${first.where}: the first shot must start at the first word`); first.t0 = 0;
  /* a scene may share the shot before it, but only with the same limits and care. A short `none` line may also stay on the advice shot */
  const covered = new Set(metas.map(m => m.si)), limitKey = i => JSON.stringify(scenes[i].limits || []), care = i => scenes[i].care;
  scenes.forEach((s, i) => {
    if (covered.has(i)) return; const m = metas.filter(x => x.si < i).at(-1);
    if (!m || limitKey(i) !== limitKey(m.si)) bad(`scene ${s.id}: no shot starts in it, and its limits differ from the shot before`);
    else if (care(i) !== care(m.si) && !(care(i) === "none" && m.s.part === "advice")) bad(`scene ${s.id}: no shot starts in it, and its care differs from the shot before`);
    else if (tokens(s.text).length > 8 && m.s.part !== "advice") bad(`scene ${s.id}: each sentence starts a new shot. Only a scene of 8 words or fewer may stay on the shot before, so give this scene its own shot`);
  });
  const FIRST = { warning: "cause", "urgent-help": "sign" };   // these parts keep their whole cause or sign on screen
  scenes.forEach((s, i) => {
    const mine = metas.filter(m => m.si === i), need = { warning: "warning", urgent: "urgent-help" }[s.care]; if (!need) return;
    if (mine.length !== 1 || mine[0].s.part !== need || mine[0].s.at !== 0) bad(`scene ${s.id}: a ${s.care} scene needs exactly one shot for the whole scene: ${need}, starting at word 0. Its ${FIRST[need]} then stays on screen with everything else`);
  });
  for (const m of metas) if (care(m.si) !== "none" && !FIRST[m.s.part] && m.s.part !== "advice" && m.s.props && Object.keys(m.s.props).some(k => CAT.parts[m.s.part]?.props[k] && ["text", "list", "object", "value"].includes(CAT.parts[m.s.part].props[k].type))) bad(`${m.where}: in a ${care(m.si)} scene, only its own part can have words. Leave the text out`);
  for (const m of metas) if (FIRST[m.s.part] && (metas.filter(x => x.si === m.si).length !== 1 || m.s.at !== 0)) bad(`${m.where}: ${m.s.part} must be its scene's only shot and start at word 0, so its ${FIRST[m.s.part]} shows before anything else`);
  for (let i = 0; i < scenes.length;) {                    // each run of warning, advice or urgent scenes must use its own part
    let end = i + 1; while (end < scenes.length && care(end) === care(i)) end++;
    const need = CAT.care[care(i)].needs; if (need && !metas.some(m => m.si >= i && m.si < end && m.s.part === need)) bad(`scene ${scenes[i].id}: ${care(i)} scenes need the ${need} part`);
    i = end;
  }
  metas.forEach((m, i) => {
    const n = metas[i + 1]; m.t1 = n ? n.t0 : timing.duration; if (n && !(n.si > m.si || (n.si === m.si && n.s.at > m.s.at))) bad(`${n.where}: shots are out of order`);
    if (i && metas[i - 1].si !== m.si && m.s.at !== 0) bad(`${m.where}: the first shot in a scene must start at its first word`);
    m.until = n && n.si === m.si ? n.s.at : m.words.length;        // the first word that belongs to the next shot
    const def = CAT.parts[m.s.part], len = m.t1 - m.t0;
    if (!def.care.includes(care(m.si))) bad(`${m.where}: ${m.s.part} doesn't suit a scene whose care is ${care(m.si)}`);
    if (!def.formats.includes(shots.format)) bad(`${m.where}: ${m.s.part} isn't allowed in ${shots.format}`);
    const secs = !wide && def.shortSeconds ? def.shortSeconds : def.seconds, fore = m.s.props?.foreshadow === true, lo = fore ? 0.6 : i === 0 && metas[1]?.s.props?.foreshadow === true ? Math.min(1, secs[0]) : secs[0], hi = fore ? 1.2 : secs[1];
    if (len < lo - 1e-6 || len > hi + 1e-6) bad(`${m.where}: ${m.s.part} lasts ${len.toFixed(1)} s (allowed ${lo} to ${hi}${fore ? " for a foreshadow shot" : ""})`);
    { const next = metas[i + 1], need = next && (scenes[next.si].limits || []).length && limitKey(next.si) !== limitKey(m.si) ? 2.4 : 2.0; if (i > 0 && !fore && (scenes[m.si].limits || []).length && limitKey(m.si) !== limitKey(metas[i - 1].si) && len < need - 1e-6) bad(`${m.where}: this shot brings new limits, so it needs at least ${need} s: they come after the scene before has been said and before this place shows, and the next change waits for it`); }
    if (fore) {                                            // quick shots of what's coming, inside the first scene, with no words
      const said = Object.keys(m.s.props).filter(k => ["text", "list", "object", "value", "chartValue", "highlight", "medicine"].includes(def.props[k]?.type)), matches = metas.filter(x => x.si > 0 && x.s.part === m.s.part && x.s.props?.world === m.s.props.world && (m.s.props.subject === undefined || x.s.props?.subject === m.s.props.subject)), later = matches.length > 0, sameLimits = matches.some(x => limitKey(x.si) === limitKey(0));
      if (!def.foreshadow) bad(`${m.where}: ${m.s.part} can't foreshadow. Only these can: ${Object.keys(CAT.parts).filter(k => CAT.parts[k].foreshadow).join(", ")}`);
      else if (m.si !== 0 || i === 0) bad(`${m.where}: a foreshadow shot goes inside the first scene, after its first shot`);
      else if (said.length) bad(`${m.where}: a foreshadow shot shows only its world and subject. Leave out ${said.join(", ")}`);
      else if (!later) bad(`${m.where}: nothing later uses this. A foreshadow shot's part, world and subject must come back in a later scene`);
      else if (!sameLimits) bad(`${m.where}: the later scene with this picture has other limits than scene 1, so a foreshadow would show it without them. Choose another picture`);
    }
    if (def.once && (used[m.s.part] = (used[m.s.part] || 0) + 1) > 1) bad(`${m.where}: ${m.s.part} can only be used once`);
    const run = m.s.part === "look" ? 3 : 2;               // 'look' changes its place or angle each time, so it may repeat more
    if (i >= run && metas.slice(i - run, i).every(x => x.s.part === m.s.part)) bad(`${m.where}: ${m.s.part} ${run + 1} times in a row`);
    if (i > 2 && typeof m.s.props?.subject === "string" && [1, 2, 3].every(q => metas[i - q].s.props?.subject === m.s.props.subject)) bad(`${m.where}: one subject four times in a row`);
    if (i && m.s.part === "chapter" && metas[i - 1].s.part === "chapter") bad(`${m.where}: two chapters in a row`);
    if (i > 2 && [1, 2, 3].every(q => metas[i - q].world === m.world)) bad(`${m.where}: four shots in a row in one world`);
    if (def.sceneNeeds && !def.sceneNeeds.some(w => tokens(scenes[m.si].text).includes(w))) bad(`${m.where}: the scene doesn't say what ${m.s.part} would show`);
    if (m.s.part === "advice" && m.s.props?.subject === "lungs" && (m !== metas.at(-1) || !scenes.some(x => ["breathe", "breathes", "breathed", "breathing", "breath", "exhale", "exhaled", "exhales"].some(w => tokens(x.text).includes(w))))) bad(`${m.where}: the lungs are only for the video's last shot, when the script talks about breathing out`);
  });
  /* pictures act out the words: a scene that says an action word needs a shot whose part or subject acts it out, and a part that acts something needs its own scene to say it */
  const acted = m => [...(CAT.parts[m.s.part].acts || []), ...((m.s.part === "person" && CAT.parts.person.poses[m.s.props?.pose]?.acts) || []), ...((typeof m.s.props?.subject === "string" && CAT.subjects[m.s.props.subject]?.acts) || [])], sceneShots = i => { const own = metas.filter(m => m.si === i); return own.length ? own : metas.filter(m => m.si < i).slice(-1); };
  scenes.forEach((s, i) => { for (const w of new Set(tokens(s.text).filter(x => (CAT.actionWords || []).includes(x)))) if (!sceneShots(i).some(m => acted(m).includes(w))) bad(`scene ${s.id}: it says the action word '${w}', but no shot acts it out. Use a part or subject whose 'acts' has it`); });
  for (const m of metas) { const a = CAT.parts[m.s.part].acts; if (a && !a.some(w => sceneWords[m.si].has(w))) bad(`${m.where}: ${m.s.part} acts out what its 'acts' list says, but its scene never says any of those words`); }
  /* the one peak: a clear word that the planner chooses, where its picture has settled and the music can put it on a bar line */
  let peak = null;
  if (!isObj(shots.peak)) bad("peak: shots.json needs one peak, such as {\"scene\": \"s5\", \"at\": 3}");
  else {
    keys(shots.peak, ["scene", "at"], "peak"); const si = ti.get(shots.peak.scene), w = Number.isInteger(shots.peak.at) ? ts[si]?.words[shots.peak.at] : undefined;
    if (!w) bad("peak: it isn't one of the script's words");
    else {
      const t = +w.start.toFixed(3), why = peakPlace(script.kind, N, ts.map((s, i) => ({ start: s.start, end: s.end, care: care(i) })), t), m = metas.filter(x => x.t0 <= t).at(-1);
      if (why) bad(`peak: ${why}`);
      if (!clearWord(w)) bad("peak: choose a clear word of at least 4 letters and 0.2 s, not a small linking word");
      if (care(si) !== "none" || care(m.si) !== "none") bad("peak: its scene and shot must both have care none");
      if (t < m.t0 + 0.4 || t > m.t1 - 1.2) bad("peak: its word must start at least 0.4 s after its shot does, and 1.2 s before the shot ends");
      peak = { t, shot: metas.indexOf(m) };
    }
  }
  const places = new Set(metas.map(m => m.world)).size, want = script.kind === "short" ? (metas.length >= 8 ? 4 : 1) : Math.min(8, Math.floor(timing.duration / 15));
  const looks = metas.filter(m => m.s.part === "look"); if (looks.length >= 4 && looks.filter(m => m.s.props?.text !== undefined).length > Math.ceil(looks.length / 2)) bad("shots: more than half of the 'look' shots have text. Let the picture tell some of them");
  const most = Object.entries(metas.reduce((o, m) => ({ ...o, [m.world]: (o[m.world] || 0) + m.t1 - m.t0 }), {})).sort((x, y) => y[1] - x[1])[0]; if (metas.length >= 8 && most[1] > 0.34 * timing.duration) bad(`shots: '${most[0]}' fills ${Math.round(100 * most[1] / timing.duration)}% of the video, so it's becoming a fixed background. Keep every world to 34% or less`);
  if (places < want) bad(`shots: ${places} different worlds, but this video needs at least ${want}`);
  if (metas.filter(m => m.s.props?.foreshadow === true).length > 3) bad("shots: more than 3 foreshadow shots");
  /* the hook text layer: the script's hook_text, shown as the h0 shot's title. Without it there's none, and the plan says so */
  const notes = [], h0 = metas[0], fdef = CAT.parts[h0.s.part], slot = ["title", "text"].find(k => fdef.props[k]?.type === "text");
  if (script.hook_text !== undefined) {
    const h = script.hook_text, raw = scenes[0].text.split(/\s+/), n = typeof h === "string" ? h.trim().split(/\s+/).length : 0;
    if (typeof h !== "string" || !h.trim() || n > 6) bad("script: hook_text must be 1 to 6 words");
    else if (!findAll(raw, h).length) bad("script: hook_text must be words copied exactly, in order, from scene 1");
    else if (!slot) bad(`${h0.where}: ${h0.s.part} can't show the script's hook_text. Use 'open' or 'look' for the h0 shot`);
    else if (h0.s.props?.[slot] === undefined) h0.s = { ...h0.s, props: { ...h0.s.props, [slot]: h } };
    else if (squash(display(h0.s.props[slot])) !== squash(display(h))) bad(`${h0.where} ${slot}: the h0 shot's title must be the script's hook_text (${h.trim().split(/\s+/).length} words), or left out`);
  } else { notes.push("the script has no hook_text, so the video has no hook text layer"); if (slot && h0.s.props?.[slot] !== undefined) bad(`${h0.where} ${slot}: the script has no hook_text, so the first shot has no title or text. Leave it out`); }
  { const p = h0.s.props || {}, hook = slot && typeof p[slot] === "string" ? p[slot] : null; if (hook && hook.trim().split(/\s+/).length > 6) bad(`${h0.where}: the hook title has ${hook.trim().split(/\s+/).length} words. Use at most 6 of scene 1's words`); }
  { const L = metas.at(-1); if (L.si !== scenes.length - 1 && L.s.part !== "advice") bad(`${L.where}: the last line needs its own shot, starting on its first word, so one large picture holds the whole line`); }
  if (metas[0].s.part === "urgent-help") bad(`${metas[0].where}: the first shot can't be urgent-help, because its sign must show before anything else`);
  if (["chapter", "medicine"].includes(metas[0].s.part)) bad(`${metas[0].where}: the first shot can't be ${metas[0].s.part}`);   // it must move, and a medicine never does

  /* props */
  const out = metas.map((m, i) => {
    const { where, words, si } = m, scene = scenes[si], limits = scene.limits || [], raw = words.map(w => w.w), def = CAT.parts[m.s.part]; let form = null;
    const phrase = (v, spec, at, key) => {
      if (typeof v !== "string" || !v.trim() || v.length > spec.max || /[\r\n\t]/.test(v)) { bad(`${at}: must be 1 to ${spec.max} characters`); return null; }
      if (spec.must && !new RegExp(`\\b(${spec.must})\\b`, "i").test(v)) { bad(`${at}: doesn't include a word this prop needs`); return null; }
      const hits = findAll(raw, v), inShot = hits.find(h => h.start >= m.s.at && h.start < m.until), early = hits.filter(h => h.start < m.s.at).at(-1), hook = m === metas[0] && /^props\.(title|text)$/.test(key) && hits.find(h => h.start < m.words.length), hit = inShot || early || hook;   // the hook title may be any phrase of scene 1: it shows from frame 0
      const isValue = spec.type === "value" || spec.type === "chartValue", text = display(v, isValue);
      const ends = w => /[.?!]["')\]]*$/.test(w);
      if (spec.sentence && !(hit && (hit.start === 0 || ends(raw[hit.start - 1])) && (hit.end === raw.length || ends(raw[hit.end - 1])))) { bad(`${at}: must be a whole sentence from the scene`); return null; }
      if (hit) {
        if (losesNot(raw, hit)) bad(`${at}: leaves out a "not" beside it, which changes the meaning. Start the phrase at the "not", or choose another`);
        if (!spec.timingOnly && scene.care === "none") { const gone = losesCondition(raw, hit, limits); if (gone) bad(`${at}: leaves out its condition (${gone.split(" ").length} words ${findAll(raw, gone)[0]?.start < hit.start ? "before" : "after"} it). Include them, or leave this text out and let the picture tell this part`); }
        if (losesHedge(raw, hit) && /^\d/.test(text)) bad(`${at}: leaves out a word in front of the number, such as "about" or "up to"`);
        return { text, t: inShot ? words[hit.start].start : m.t0, end: words[hit.end - 1].end, key, source: "script" };
      }
      const lim = limits.find(l => findAll(l.split(/\s+/), v).length);
      if (lim) { const lw = lim.split(/\s+/), h = findAll(lw, v)[0]; if (losesNot(lw, h)) bad(`${at}: leaves out a "not" beside it, which changes the meaning`); if (losesHedge(lw, h) && /^\d/.test(text)) bad(`${at}: leaves out a word in front of the number, such as "about" or "up to"`); return { text, t: m.t0, end: m.t0, key, source: "limit" }; }
      bad(hits.length ? `${at}: it's spoken after this shot ends` : `${at}: isn't in the scene's words or limits`); return null;
    };
    const read = (v, spec, at, key, parent) => {
      if (v === undefined) { if (!spec.optional) bad(`${at}: missing`); return undefined; }
      if (spec.type === "text") return phrase(v, spec, at, key);
      if (spec.type === "value" || spec.type === "chartValue") {
        const p = phrase(v, spec, at, key); if (!p) return null;
        if (!/\d|half|third|quarter/i.test(p.text)) { bad(`${at}: has no number`); return null; }
        if (spec.type === "value") return p;
        const c = chartValue(v); if (!c) { bad(`${at}: a bar can't show this value honestly`); return null; } return { ...p, ...c, t: p.t };
      }
      if (spec.type === "highlight") { const of = parent[spec.of]; if (typeof v !== "string" || typeof of !== "string" || !findAll(of.split(/\s+/), v).length) { bad(`${at}: isn't part of ${spec.of}`); return null; } return { text: toDigits(v), t: m.t0, key }; }
      if (spec.type === "world") {
        if (!spec.values.includes(v) || !CAT.worlds.includes(v)) { bad(`${at}: not a world this part can use`); return null; }
        if (!inScene(si, CAT.worldGuide[v].needs)) bad(`${at}: '${v}' shows one part of the body, but this scene doesn't name it (${CAT.worldGuide[v].needs.slice(0, 4).join(", ")}...). Use a neutral world, such as drifting-cells, lab, desk, path or consult`);
        const holds = CAT.worldGuide[v].holds, sub = parent.subject; if (def.props.subject?.type === "subject" || (def.props.subject?.type === "enum" && own(CAT.subjects, sub))) {   /* an enum subject that is a real subject (the advice shot's lungs) must fit its world too */ if (sub === undefined ? CAT.worldGuide[v].must : !holds?.includes(CAT.subjects[own(CAT.subjects, sub) ? sub : ""]?.group)) bad(`${at}: ${sub === undefined ? "this world needs a subject" : "this world can't hold that subject"}`); }
        return v;
      }
      if (spec.type === "camera") { if (!spec.values.includes(v)) { bad(`${at}: '${String(v).slice(0, 20)}' isn't a move this part can use. Choose one of: ${spec.values.join(", ")}`); return null; } return v; }
      if (spec.type === "flag") { if (v !== true) { bad(`${at}: must be true, or left out`); return null; } return v; }
      if (spec.type === "enum" || spec.type === "subject") {
        if (spec.type === "enum" ? !spec.values.includes(v) : !own(CAT.subjects, v) || (spec.groups && !spec.groups.includes(CAT.subjects[v].group))) { bad(`${at}: not an allowed choice`); return null; }
        if (own(CAT.subjects, v) && !(m.s.part === "advice" && v === "lungs") && !inScene(si, CAT.subjects[v].needs) && !(spec.recall && si > 0 && inScene(si - 1, CAT.subjects[v].needs))) bad(spec.recall ? `${at}: neither this scene nor the one before mentions this subject` : `${at}: this scene never mentions this subject`);
        if (own(CAT.subjects, v) && CAT.subjects[v].avoid?.some(w => tokens(scene.text).includes(w))) bad(`${at}: this subject could mislead in this scene`);
        if (OWN_PARTS[v]?.includes(parent.world)) bad(`${at}: '${parent.world}' is made of smaller parts of the ${v}, which would look larger than the ${v} itself. Choose another world`);
        return v;
      }
      if (spec.type === "medicine") {
        const p = phrase(v, spec, at, key), med = MEDS.find(x => x.names.some(n => tokens(v).includes(n.toLowerCase()))), want = parent.form; if (!p) return null;
        const named = MEDS.filter(x => x.names.some(n => tokens(v).includes(n.toLowerCase())));
        if (!med || named.some(x => !own(x.forms, want))) { bad(`${at}: that medicine or form isn't in the fixed list`); return null; }
        for (const x of named) { const needs = x.forms[want].needs.map(w => w.toLowerCase()); if (needs.length && !needs.some(w => tokens(scene.text).includes(w))) bad(`${at}: the scene doesn't say this form`); }
        if (p.source !== "script") { bad(`${at}: a medicine is only drawn when the spoken words name it, never from the limits`); return null; }
        form = want; return p;
      }
      if (spec.type === "list") {
        if (!Array.isArray(v) || v.length < spec.min || v.length > spec.max) { bad(`${at}: needs ${spec.min} to ${spec.max} items`); return null; }
        const a = v.map((x, i) => read(x, spec.item, `${at}[${i}]`, `${key}[${i}]`, parent)), time = x => x?.t ?? x?.label?.t ?? x?.value?.t ?? x?.text?.t ?? null;
        for (let i = 1; i < a.length; i++) if (time(a[i]) !== null && time(a[i - 1]) !== null && time(a[i]) < time(a[i - 1])) bad(`${at}: items must be in spoken order`);
        return a;
      }
      if (spec.type === "object") {
        if (!isObj(v)) { bad(`${at}: must be an object`); return null; }
        keys(v, Object.keys(spec.props), at); return Object.fromEntries(Object.entries(spec.props).map(([k, q]) => [k, read(v[k], q, `${at}.${k}`, `${key}.${k}`, v)]));
      }
      bad(`${at}: unknown prop type`); return null;
    };
    if (!isObj(m.s.props)) { bad(`${where}: props must be an object`); return null; }
    keys(m.s.props, Object.keys(def.props), `${where} props`);
    const props = Object.fromEntries(Object.entries(def.props).map(([k, spec]) => [k, read(m.s.props[k], spec, `${where} ${k}`, `props.${k}`, m.s.props)]));
    if (problems.length) return null;
    if (m.s.part === "chart") { const units = new Set(props.bars.map(b => b.value.unit)); if (units.size > 1) bad(`${where}: the bars have different units`); else [props.unit] = units; }
    if (m.s.part === "correction" && (props.correction.t <= props.claim.t || props.correction.t - props.claim.end > 3)) bad(`${where}: the correction must come after the claim, within 3 s`);
    if (m.s.part === "trend") props.stages.forEach((q, k) => { if (!sameWay(q.text.text, q.direction)) bad(`${where} stages[${k}]: its words don't say this direction`); });
    if (m.s.part === "trend" && props.traveller === "plane" && !tokens(scene.text).includes("plane")) bad(`${where} traveller: the scene doesn't mention a plane`);
    if (m.s.part === "person") {                           /* a person (2026-12-21): the pose is what the line says a person does, in a world that suits it, and never near a medicine, a patient's story or a body size */
      const pose = CAT.parts.person.poses[props.pose], said = sceneWords[si];
      if (!inScene(si, pose.needs)) bad(`${where} pose: the scene never says what '${props.pose}' shows (${pose.needs.slice(0, 5).join(", ")}...). Choose the pose the line describes, or another part`);
      if (!pose.worlds.includes(props.world)) bad(`${where} pose: '${props.pose}' can't be shown in '${props.world}'. Choose one of: ${pose.worlds.join(", ")}`);
      const near = [...CAT.parts.person.avoid.filter(w => said.has(w)), ...MEDS.flatMap(x => x.names).filter(n => said.has(n.toLowerCase()))];
      if (near.length) bad(`${where}: a person can't be shown with these words ('${near[0]}'): it could read as a patient's own story or as treatment. Use a look or another part`);
      if (metas[i - 1]?.s.part === "person") bad(`${where}: two person shots in a row. Show the place or the subject in between`);
    }
    if (m.s.part === "wave" && !/stomach|emptying/i.test(scene.text)) bad(`${where}: the scene doesn't say the stomach slows down`);
    if (m.s.part === "wave" && props.word.t + 1.6 > m.t1) bad(`${where}: there's no time left to show the change`);
    const world = props.world; delete props.world;
    if (m.s.part === "signal" && props.bind.t + 1 > m.t1) bad(`${where}: there's no time left to show the signal fitting`);
    const camera = props.camera, fore = props.foreshadow === true; delete props.camera; delete props.foreshadow;
    const view = placeView(world, m.s.part === "signal" ? `${props.signal?.text ?? ""} ${props.receptor?.text ?? ""}` : scene.text);   // a signal shot shows its own hormone's receptor, whatever else its scene names
    return { id: m.s.id, part: m.s.part, world, ...(view === undefined ? {} : { view }), props, camera, fore, acts: acted(m).filter(w => sceneWords[si].has(w)), t0: m.t0, t1: m.t1, pause: i && m.s.at === 0 ? Math.max(0, m.t0 - ts[si - 1].words.at(-1).end) : 0, scene: si, care: scene.care, peak: peak?.shot === i ? peak.t : null, limits, form, words: ts.flatMap(q => q.words).filter(w => w.start >= m.t0 - 0.01 && w.start < m.t1).map(w => w.start) };
  });
  if (problems.length) return { problems, plan: null };
  const seed = hash(script.id); cameraPlan(out, metas, scenes, seed, bad, shots.rehook === undefined ? -1 : metas.findIndex(m => m.s.scene === shots.rehook), !wide);
  if (shots.rehook !== undefined) {                        // the planner's re-hook: a clearly bigger change, part way through
    const k = metas.findIndex(m => m.s.scene === shots.rehook), m = metas[k], t = m ? m.t0 / timing.duration : -1;
    if (!m || m.s.at !== 0) bad("rehook: it must be a scene id whose first shot starts on its first word");
    else if (t < 0.25 || t > 0.8) bad(`rehook: it starts ${Math.round(100 * t)}% of the way through. Choose a scene between 25% and 80%`);
    else if (metas[k - 1].world === m.world) bad(`${m.where}: the re-hook shot needs a different world from the shot before`);
  }
  if (problems.length) return { problems, plan: null };
  return { problems, plan: {
    id: script.id, seed, format: shots.format, W: wide ? 1920 : 1080, H: wide ? 1080 : 1920, N, T: N / FPS, loop: script.kind === "short",
    notes, hook: !!(slot && out[0].props[slot]), hookText: slot && out[0].props[slot] ? String(typeof out[0].props[slot] === "string" ? out[0].props[slot] : out[0].props[slot].text ?? "") : "", backdrop: shots.backdrop, organs: Object.keys(CAT.subjects).filter(k => CAT.subjects[k].group === "anatomy" && k !== "cell"), molecules: Object.keys(CAT.subjects).filter(k => CAT.subjects[k].group === "molecule"), fits: Object.keys(CAT.backdrops).filter(backdropFits), shots: out, captions: ts.flatMap(s => makeCaptions(s, wide)), peak: { t: peak.t }, scenes: ts.map((s, i) => ({ id: s.id, start: s.start, end: s.end, care: care(i), limits: scenes[i].limits || [] })),
  } };
}

/* ---------- camera moves. The planner's own choices are checked; the kit fills in the rest so that they pass too */
export const FIRST_MOVES = ["fast-push", "dolly-in", "orbit", "truck", "whip-pan", "crane", "pedestal", "tilt-reveal", "dolly-out"], STEADY_MOVES = ["truck", "pedestal", "tilt-reveal", "static-locked"];
export const moveQuota = n => Math.max(2, Math.ceil(0.3 * n));
function cameraPlan(out, metas, scenes, seed, bad, rehook, short) {
  const n = out.length, quota = moveQuota(n), used = {}, framing = m => CAT.cameraGuide[m].framing;
  const allowed = (s, i) => { let v = CAT.parts[s.part].props.camera.values; if (scenes[s.scene].care === "breathing" || s.props.subject === "lungs") v = v.filter(m => STEADY_MOVES.includes(m)); if (i === 0) v = v.filter(m => FIRST_MOVES.includes(m)); if (short) v = v.filter(m => m !== "static-locked"); return v; };   // a Short needs a change every 2 s, which a locked camera can't give
  const own = i => { if (i >= n) return undefined; const set = metas[i]?.s.props?.camera; if (set !== undefined) return set; const only = allowed(out[i], i); return only.length === 1 ? only[0] : undefined; };   // a part with one move has it chosen already
  const run = (i, f) => { let k = 0; for (let j = i - 1; j >= 0 && framing(out[j].camera) === f; j--) k++; return k; };
  out.forEach((s, i) => {
    const ok = allowed(s, i);
    if (s.camera !== undefined) { if (!ok.includes(s.camera)) bad(`${metas[i].where} camera: '${s.camera}' isn't allowed here. Choose one of: ${ok.join(", ")}`); }
    else { const r = (seed + i * 7) % ok.length, order = [...ok.slice(r), ...ok.slice(0, r)], only = i + 1 < n ? [...new Set(allowed(out[i + 1], i + 1).map(framing))] : [], fits = m => m !== out[i - 1]?.camera && m !== own(i + 1) && (used[m] || 0) < quota && run(i, framing(m)) < (only.length === 1 && only[0] === framing(m) ? 2 : 3) && (i !== rehook || framing(m) !== framing(out[i - 1].camera)); s.camera = order.find(fits) || order.find(m => m !== out[i - 1]?.camera) || order[0]; }
    used[s.camera] = (used[s.camera] || 0) + 1;
    if (i && s.camera === out[i - 1].camera) bad(`${metas[i].where} camera: '${s.camera}' twice in a row. Choose another move`);
    if (run(i, framing(s.camera)) >= 3) bad(`${metas[i].where} camera: 4 ${framing(s.camera)} shots in a row. Use a ${framing(s.camera) === "wide" ? "close" : "wide"} move here`);
    if (i === rehook && framing(s.camera) === framing(out[i - 1].camera)) bad(`${metas[i].where} camera: the re-hook shot needs the other framing from the shot before (${framing(out[i - 1].camera) === "wide" ? "close" : "wide"})`);
  });
  for (const [m, c] of Object.entries(used)) if (c > quota) bad(`shots: the '${m}' move is on ${c} shots, but each move may be on at most ${quota} of these ${n} shots`);
}

/** How much of the video is set inside the body, in an everyday or open place, and in each world. For the report */
export function placeShares(plan) {
  const out = { body: 0, place: 0, worlds: {} }; for (const s of plan.shots) { const len = (s.t1 - s.t0) / plan.T, kind = CAT.worldGuide[s.world]?.kind; out[kind === "body" ? "body" : "place"] += len; out.worlds[s.world] = (out.worlds[s.world] || 0) + len; }
  const round = v => +v.toFixed(3); return { body: round(out.body), place: round(out.place), worlds: Object.fromEntries(Object.entries(out.worlds).map(([k, v]) => [k, round(v)])) };
}
/** What this video looks like, for later videos to be compared with: its first world, its main world and all its worlds */
export function habit(plan) { const w = placeShares(plan).worlds; return { id: plan.id, first: plan.shots[0].world, main: Object.entries(w).sort((a, b) => b[1] - a[1])[0][0], worlds: Object.keys(w), backdrop: plan.backdrop }; }
/** the same, from an earlier video's shots.json (the producer keeps those) */
const fromShots = r => { const w = {}; for (const s of r.shots) { const x = s?.props?.world; if (typeof x === "string") w[x] = (w[x] || 0) + 1; } const names = Object.keys(w); return names.length ? { id: r.id, first: r.shots[0]?.props?.world, main: Object.entries(w).sort((a, b) => b[1] - a[1])[0][0], worlds: names, backdrop: r.backdrop } : { bad: true }; };
/** recent: earlier videos' habits, newest last. No background may become a fixed one from video to video */
export function readRecent(recent) {
  const out = { list: [], skipped: 0, damaged: !Array.isArray(recent) };
  for (const r of Array.isArray(recent) ? recent : []) {
    if (!r || typeof r !== "object" || Array.isArray(r)) out.damaged = true;
    else if (Array.isArray(r.shots)) { if (r.shots.some(s => !s || typeof s !== "object")) out.damaged = true; else { const h = fromShots(r); if (h.bad) out.skipped++; else out.list.push(h); } }   // an older shots.json with no worlds on its shots is skipped, not counted
    else if (typeof r.first === "string" && typeof r.main === "string" && Array.isArray(r.worlds)) out.list.push(r);
    else out.damaged = true;
  }
  return out;
}
/** recent: earlier videos. An entry with this video's own id is left out, so a re-render never compares a video with itself */
export function habitProblems(plan, recent) {
  const R = readRecent(recent); if (R.damaged) return ["recent: the list of earlier videos is damaged"];
  const me = habit(plan), past = R.list.filter(r => r.id === undefined || r.id !== plan.id), out = [], last = n => past.slice(-n);
  if (last(2).length === 2 && last(2).every(r => r.first === me.first)) out.push(`recent: the last 2 videos also opened in '${me.first}'. Open in a different world`);
  if (last(2).length === 2 && last(2).every(r => r.main === me.main)) out.push(`recent: '${me.main}' was also the main world of the last 2 videos. Use it less`);
  if (last(2).length === 2 && last(2).every(r => r.backdrop === me.backdrop) && plan.fits.length > 1) out.push(`recent: the last 2 videos also used the '${me.backdrop}' backdrop. Use ${plan.fits.filter(k => k !== me.backdrop).join(" or ")}`);
  if (last(1).some(r => r.worlds.length === me.worlds.length && r.worlds.every(w => me.worlds.includes(w)))) out.push("recent: this video uses exactly the same worlds as the last one. Change at least one");
  return out;
}
/** a world made of an organ's own smaller parts: the organ never sits inside it, or the parts look larger than the organ */
export const OWN_PARTS = { lungs: ["air-sacs"], liver: ["liver-tissue"], kidneys: ["kidney"], pancreas: ["pancreas-cells"], stomach: ["inside-stomach"], gut: ["inside-gut"], heart: ["inside-vessel"], brain: ["nerves"] };
/** A place with two layouts that mean different things: the scene's words choose, never the video's id (which seeds the free
 * choices, so the same shots saved under another id drew other cells). The pancreas shows its island of hormone cells, and
 * the enzyme cells alone only when the scene speaks of enzymes and of no hormone. The outside of a cell shows the kind of
 * receptor its scene names: 1 the many-pass kind (glucagon, GLP-1 and the like), 2 the two-part kind that crosses once on
 * each side (insulin and the like), 0 a plain one when the scene names neither kind or both. A signal shot is read by its own
 * signal and receptor words only, so a hormone named beside it never chooses (2026-12-27: the many-pass
 * receptor stood under a label that named insulin). undefined: the layouts mean the same */
const ENZYME = /\b(?:enzymes?|digestive juices?|acinar|lipase|amylase|trypsin)\b/i, HORMONE = /\b(?:hormon\w*|insulin|glucagon|amylin|somatostatin|islets?|beta cells?|alpha cells?)\b/i;
const MANY_PASS = /\b(?:glucagon|glp[- ]?1|gip|amylin|incretins?|semaglutide|tirzepatide|liraglutide|dulaglutide|exenatide|adrenaline|epinephrine|ghrelin|histamine)\b/i, TWO_PART = /\b(?:insulin|igf(?:[- ]?1)?)\b/i;
export const placeView = (world, text) => (world === "pancreas-cells" ? (ENZYME.test(text) && !HORMONE.test(text) ? 1 : 0) : world === "cell-surface" ? (MANY_PASS.test(text) === TWO_PART.test(text) ? 0 : MANY_PASS.test(text) ? 1 : 2) : undefined);
/** Every piece of text each shot may draw: its own phrases, its scene's limits and the fixed labels. */
export function allowedText(plan) {
  const fixed = CAT.fixedLabels.map(squash), walk = o => (Array.isArray(o) ? o.flatMap(walk) : o && typeof o === "object" ? [...(typeof o.text === "string" ? [o.text] : []), ...Object.entries(o).filter(([k, v]) => k !== "text" || typeof v !== "string").flatMap(([, v]) => walk(v))] : []);
  return plan.shots.map(s => [...fixed, ...walk(s.props).map(squash), ...s.limits.map(squash), ...(s.props.unit ? [squash(s.props.unit)] : [])]);
}
