/**
 * The real link to the posting check (src/publish/release.ts on main since the flat-space merge). It replaces
 * `notConnected` in cli.ts, so real runs can release what they make. Each method is the one its PostingCheck comment
 * names. The publisher (src/publish/flatSpace.ts) runs the same checks again before anything is sent.
 *
 * Releases are approved by the automation, so the posting check accepts them only while the owner's switch
 * config.flatSpace.automationMayApprove is exactly true. `connected` follows that switch: while it's off, real runs make
 * nothing (no Claude use, no paid voice) and finalize releases nothing, as before the link.
 */
import { config } from "../lib/config.js";
import { FLAT_SPACE, HERO_DIORAMA, itemFile, parseObject, refOf, RELEASE_FORMATS } from "../lib/flat.js";
import type { ContentItem } from "../lib/items.js";
import { pushToMain, type Push } from "../publish/pushMain.js";
import { buildPost, postHash, postKey, releaseProblems, slotProblems } from "../publish/release.js";
import type { FlatItem, PostingCheck } from "./release.js";

export const TOPICS = "data/published/topics.json";
const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";

/** The item as it will be released: buildPost reads the cover's hash from the release record. */
const withCover = (item: FlatItem, cover: string): ContentItem => ({ ...item, release: { ...(item.release ?? {}), cover } as ContentItem["release"] });

/**
 * The files one queue save writes, worked out from main as it is now. The item is new, or it's the same item with the
 * same video ("already"). Anything else is refused, so a different item is never replaced. The covered topic is added
 * in the same commit, so a later plan never picks it again.
 */
export function queueFiles(read: (path: string) => string | undefined, item: FlatItem, covered: object): { files: Record<string, string>; result: "queued" | "already" } {
  const path = itemFile(item), there = read(path);
  if (there !== undefined) {
    const old = parseObject(there);
    if (old?.format === item.format && RELEASE_FORMATS.includes(String(old?.format)) && old?.date === item.date && old?.id === item.id && typeof item.release?.video === "string" && old?.release?.video === item.release.video) return { files: {}, result: "already" };
    throw new Error(`a different item is already at ${path}, so ${refOf(item)} wasn't queued`);
  }
  const raw = read(TOPICS);
  let list: unknown;
  try { list = raw === undefined ? [] : JSON.parse(raw); } catch { list = undefined; }
  if (!Array.isArray(list)) throw new Error(`${TOPICS} on main can't be read, so ${refOf(item)} wasn't queued`);
  return { files: { [path]: json(item), [TOPICS]: json([...list, covered].slice(-400)) }, result: "queued" };
}

export function connectedPosting(push: Push = pushToMain, cover = async (item: ContentItem, file: string) => (await import("../publish/storage.js")).publishCover(item, file), format: string = FLAT_SPACE): PostingCheck {
  return {
    get connected() { return (format === HERO_DIORAMA ? config.heroDiorama : config.flatSpace)?.automationMayApprove === true; },
    preview: (item, coverSha) => {
      const it = withCover(item, coverSha);
      return Object.fromEntries(it.posts.map(p => [postKey(p), { body: buildPost(it, p).body, hash: postHash(it, p) }]));
    },
    problems: (item, files) => [...new Set([...releaseProblems(item, files), ...slotProblems(item)])],
    publishCover: (item, file) => cover(item, file),
    queue: async (item, covered) => {
      let result: "queued" | "already" = "queued";
      await push(`${format}: queue ${refOf(item)}`, read => {
        const r = queueFiles(read, item, covered);
        result = r.result;
        return r.files;
      });
      return result;
    },
  };
}
