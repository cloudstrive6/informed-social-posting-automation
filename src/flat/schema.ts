/** The strict JSON each flat space agent must return. Code checks every answer again: schemaProblems() must find nothing. */

import { BEATS, FRAMEWORK_NAMES, type Framework } from "./settings.js";

export type Schema = Record<string, any>;

const str = { type: "string", maxLength: 2000 };
const text = (minLength: number, maxLength = 2000) => ({ type: "string", minLength, maxLength });
const bool = { type: "boolean" };
const num = (minimum: number, maximum: number) => ({ type: "number", minimum, maximum });
const oneOf = (...e: string[]) => ({ type: "string", enum: e });
const list = (items: Schema, minItems = 0, maxItems = 60) => ({ type: "array", items, minItems, maxItems });
const obj = (properties: Record<string, Schema>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

const KNOWN = ["type", "properties", "required", "additionalProperties", "items", "enum", "minItems", "maxItems", "minLength", "maxLength", "minimum", "maximum"];

/** Every way a value breaks its schema. Only what the schemas below use is supported; anything else is a problem. */
export function schemaProblems(v: unknown, s: Schema, at = "answer"): string[] {
  const odd = Object.keys(s).filter(k => !KNOWN.includes(k));
  if (odd.length) return [`${at}: the schema uses ${odd.join(", ")}`];
  switch (s.type) {
    case "string":
      if (typeof v !== "string") return [`${at} isn't text`];
      if (s.enum && !s.enum.includes(v)) return [`${at} isn't one of the allowed values`];
      if (v.trim().length < (s.minLength ?? 0)) return [`${at} is empty or too short`];
      return v.length > (s.maxLength ?? Infinity) ? [`${at} is too long`] : [];
    case "boolean": return typeof v === "boolean" ? [] : [`${at} isn't true or false`];
    case "number":
      return typeof v === "number" && Number.isFinite(v) && v >= (s.minimum ?? -Infinity) && v <= (s.maximum ?? Infinity) ? [] : [`${at} isn't a number in range`];
    case "array":
      if (!Array.isArray(v)) return [`${at} isn't a list`];
      if (v.length < (s.minItems ?? 0) || v.length > (s.maxItems ?? Infinity)) return [`${at} has ${v.length} entries`];
      return v.flatMap((x, i) => schemaProblems(x, s.items, `${at}[${i}]`));
    case "object": {
      if (!v || typeof v !== "object" || Array.isArray(v)) return [`${at} isn't an object`];
      const o = v as Record<string, unknown>;
      return [
        ...s.required.filter((k: string) => !Object.hasOwn(o, k)).map((k: string) => `${at}.${k} is missing`),
        ...Object.keys(o).flatMap(k => (Object.hasOwn(s.properties, k) ? schemaProblems(o[k], s.properties[k], `${at}.${k}`) : [`${at} has an extra field`])),
      ];
    }
    default: return [`${at}: unknown schema type`];
  }
}

// ---------- planning ----------

export interface Topic {
  topic: string; angle: string; working_title: string; target_keyword: string; pillar: string; why: string;
  trend_stage: "emerging" | "rising" | "peaking" | "evergreen";
  /** "After this, someone taking or considering X will understand Y about Z." */
  sentence: string;
  /** the medicine named in the title, or "" */
  medicine: string;
  name_reason: "no_name" | "answer_is_specific" | "answers_a_real_question_about_it";
  /** parts of the kit that can show it */
  parts: string[];
}
export const topicsSchema = obj({
  topics: list(obj({
    topic: text(8, 300), angle: text(8, 1200), working_title: text(8, 100), target_keyword: text(3, 100), pillar: text(2, 60), why: text(3, 600),
    trend_stage: oneOf("emerging", "rising", "peaking", "evergreen"),
    sentence: text(30, 400), medicine: str, name_reason: oneOf("no_name", "answer_is_specific", "answers_a_real_question_about_it"),
    parts: list(text(1, 80), 2, 20),
  }), 0, 4), // No supported proposal is a hold, never an approval.
});
export interface TopicCheck {
  verdict: "approve" | "reject";
  sentence_ok: boolean; name_ok: boolean; new_for_channel: boolean; can_be_shown: boolean; safe: boolean;
  sources: { title: string; url: string }[]; why: string;
}
export const topicCheckSchema = obj({
  verdict: oneOf("approve", "reject"), sentence_ok: bool, name_ok: bool, new_for_channel: bool, can_be_shown: bool, safe: bool,
  sources: list(obj({ title: text(3, 300), url: text(10, 500) }), 0, 10), why: text(3, 1200),
});

// ---------- script ----------

/** The music mixer reads this instead of guessing from the words (CARE in python/flat_mix.py). Only "none" scenes have hits. */
export const CARE = ["none", "warning", "advice", "urgent", "breathing"] as const;
export type Care = (typeof CARE)[number];
export interface Scene {
  id: string; text: string; limits: string[]; care: Care;
  /** the whole cause a warning or urgent scene names, word for word from its text, or "" */
  cause: string;
  /** the scene this one corrects, or "" */
  corrects: string;
  /** builder format only: what to do, word for word from an urgent scene's text (optional in a warning), or "" */
  action?: string;
}
/** One place that shows a sentence: a world from the catalogue, and a subject in it ("" for none). */
/** pose (2026-12-21): a person does what the line says (the kit's `person` part), with no subject; only when the writer is offered poses */
export interface Picture { world: string; subject: string; pose?: string }
/** The builder format: one numbered spoken sentence, in its scene, with the pictures that show it (one for each shot it may need). */
export interface Line { n: number; scene: string; text: string; pictures: Picture[] }
/** The writer's own count of its script, printed with it. Code counts again. */
export interface Audit { words: number; counted_words: number; sentences: number; scenes: number }
export interface Draft {
  title: string; sentence: string; medicines: string[];
  /** the script framework (FRAMEWORKS in settings.ts), and each scene's beat in it, in scene order */
  framework: Framework;
  beats: { scene: string; beat: string }[];
  /** up to 6 words copied exactly from scene 1, for the on-screen hook text. "" when scene 1 is a myth or is corrected later */
  hook_text: string;
  /** a Short's one mid re-hook scene ("" in a long video) */
  rehook_scene: string;
  /** a long video's re-hook scenes, in order (empty in a Short) */
  rehooks: string[];
  /** the scene that ends the first answer */
  answer_scene: string;
  /** the safety line every post puts near its start, word for word from a warning or urgent scene, or "" if there's no warning */
  key_warning: string;
  scenes: Scene[];
  /** one answer for each earlier finding */
  settled: { finding: string; how: string }[];
  /** a Short in the builder format (src/flat/build.ts): every spoken sentence, numbered, with its pictures */
  lines?: Line[];
  audit?: Audit;
}
export const draftSchema = obj({
  title: text(8, 100), sentence: text(30, 400), medicines: list(text(2, 40), 0, 6),
  framework: oneOf(...FRAMEWORK_NAMES), beats: list(obj({ scene: text(2, 5), beat: oneOf(...BEATS) }), 1, 140),
  hook_text: { type: "string", maxLength: 80 }, rehook_scene: { type: "string", maxLength: 5 }, rehooks: list(text(2, 5), 0, 40),
  answer_scene: text(2, 5), key_warning: str,
  scenes: list(obj({ id: text(2, 5), text: text(2, 400), limits: list(text(3, 120), 0, 4), care: oneOf(...CARE), cause: str, corrects: str }), 1, 140),
  settled: list(obj({ finding: text(2, 8), how: text(3, 600) }), 0, 200),
});

/**
 * What the writer returns for a Short: the builder format. The spoken words are written once, as numbered `lines`, one
 * sentence each, and each scene's text is its lines joined (draftFromLines), so the two can never differ. Each scene names
 * its framework beat, and each line the pictures that show it, from the catalogue's own names.
 */
export interface ShortDraft extends Omit<Draft, "scenes" | "beats" | "rehooks" | "rehook_scene" | "lines" | "audit"> {
  /** a Short's one re-hook scene. A long video's answer has no such field */
  rehook_scene?: string;
  scenes: (Omit<Scene, "text"> & { beat: string; action: string })[]; lines: Line[]; audit: Audit;
  /** a long video's re-hook scenes, in order. A Short has none, and names its one re-hook in rehook_scene */
  rehooks?: string[];
}
/** poses: the kit's person poses the writer may use ("" for none). Left empty, a picture has no pose field, as before */
export const shortDraftSchema = (worlds: string[], subjects: string[], kind: "short" | "long" = "short", poses: readonly string[] = []) => { const picture = obj({ world: oneOf(...worlds), subject: oneOf("", ...subjects), ...(poses.length ? { pose: oneOf("", ...poses) } : {}) }); return kind === "long" ? obj({
  title: text(8, 100), sentence: text(30, 400), medicines: list(text(2, 40), 0, 6),
  framework: oneOf(...FRAMEWORK_NAMES),
  hook_text: { type: "string", maxLength: 80 }, rehooks: list(text(2, 5), 0, 40), answer_scene: text(2, 5), key_warning: str,
  scenes: list(obj({ id: text(2, 5), beat: oneOf(...BEATS), care: oneOf(...CARE), limits: list(text(3, 120), 0, 4), cause: str, corrects: str, action: str }), 1, 140),
  lines: list(obj({ n: num(1, 320), scene: text(2, 5), text: text(2, 400), pictures: list(picture, 1, 3) }), 1, 320),
  audit: obj({ words: num(0, 4000), counted_words: num(0, 4000), sentences: num(0, 320), scenes: num(0, 140) }),
  settled: list(obj({ finding: text(2, 8), how: text(3, 600) }), 0, 200),
}) : obj({
  title: text(8, 100), sentence: text(30, 400), medicines: list(text(2, 40), 0, 6),
  framework: oneOf(...FRAMEWORK_NAMES),
  hook_text: { type: "string", maxLength: 80 }, rehook_scene: text(2, 5), answer_scene: text(2, 5), key_warning: str,
  scenes: list(obj({ id: text(2, 5), beat: oneOf(...BEATS), care: oneOf(...CARE), limits: list(text(3, 120), 0, 4), cause: str, corrects: str, action: str }), 1, 140),
  lines: list(obj({ n: num(1, 320), scene: text(2, 5), text: text(2, 400), pictures: list(picture, 1, 3) }), 1, 320),
  audit: obj({ words: num(0, 4000), counted_words: num(0, 4000), sentences: num(0, 320), scenes: num(0, 140) }),
  settled: list(obj({ finding: text(2, 8), how: text(3, 600) }), 0, 200),
}); };
/** The builder format as the draft every check reads. A scene's text is its lines, in order, joined by one space. */
export function draftFromLines(r: ShortDraft): Draft {
  const { scenes, lines, audit, ...rest } = r;
  return {
    ...rest, rehook_scene: rest.rehook_scene ?? "", rehooks: rest.rehooks ?? [], beats: scenes.map(s => ({ scene: s.id, beat: s.beat })),
    scenes: scenes.map(({ beat: _b, action, ...s }) => ({ ...s, text: lines.filter(l => l.scene === s.id).map(l => l.text.trim()).join(" "), ...(action ? { action } : {}) })),
    // a picture with no person ("" pose) is kept as it was before poses were offered, so a script with no person is unchanged
    lines: lines.map(l => ({ ...l, text: l.text.trim(), ...(l.pictures ? { pictures: l.pictures.map(({ pose, ...x }) => (pose ? { ...x, pose } : x)) } : {}) })), audit,
  };
}
/** A draft back in the writer's own format, to show it its last answer. */
export function linesFromDraft(d: Draft): ShortDraft {
  const { scenes, beats, rehooks, rehook_scene, lines, audit, ...rest } = d;
  return {
    // a long video lists its re-hooks and has no rehook_scene, as its own answer format does
    ...rest, ...(rehooks?.length ? { rehooks } : { rehook_scene }), scenes: scenes.map(({ text: _t, action, ...s }) => ({ ...s, beat: beats.find(b => b.scene === s.id)?.beat ?? "", action: action ?? "" })),
    lines: lines ?? [], audit: audit ?? { words: 0, counted_words: 0, sentences: 0, scenes: 0 },
  };
}

export type Severity = "must" | "should" | "tiny";
const severity = oneOf("must", "should", "tiny");
/** Everything a checker raised about the words. Code makes the id, and an entry is never removed. */
export interface Finding { id: string; from: string; line: string; severity: Severity; problem: string; fix: string }
export interface Settled { finding: string; how: "fixed" | "no_longer_applies" | "still_open"; why: string }
const settled = list(obj({ finding: text(2, 8), how: oneOf("fixed", "no_longer_applies", "still_open"), why: text(10, 1200) }), 0, 200);

export interface ClaimCheck {
  scene: string; text: string;
  result: "supported" | "inference" | "conflict_explained" | "conflict" | "unsupported" | "unchecked" | "question" | "advice" | "no_claim";
  sources: { title: string; url: string; supports: string }[];
  /** what it looked for that could show the claim is wrong, and what it found */
  against: string;
  /** why an inference or a conflict is still fair to say */
  explained: string;
  limits: string; wrong_readings: string;
}
/**
 * The answer to the one medicine-action question (2026-12-16): every sentence that tells or invites the viewer to start,
 * stop, skip, delay, change or resize a medicine or a dose, even as a question, a permission, a tip or a report of what
 * others say. `where`: a scene id, "title" or "hook" in the fact check; a post name, "title", "cover", "tags" or "spoken" in
 * the trust check. An empty list means none. This, not the regex in words.ts, is the gate.
 */
export interface MedicineAction { where: string; text: string; why: string }
export const medicineActions = list(obj({ where: text(2, 40), text: text(2, 600), why: text(5, 600) }), 0, 40);
export interface FactResult {
  verdict: "PASS" | "REVISE" | "HOLD"; claims: ClaimCheck[]; care: { scene: string; care: Care }[];
  medicine_actions: MedicineAction[];
  /** one for each scene reworded for the voice */
  rewordings: { scene: string; meaning: "same" | "changed"; why: string }[];
  findings: Omit<Finding, "id" | "from">[]; settled: Settled[];
  /** only where the advice line isn't in every video: is this about something people take? Anything but "no" keeps the line */
  taken?: { answer: "yes" | "no" | "unsure"; why: string };
}
const careList = list(obj({ scene: text(2, 5), care: oneOf(...CARE) }), 1, 140);
/** What a hero film's maker gets beside the script: each scene's label, its one word to stress, and how things really look. */
export interface SceneNotes { scenes: { scene: string; label: string; stress: string }[]; picture_facts: { fact: string; source: string }[] }
export const sceneNotesSchema = obj({
  scenes: list(obj({ scene: text(2, 5), label: text(2, 26), stress: text(1, 40) }), 1, 140),
  picture_facts: list(obj({ fact: text(15, 400), source: text(10, 500) }), 3, 12),
});

/** The independent look at a hero film's labels, before anything is paid for. */
export interface LabelCheck { labels: { scene: string; result: "pass" | "fail"; why: string }[] }
export const labelCheckSchema = obj({ labels: list(obj({ scene: text(2, 5), result: oneOf("pass", "fail"), why: str }), 1, 20) });

const factFields = {
  verdict: oneOf("PASS", "REVISE", "HOLD"),
  claims: list(obj({
    scene: text(2, 5), text: text(2, 400),
    result: oneOf("supported", "inference", "conflict_explained", "conflict", "unsupported", "unchecked", "question", "advice", "no_claim"),
    sources: list(obj({ title: text(3, 300), url: text(10, 500), supports: text(5, 800) }), 0, 6),
    against: str, explained: str, limits: str, wrong_readings: str,
  }), 1, 400),
  care: careList,
  medicine_actions: medicineActions,
  rewordings: list(obj({ scene: text(2, 5), meaning: oneOf("same", "changed"), why: text(10, 800) }), 0, 140),
  findings: list(obj({ line: text(2, 400), severity, problem: text(5, 1500), fix: text(3, 1500) }), 0, 60),
  settled,
};
export const factSchema = obj(factFields);
/** The same check, with the question that decides whether a script may leave the advice line out. */
export const factTakenSchema = obj({ ...factFields, taken: obj({ answer: oneOf("yes", "no", "unsure"), why: text(5, 400) }) });

// ---------- shots and post text ----------

export interface Shot { id: string; scene: string; at: number; part: string; props: Record<string, unknown> }
/** `peak` is the one spoken word where the video peaks. The kit's validator decides whether it's a good place. */
export interface Shots { format: string; peak: { scene: string; at: number }; shots: Shot[]; [choice: string]: unknown }
/** Props and any other choices come as JSON text, because only the catalogue names them. The kit's validator checks them. */
export const shotsSchema = obj({
  choices_json: text(2, 500),
  peak: obj({ scene: text(2, 5), at: num(0, 60) }),
  shots: list(obj({ id: text(1, 12), scene: text(2, 5), at: num(0, 60), part: text(2, 80), props_json: text(2, 1500) }), 2, 500),
});

export interface PostText {
  title: string; description: string; tags: string[];
  social: { youtube_short_title: string; youtube_short_description: string; instagram_caption: string; tiktok_caption: string; facebook_caption: string };
  cover: { words: string; shot: string };
  /** the caption whose moment TikTok shows as its cover, word for word; "" or missing: the first frame */
  tiktok_cover?: string;
}
export const postSchema = obj({
  title: text(8, 100), description: { type: "string", maxLength: 4900 }, tags: list(text(2, 60), 1, 15),
  social: obj({
    youtube_short_title: str, youtube_short_description: str, instagram_caption: { type: "string", maxLength: 2200 },
    tiktok_caption: str, facebook_caption: { type: "string", maxLength: 5000 },
  }),
  cover: obj({ words: text(2, 60), shot: text(1, 12) }), tiktok_cover: { type: "string", maxLength: 80 },
});

// ---------- final checks ----------

/** What a fix may change. "none": no writer or planner can fix it, so the piece is skipped. */
export type FixTarget = "script" | "shots" | "post" | "none";
export interface Issue extends Omit<Finding, "id" | "from"> { target: FixTarget; /** the checker's own answer: is the same fault also in the video? Only a clear "no" lets a fresh post text answer the finding (checks.ts aboutPost) */ also_in_video?: string }
const alsoInVideo = oneOf("yes", "no", "unsure");
const issues = list(obj({ line: text(2, 400), severity, problem: text(5, 1500), fix: text(3, 1500), target: oneOf("script", "shots", "post", "none"), also_in_video: alsoInVideo }), 0, 40);
const passFail = oneOf("pass", "fail");

export const MEDICAL_PARTS = ["spoken_words", "captions", "on_screen_words", "pictures_and_changes", "sources_and_claims", "post_text", "title_and_cover"] as const;
export interface MedicalResult { verdict: "PASS" | "REVISE" | "HOLD"; looked_at: { part: string; result: "pass" | "fail"; evidence: string }[]; care: { scene: string; care: Care }[]; issues: Issue[]; settled: Settled[]; old_answers?: OldAnswer[] }
export const medicalSchema = obj({
  verdict: oneOf("PASS", "REVISE", "HOLD"),
  looked_at: list(obj({ part: oneOf(...MEDICAL_PARTS), result: passFail, evidence: text(10, 2000) }), MEDICAL_PARTS.length, MEDICAL_PARTS.length),
  care: careList, issues, settled,
});

export const PICTURE_LINES = ["text_and_spelling", "cut_off_parts", "overlap_and_see_through", "joins_and_gaps", "missing_or_floating_parts",
  "jumps_and_pops", "scene_changes", "labels_and_pointers", "molecules", "captions", "medicine_and_bodies"] as const;
/** Times are seconds from the start of the clip. x, y, w and h are pixels in the full-size video. */
export interface Fault { start: number; end: number; x: number; y: number; w: number; h: number; severity: Severity; what: string; fix: string }
export interface PictureResult {
  clips: { clip: string; checklist: { line: string; answer: string }[]; faults: Fault[] }[];
  loop: { result: "clean" | "fault" | "not_shown"; why: string };
}
export const pictureSchema = obj({
  clips: list(obj({
    clip: text(4, 12),
    checklist: list(obj({ line: oneOf(...PICTURE_LINES), answer: text(4, 600) }), PICTURE_LINES.length, PICTURE_LINES.length),
    faults: list(obj({ start: num(0, 120), end: num(0, 120), x: num(0, 2000), y: num(0, 2000), w: num(1, 2000), h: num(1, 2000), severity, what: text(5, 600), fix: text(3, 600) }), 0, 12),
  }), 1, 8),
  loop: obj({ result: oneOf("clean", "fault", "not_shown"), why: text(3, 800) }),
});

/**
 * The frame accuracy rubric (coordinator, 2026-12-08): what a medical illustrator checks in every sampled frame. Each line
 * is answered once per call. A must-fix holds the piece; should-fix items are only recorded.
 */
export const ANATOMY_LINES = ["organ_shape_place_count", "vessels_and_entry", "airway", "scale", "cell_types", "molecules", "body_location", "matches_words"] as const;
export interface AnatomyIssue { at: number; frame: string; line: (typeof ANATOMY_LINES)[number]; severity: Severity; problem: string; fix: string; target: Exclude<FixTarget, "post"> }
export interface AnatomyResult { checklist: { line: string; result: "pass" | "fail"; answer: string }[]; issues: AnatomyIssue[] }
export const anatomySchema = obj({
  checklist: list(obj({ line: oneOf(...ANATOMY_LINES), result: passFail, answer: text(10, 1500) }), ANATOMY_LINES.length, ANATOMY_LINES.length),
  issues: list(obj({ at: num(0, 2000), frame: text(1, 12), line: oneOf(...ANATOMY_LINES), severity, problem: text(5, 1500), fix: text(3, 1500), target: oneOf("script", "shots", "none") }), 0, 40),
});

export interface CopyResult {
  posts: { post: string; facts: string; trust: string; cuts: string; settings: string; evidence: string }[];
  cover: { result: string; evidence: string }; issues: Issue[];
  /** one entry for each finding a post-only round is for. Without such a round the list is empty */
  settled: Settled[]; old_answers?: OldAnswer[];
}
export const copySchema = obj({
  posts: list(obj({ post: text(3, 40), facts: passFail, trust: passFail, cuts: passFail, settings: passFail, evidence: text(10, 1500) }), 1, 6),
  cover: obj({ result: passFail, evidence: text(10, 1500) }),
  issues, settled,
});

export const TRUST_LINES = ["title_matches", "cover_matches", "opening_matches", "safety", "copied_work", "privacy", "ai_label", "platform_rules", "channel_never_list"] as const;
export interface Answer { issue: string; decision: "no_problem" | "note" | "blocker"; why: string }
export interface TrustResult {
  lines: { line: string; result: string; evidence: string }[];
  /** one entry for each numbered rule in the private trust gate */
  gate: { rule: number; result: string; evidence: string }[];
  answers: Answer[]; issues: Issue[];
  medicine_actions: (MedicineAction & { also_in_video?: string })[]; old_answers?: OldAnswer[];
}
const answers = list(obj({ issue: text(2, 12), decision: oneOf("no_problem", "note", "blocker"), why: text(10, 1500) }), 0, 400);
export const trustSchema = obj({
  lines: list(obj({ line: oneOf(...TRUST_LINES), result: passFail, evidence: text(10, 1500) }), TRUST_LINES.length, TRUST_LINES.length),
  gate: list(obj({ rule: num(1, 40), result: passFail, evidence: text(10, 1500) }), 1, 40),
  answers, issues, medicine_actions: list(obj({ where: text(2, 40), text: text(2, 600), why: text(5, 600), also_in_video: alsoInVideo }), 0, 40),
});
export const followupSchema = obj({ answers });
/** One answer for each finding saved before `also_in_video`, by its id (checks.ts reaskOld). */
export interface OldAnswer { finding: string; also_in_video: string }
/** A check's schema with those answers, for the one time they are asked. */
export const withOldAnswers = (s: typeof medicalSchema | typeof copySchema | typeof trustSchema) => obj({ ...s.properties, old_answers: list(obj({ finding: text(2, 12), also_in_video: alsoInVideo }), 1, 60) });

// ---------- scores and lessons ----------

export const BANDS = ["under", "median", "over", "breakout"] as const;
export const predictionSchema = obj({ band: oneOf(...BANDS), p: obj(Object.fromEntries(BANDS.map(b => [b, num(0, 1)]))), bet: text(5, 300) });

export const panelSchema = (viewers: number) => obj({
  viewers: list(obj({
    profile: text(10, 600),
    watching: obj({ at_1s: bool, at_3s: bool, at_30s: bool, at_end: bool, why: text(3, 500) }),
    feeling: obj({ what: text(3, 200), strength: num(1, 5), when: text(1, 60) }),
    share: obj({ would: bool, who_and_message: text(2, 500) }),
    comment: obj({ would: bool, text: text(2, 500) }),
    confused_or_misread: text(2, 800),
  }), viewers, viewers),
});
export interface Review { scores: Record<string, number>; notes: Record<string, string>; trust_issues: string[]; lessons: { area: string; change: string }[] }
/** The areas come from the private rubric. The agent never sees the pass score or the floors. */
export const reviewSchema = (areas: string[]) => obj({
  scores: obj(Object.fromEntries(areas.map(a => [a, num(1, 5)]))),
  notes: obj(Object.fromEntries(areas.map(a => [a, text(20, 2500)]))),
  trust_issues: list(text(10, 800), 0, 20),
  lessons: list(obj({ area: oneOf(...areas), change: text(10, 400) }), 0, 5),
});
export const VISUAL_AREAS = ["look", "clarity", "composition", "motion", "consistency", "finish", "sync", "originality", "opening_frame"];
export const visualSchema = obj({
  scores: obj(Object.fromEntries(VISUAL_AREAS.map(a => [a, num(1, 5)]))),
  reasons: obj(Object.fromEntries(VISUAL_AREAS.map(a => [a, text(10, 1200)]))),
  trust_issues: list(text(10, 800), 0, 10),
});
export interface Lesson { id: string; area: string; for: "script" | "shots"; rule: string; before: number; from: string; made: string }
export const lessonsSchema = (areas: string[]) => obj({ lessons: list(obj({ area: oneOf(...areas), for: oneOf("script", "shots"), rule: text(15, 200) }), 0, 5) });
export const lessonCheckSchema = obj({ checks: list(obj({ n: num(0, 10), keep: bool, why: text(3, 400) }), 0, 5) });
