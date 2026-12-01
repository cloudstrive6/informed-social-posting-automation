/**
 * Delete a live post, then post it again. The pause check comes first: without it, a paused item's live post was
 * deleted and publishNow then refused to post it again (found in review, 2026-12-01).
 */
import { refuseFlat } from "../lib/flat.js";
import type { ContentItem, Platform, PostTarget } from "../lib/items.js";
import { log } from "../lib/log.js";
import { assertNotPaused } from "../lib/pause.js";

export interface RepostDeps {
  load: () => ContentItem;
  save: (item: ContentItem) => void;
  remove: (remoteId: string) => Promise<unknown>;
  publish: () => Promise<unknown>;
  /** other changes to the item before it is saved and posted again */
  prepare?: (item: ContentItem) => void;
  /** fields to reset on the post */
  reset: () => Partial<PostTarget>;
}

export async function deleteAndRepost(ref: string, platform: Platform, d: RepostDeps) {
  const item = d.load();
  const post = item.posts.find(p => p.platform === platform);
  if (!post) throw new Error(`item has no ${platform} post`);
  if (post.status === "sending" || post.status === "unclear") throw new Error(`the ${platform} post is ${post.status}, so it can't be posted again`);
  refuseFlat(item, "deleting and reposting");
  assertNotPaused(item, ref); // before anything is deleted or saved
  if (post.remote_id) { await d.remove(post.remote_id); log.info(`deleted old ${platform} post ${post.remote_id}`); }
  d.prepare?.(item);
  Object.assign(post, d.reset());
  d.save(item);
  await d.publish();
}
