// No two videos get the same person. design_facts() in people.py describes a person in a few plain facts; this compares them.
const far = (a, b) => Math.hypot(...[0, 1, 2].map(i => (a?.[i] ?? 0) - (b?.[i] ?? 0)));
/** The ways two people are alike, out of six. Five or more is the same person to a viewer. */
export function alike(a, b) {
  const out = [];
  if (Math.abs(a.gender - b.gender) < 0.35 && Math.abs(a.age - b.age) < 12) out.push('age and sex');
  if (far(a.skin, b.skin) < 0.12) out.push('skin');
  if (Math.abs(a.height - b.height) < 0.07 && Math.abs(a.weight - b.weight) < 0.14) out.push('build');
  if (far(a.hair.colour, b.hair.colour) < 0.10 && a.hair.texture === b.hair.texture) out.push('hair');
  if (Math.abs(a.hair.length - b.hair.length) < 0.10 && a.hair.beard === b.hair.beard) out.push('hair length and beard');
  if (far(a.top.colour, b.top.colour) < 0.16) out.push('top');
  return out;
}
const N = v => typeof v === 'number' && Number.isFinite(v), C = v => Array.isArray(v) && v.length === 3 && v.every(N);
/** Only these plain facts are ever kept or read. A damaged record gives undefined. */
export function clean(p) {
  if (!p || !N(p.gender) || !N(p.age) || !N(p.height) || !N(p.weight) || !C(p.skin) || !C(p.hair?.colour) || !N(p.hair.length) || !C(p.top?.colour) || !C(p.low?.colour)) return undefined;
  return { gender: p.gender, age: p.age, height: p.height, weight: p.weight, skin: p.skin, hair: { colour: p.hair.colour, texture: ['smooth', 'curly', 'back'].includes(p.hair.texture) ? p.hair.texture : 'smooth', length: p.hair.length, beard: p.hair.beard === true }, top: { colour: p.top.colour, sleeve: N(p.top.sleeve) ? p.top.sleeve : 1 }, low: { kind: p.low.kind === 'skirt' ? 'skirt' : 'trousers', colour: p.low.colour } };
}
export function repeats(person, recent) {
  const me = clean(person); if (!me) return [];
  for (const r of recent) { const o = clean(r); if (!o) continue; const same = alike(me, o); if (same.length >= 5) return [`the person is too close to one in a recent video (${same.join(', ')} are nearly the same). Design a different person: change their age, build, hair and clothes`]; }
  return [];
}
