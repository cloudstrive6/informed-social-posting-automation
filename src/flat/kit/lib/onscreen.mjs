// The list of everything that's drawn as text, for the medical check. It's built from what each frame draws, never from shots.json.
//   caption  each caption card, word for word. Together, a scene's cards are its whole script, so nothing else may be a caption or a line
//   limit    each limit, for every scene it's shown in
//   label    every other word: titles, tags, notes, numbers, axis text, fixed labels and the letters on atoms
// The kit never draws a "line" (a large line that replaces the captions), because its captions never stop.
import { squash } from "./text.mjs";

const base = id => String(id).split("#")[0], row = id => Number(String(id).split("#")[1] || 0), SEEN = 0.02, GONE = 6 /* frames */, low = s => squash(s).toLowerCase();

export class OnScreen {
  constructor(plan) { this.plan = plan; this.items = new Map(); this.problems = []; this.frames = 0; }
  /** the scene at a frame: the last one whose shot has started */
  sceneAt(i) { const s = this.plan.shots.filter(x => x.t0 <= i / 60 + 1e-6).at(-1) || this.plan.shots[0]; return this.plan.scenes[s.scene].id; }
  put(key, kind, scene, parts, i) {
    let q = this.items.get(key);
    if (q && kind !== "caption" && i - q.last > GONE) { this.items.delete(key); this.items.set(`${key}@${q.first}`, q); q = null; }   // it left the screen and has come back (a limit when the video loops): each time it's up is its own row, so no row covers the time between
    if (!q) { this.items.set(key, { kind, scene, parts: parts.map(x => [...x]), first: i, last: i }); return; }
    q.last = i; for (const [n, s] of parts) { const old = q.parts.find(p => p[0] === n); if (!old) q.parts.push([n, s]); else if (old[1] !== s) this.put(`${key}~${s}`, kind, scene, [[n, s]], i); }   // the same place now says something else, so it's listed separately
  }
  frame(i, rec) {
    this.frames++; const caps = rec.filter(r => r.k === "cap"), blocks = new Map(), limits = rec.filter(r => r.k === "text" && r.role === "limit" && r.a > SEEN);
    if (caps.length) this.put(`cap|${caps[0].card}`, "caption", this.plan.captions[caps[0].card]?.scene ?? this.sceneAt(i), caps.map(c => [c.n, c.s]), i);
    for (const r of rec) if (r.k === "text" && r.role !== "limit" && (r.seen ?? r.a) > SEEN) { const k = `${r.sh ?? "-"}|${base(r.id)}`; (blocks.get(k) || blocks.set(k, []).get(k)).push([row(r.id), r.s]); }
    for (const [k, parts] of blocks) { const sh = k.split("|")[0], s = sh === "loop" ? 0 : Number(sh); this.put(`label|${k}`, "label", Number.isInteger(s) && this.plan.shots[s] ? this.plan.scenes[this.plan.shots[s].scene].id : this.sceneAt(i), parts, i); }
    for (const m of rec.filter(r => r.k === "mol" && r.a > SEEN)) this.put(`atoms|${m.sh}|${m.type}`, "label", this.sceneAt(i), [[0, m.atoms.map(a => a.el).join(" ")]], i);
    if (limits.length) {                                   // rows of the box, matched to the limits it's showing now. One that stays up is listed for every scene it covers
      const text = squash([...limits].sort((a, b) => a.y - b.y).map(r => r.s).join("")), here = this.sceneAt(i), all = [...new Set(this.plan.scenes.flatMap(s => s.limits))].filter(l => text.includes(squash(l)));
      let left = text; for (const l of all) left = left.replace(squash(l), ""); if (left) this.put(`limit|odd|${left}`, "limit", here, [[0, limits.map(r => r.s).join(" ")]], i);
      for (const l of all) { const own = this.plan.scenes.filter(s => s.limits.includes(l)), t = i / 60, near = own.find(s => s.id === here) || own.sort((a, b) => Math.max(a.start - t, t - a.end) - Math.max(b.start - t, t - b.end))[0]; this.put(`limit|${near.id}|${l}`, "limit", near.id, [[0, l]], i); }
    }
  }
  finish() {
    const ends = this.plan.N, list = [...this.items.entries()].map(([key, q]) => ({ key, kind: q.kind, scene: q.scene, text: q.parts.sort((a, b) => a[0] - b[0]).map(p => p[1]).join(" "), start: +(q.first / 60).toFixed(3), end: +((q.last + 1) / 60).toFixed(3) }));
    for (const s of this.plan.scenes) for (const l of s.limits) if (!list.some(x => x.kind === "limit" && x.scene === s.id && squash(x.text) === squash(l))) this.problems.push({ msg: "a limit is missing from the list", first: Math.round(s.start * 60) });
    for (const s of this.plan.scenes) { const want = low(this.plan.captions.filter(c => c.scene === s.id).flatMap(c => c.words.map(w => w.w)).join("")), got = low(list.filter(x => x.kind === "caption" && x.scene === s.id).sort((a, b) => a.start - b.start).map(x => x.text).join("")); if (want !== got) this.problems.push({ msg: "the listed captions aren't the script's words", first: Math.round(s.start * 60) }); }
    if (this.frames !== ends) this.problems.push({ msg: "the list doesn't cover every frame", first: 0 });
    return list.sort((a, b) => a.start - b.start || a.kind.localeCompare(b.kind)).map(({ key, ...q }) => q);
  }
}
/** words: every piece of text really painted on frame i. Returns how many aren't in the list at that time */
export function unlisted(list, words, i) {
  const t = i / 60, live = list.filter(x => t > x.start - 0.051 && t < x.end + 0.051).map(x => low(x.text)); return words.filter(w => low(w) && !live.some(x => x.includes(low(w)))).length;
}
/** Every per-frame check must have looked at every frame. counts: how many each one looked at. Returns the lowest, or a problem */
export function framesChecked(frames, counts) {
  const least = Math.min(...Object.values(counts)), short = Object.entries(counts).filter(([, n]) => n !== frames).map(([k]) => k);
  return { checked: Number.isInteger(least) ? least : 0, problems: short.map(k => `all-frames: the ${k} looked at ${counts[k]} of ${frames} frames`) };
}
