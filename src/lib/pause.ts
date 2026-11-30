/**
 * Paused formats (config.paused.formats). One switch that planning, replacements, the publisher and the watchdog all
 * obey, so nothing "fixes" a pause the owner asked for. Tested in scripts/pause-selftest.ts.
 */
import { config } from "./config.js";

export type Kind = "long" | "short" | "carousel";

/** The original HyperFrames "Flat vector health explainer" made every Short and long video without a format field. */
export const formatOf = (i: { kind: Kind; format?: string }): string => i.format ?? (i.kind === "carousel" ? "carousel" : "flat-vector");

const paused = (): string[] => config.paused?.formats ?? [];

/** True when the owner has paused this item's format: never post it, schedule it or make it public. */
export const isPaused = (i: { kind: Kind; format?: string }): boolean => paused().includes(formatOf(i));

/** Today's pipeline can only make the flat vector format (and carousels), so this says whether it may make this kind. */
export const canProduce = (kind: Kind): boolean => !isPaused({ kind });
