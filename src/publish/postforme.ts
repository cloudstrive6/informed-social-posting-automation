/**
 * TikTok via Post for Me (https://postforme.dev), project "InforMed". Post for Me's approved TikTok app
 * lets videos go public right away (a self-built TikTok app stays private-only until TikTok's audit).
 * Safety: we only ever post to the TikTok account whose external id / username is @informedlab.
 * TikTok settings go in per-account `account_configurations`: since 2026-10-19 any `platform_configurations`
 * block makes POST /social-posts return HTTP 500.
 */
import { readFileSync } from "node:fs";
import { env } from "../lib/config.js";
import { http, httpJson, sleep } from "../lib/http.js";
import { log } from "../lib/log.js";

const API = "https://api.postforme.dev/v1";
const headers = () => ({ authorization: `Bearer ${env("POSTFORME_API_KEY", true)}`, "content-type": "application/json", connection: "close" });
const get = <T>(path: string) => httpJson<T>(`${API}${path}`, { headers: headers() });
const postJson = <T>(path: string, body: object, once = false) => httpJson<T>(`${API}${path}`, { method: "POST", headers: headers(), body: JSON.stringify(body), ...(once ? { retries: 0 } : {}) });

const HANDLE = "informedlab";

export const postForMeEnabled = () => !!env("POSTFORME_API_KEY");

/** The connected @informedlab TikTok account in the InforMed project (never any other account). */
export async function tiktokAccount(): Promise<string> {
  const j = await get<{ data: { id: string; username: string; external_id?: string; status: string }[] }>(`/social-accounts?platform=tiktok&limit=50`);
  const acct = j.data.find(a => a.external_id === HANDLE || a.username?.replace(/^@/, "").toLowerCase() === HANDLE);
  if (!acct) throw new Error(`Post for Me: no TikTok account for @${HANDLE} in this project (found: ${j.data.map(a => a.username).join(", ") || "none"})`);
  if (acct.status !== "connected") throw new Error(`Post for Me: @${HANDLE} TikTok is ${acct.status}; reconnect it at app.postforme.dev`);
  return acct.id;
}

/** Upload a local file to Post for Me's storage; returns the media URL to attach to a post. */
async function uploadMedia(file: string): Promise<string> {
  const { upload_url, media_url } = await postJson<{ upload_url: string; media_url: string }>("/media/create-upload-url", {});
  const put = await http(upload_url, { method: "PUT", timeoutMs: 30 * 60_000, retries: 1, headers: { "content-type": "video/mp4" }, body: readFileSync(file) });
  if (!put.ok) throw new Error(`Post for Me upload ${put.status}: ${(await put.text()).slice(0, 300)}`);
  return media_url;
}

/** TikTok photo carousel (the same slides as Instagram), with TikTok's auto-added music. */
export async function tiktokPhotosViaPostForMe(imageUrls: string[], caption: string, title: string) {
  const account = await tiktokAccount();
  const post = await postJson<{ id: string; status: string }>("/social-posts", {
    caption: caption.slice(0, 2200), social_accounts: [account],
    media: imageUrls.slice(0, 35).map(url => ({ url })),
    account_configurations: [{ social_account_id: account, configuration: { title: title.slice(0, 90), privacy_status: env("TIKTOK_PRIVACY") ?? "public", allow_comment: true, auto_add_music: true } }],
  });
  return waitResult(post.id);
}

type Page<T> = { data: T[]; meta?: { has_more?: boolean; total?: number } };
type Result = { post_id: string; social_account_id: string; success: boolean; error?: unknown; platform_data?: { id?: string; url?: string } };

function single<T>(page: Page<T>) {
  if (page.data.length === 1 && !page.meta?.has_more && (page.meta?.total ?? 1) === 1) return page.data[0];
}

function verifiedResult(page: Page<Result>, postId: string, account: string) {
  const result = single(page);
  const id = result?.platform_data?.id;
  if (result?.success !== true || result.post_id !== postId || result.social_account_id !== account ||
      typeof id !== "string" || !id.trim() || id === postId) return;
  return { id, url: result.platform_data?.url };
}

async function waitResult(postId: string, account?: string) {
  for (let i = 0; i < 40; i++) {
    await sleep(15_000);
    const r = await get<Page<Result>>(`/social-post-results?post_id=${encodeURIComponent(postId)}`);
    const res = r.data[0];
    if (!res) continue;
    if (account) {
      const confirmed = verifiedResult(r, postId, account);
      if (!confirmed) throw new Error("No unique successful TikTok result for this account and post");
      return confirmed;
    }
    if (!res.success) throw new Error(`TikTok (Post for Me) failed: ${JSON.stringify(res.error).slice(0, 400)}`);
    return { id: res.platform_data?.id ?? postId, url: res.platform_data?.url };
  }
  return { id: postId, url: undefined };
}

/**
 * flat-space: put exactly these bytes in Post for Me's storage. A stored file is on no account and posts nothing by itself,
 * so this runs before the claim and may be tried again (2026-12-25: a dropped connection here, after the claim, left a
 * Short off TikTok for good).
 */
export async function tiktokUpload(bytes: Buffer): Promise<string> {
  const { upload_url, media_url } = await postJson<{ upload_url?: string; media_url?: string }>("/media/create-upload-url", {}, true);
  if (!upload_url || !media_url) throw new Error("Post for Me gave no upload address");
  const put = await http(upload_url, { method: "PUT", timeoutMs: 4 * 60_000, retries: 0, headers: { "content-type": "video/mp4" }, body: bytes as any });
  if (!put.ok) throw new Error(`Post for Me upload ${put.status}: ${(await put.text()).slice(0, 300)}`);
  return media_url;
}

// A claim survives a runner restart. This reference is a lookup key, never proof of deduplication.
const reference = (claim: string) => `informed-tiktok-${claim}`;

export async function recoverTikTok(account: string, claim: string, caption: string) {
  const key = reference(claim);
  type Post = { id: string; external_id: string; caption: string; social_accounts: { id: string }[]; created_at: string };
  const lookup = <T>(path: string) => httpJson<Page<T>>(API + path, { headers: headers(), timeoutMs: 8000, retries: 0 });
  const post = single(await lookup<Post>("/social-posts?external_id=" + encodeURIComponent(key)));
  if (typeof post?.id !== "string" || !post.id.trim() || post.external_id !== key || post.caption !== caption ||
      post.social_accounts?.length !== 1 || post.social_accounts[0].id !== account) return;
  const results = await lookup<Result>("/social-post-results?post_id=" + encodeURIComponent(post.id));
  const confirmed = verifiedResult(results, post.id, account);
  if (confirmed) return { ...confirmed, created: post.created_at };
}

/** Only retry a failed connection before a request could be sent. No redirects or replay on a lost reply. */
async function createTikTok(payload: object) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await httpJson<{ id?: string }>(API + "/social-posts", {
        method: "POST", headers: headers(), body: JSON.stringify(payload),
        redirect: "error", retries: 0,
      });
    } catch (error) {
      const code = (error as { cause?: { code?: string } }).cause?.code;
      if (attempt !== 0 || !["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED"].includes(code ?? "")) throw error;
      await sleep(1500);
    }
  }
}

export async function tiktokOnce(account: string, media_url: string, body: { caption: string; media: object; configuration: object }, claim: string) {
  try {
    const post = await createTikTok({
      external_id: reference(claim), caption: body.caption, social_accounts: [account],
      media: [{ url: media_url, ...body.media }],
      account_configurations: [{ social_account_id: account, configuration: body.configuration }],
    });
    if (typeof post.id !== "string" || !post.id.trim()) throw new Error("Post for Me returned no post id");
    const result = await waitResult(post.id, account);
    if (result.id === post.id) throw new Error("TikTok confirmation pending");
    return result;
  } catch (error) {
    const found = await recoverTikTok(account, claim, body.caption).catch(() => undefined);
    if (found) return found;
    throw error;
  }
}

export async function tiktokViaPostForMe(file: string, caption: string) {
  const account = await tiktokAccount();
  const url = await uploadMedia(file);
  const post = await postJson<{ id: string; status: string }>("/social-posts", {
    caption: caption.slice(0, 2200),
    social_accounts: [account],
    media: [{ url, thumbnail_timestamp_ms: 1000 }],
    account_configurations: [{
      social_account_id: account,
      configuration: {
        privacy_status: env("TIKTOK_PRIVACY") ?? "public",
        allow_comment: true, allow_duet: true, allow_stitch: true,
        // narration is an AI voice: TikTok asks creators to label realistic AI-generated content
        is_ai_generated: true,
      },
    }],
  });
  log.info(`Post for Me post ${post.id} ${post.status}`);
  // poll the per-account result (TikTok processing usually takes 1–3 minutes)
  for (let i = 0; i < 40; i++) {
    await sleep(15_000);
    const r = await get<{ data: { success: boolean; error?: unknown; platform_data?: { id?: string; url?: string } }[] }>(`/social-post-results?post_id=${post.id}`);
    const res = r.data[0];
    if (!res) continue;
    if (!res.success) throw new Error(`TikTok (Post for Me) failed: ${JSON.stringify(res.error).slice(0, 400)}`);
    return { id: res.platform_data?.id ?? post.id, url: res.platform_data?.url };
  }
  return { id: post.id, url: undefined };
}
