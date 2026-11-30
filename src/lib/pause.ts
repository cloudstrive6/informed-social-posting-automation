/**
 * Paused formats (config.paused.formats). One switch that planning, replacements, the publisher and the watchdog all
 * obey, so nothing "fixes" a pause the owner asked for. Tested in scripts/pause-selftest.ts.
 */
import { config } from "./config.js";

export type Kind = "long" | "short" | "carousel";

/** The original HyperFrames "Flat vector health explainer" made every Short and long video without a format field. */
export const formatOf = (i: { kind: Kind; format?: string }): string => {
  const f = typeof i.format === "string" ? i.format.trim() : "";
  return f || (i.kind === "carousel" ? "carousel" : "flat-vector");
};

/**
 * True when the owner has paused this item: never post it, schedule it or make it public.
 * While any pause is in force this fails closed. Besides the paused formats themselves, every item whose format is
 * not exactly "carousel" (on a carousel) or in paused.approvedFormats is paused too, so a blank, misspelled or
 * unexpected format can never slip past. A pause that is damaged (not a list of formats) pauses everything.
 */
export const isPaused = (i: { kind: Kind; format?: string }): boolean => {
  const p = config.paused;
  if (p === undefined) return false;
  if (!p || !Array.isArray(p.formats)) return true;
  if (!p.formats.length) return false;
  const f = formatOf(i);
  if (p.formats.includes(f)) return true;
  if (i.kind === "carousel") return f !== "carousel";
  return !(Array.isArray(p.approvedFormats) && p.approvedFormats.includes(f));
};

/** Today's pipeline can only make the flat vector format (and carousels), so this says whether it may make this kind. */
export const canProduce = (kind: Kind): boolean => !isPaused({ kind });
