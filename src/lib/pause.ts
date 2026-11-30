/**
 * Paused formats (config.paused). One check that planning, replacements, the publisher, repairs and the watchdog all
 * obey, so nothing "fixes" a pause the owner asked for. Tested in scripts/pause-selftest.ts.
 *
 * It fails closed:
 * - A missing or damaged `paused` block pauses everything.
 * - A Short or long video runs only if its format is in paused.approvedFormats and not in paused.formats, even when
 *   paused.formats is empty. Blank, misspelled or unexpected formats are never approved.
 * - A carousel can only be image slides, posted as one of CAROUSEL_POSTS. Anything else labelled "carousel" (a video
 *   file or slide, any YouTube post, a Short, Reel or long post) is paused, because posting and the watchdog follow
 *   each post's platform and format, not the item's kind.
 * To un-pause flat-vector, the owner moves it from paused.formats to paused.approvedFormats. Never put a format here
 * that has its own publisher (flat-space): this pipeline would post it without that publisher's checks.
 */
import { config } from "./config.js";

export type Kind = "long" | "short" | "carousel";
export interface PauseItem {
  kind: Kind; format?: string;
  posts?: { platform: string; format: string }[];
  media?: { video?: string; slides?: string[] };
  image_urls?: string[];
}

/** The original HyperFrames "Flat vector health explainer" made every Short and long video without a format field. */
export const formatOf = (i: { kind: Kind; format?: string }): string => {
  const f = typeof i.format === "string" ? i.format.trim() : "";
  return f || (i.kind === "carousel" ? "carousel" : "flat-vector");
};

const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every(s => typeof s === "string");
const CAROUSEL_POSTS = ["instagram:carousel", "tiktok:carousel", "threads:carousel", "facebook:post"];
const IMAGE = /\.(jpe?g|png|webp)$/i;
/** Slides are missing until finalize; when present, every one must be an image. */
const onlyImages = (x: unknown) => x === undefined || (strings(x) && x.every(s => IMAGE.test(s.split(/[?#]/)[0])));

/** The pause setting is missing or unreadable, so everything is paused, including carousels. */
export function pauseDamaged(): boolean {
  const p = config.paused as unknown as { formats?: unknown; approvedFormats?: unknown } | null | undefined;
  return !p || typeof p !== "object" || !strings(p.formats) || (p.approvedFormats !== undefined && !strings(p.approvedFormats));
}

/** True when this item must not be posted, scheduled, made public, deleted and reposted, planned or replaced. */
export const isPaused = (i: PauseItem): boolean => {
  if (pauseDamaged()) return true;
  const p = config.paused!;
  const f = formatOf(i);
  if (p.formats.includes(f)) return true;
  if (i.kind === "carousel") {
    return f !== "carousel" || !!i.media?.video || !onlyImages(i.media?.slides) || !onlyImages(i.image_urls)
      || (i.posts !== undefined && (!Array.isArray(i.posts) || i.posts.some(t => !CAROUSEL_POSTS.includes(`${t?.platform}:${t?.format}`))));
  }
  return !(p.approvedFormats ?? []).includes(f);
};

/** Today's pipeline can only make the flat vector format (and carousels), so this says whether it may make this kind. */
export const canProduce = (kind: Kind): boolean => !isPaused({ kind });

/** Call before any change that can't be undone (deleting a live post, for example). */
export function assertNotPaused(item: PauseItem, ref: string) {
  if (isPaused(item)) throw new Error(`${ref} is paused, so nothing was changed: ${config.paused?.reason ?? "the pause setting is missing or damaged"}`);
}
