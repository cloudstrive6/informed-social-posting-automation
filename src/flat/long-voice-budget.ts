import { claimOnce, type Store } from "./store.js";
import { Pause } from "./state.js";
import { VOICE_COST, type VideoKind } from "./settings.js";

// One private allowance across real and test long-form jobs. A lost job
// keeps its entire reservation, even if the payment outcome is unknown.
export const MONTH_USD = 15;
export async function claimNarration(store: Store, kind: VideoKind, claim: string, run: string, now = Date.now()) {
  if (kind === "long") {
    const parts = new Intl.DateTimeFormat("en-NZ", { timeZone: "Pacific/Auckland", year: "numeric", month: "2-digit" }).formatToParts(now);
    const month = ["year", "month"].map(type => parts.find(x => x.type === type)!.value).join("-");
    const root = "long-voice-month/" + month + "/";
    if ((await store.list("claims/" + claim + "/")).length) return false;
    const taken = new Set((await store.list("claims/" + root)).map(key => key.split("/")[3]));
    const slots = Math.floor(MONTH_USD / VOICE_COST.long.job);
    let free = 1;
    while (taken.has(String(free))) free++;
    if (free > slots || !(await claimOnce(store, root + free, run))) throw new Pause("budget");
  }
  return claimOnce(store, claim, run);
}
