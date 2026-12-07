import { createReadStream, readFileSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { env } from "../lib/config.js";
import { http, httpJson, sleep } from "../lib/http.js";
import { log } from "../lib/log.js";

let cached: { token: string; exp: number } | undefined;

export async function youtubeToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const j = await httpJson<any>("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env("YOUTUBE_CLIENT_ID", true)!, client_secret: env("YOUTUBE_CLIENT_SECRET", true)!,
      refresh_token: env("YOUTUBE_REFRESH_TOKEN", true)!, grant_type: "refresh_token",
    }),
  });
  cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return cached.token;
}

export interface YtUpload {
  file: string; title: string; description: string; tags: string[];
  /** ISO time; the video is uploaded private and YouTube publishes it at this time. Omit to publish now. */
  publishAt?: string;
  categoryId?: string;
}

/** A YouTube description must never carry other platforms' captions (an agent once pasted them in). */
export function cleanDescription(d: string): string {
  const lines = d.split("\n");
  const cut = lines.findIndex(l => /^\s*(INSTAGRAM|TIKTOK|FACEBOOK|THREADS)\s*(CAPTION)?\s*:/i.test(l));
  // leaked tool/XML markup lines (e.g. "</description>") are dropped; YouTube rejects any "<" or ">" (invalidDescription)
  const kept = (cut >= 0 ? lines.slice(0, cut) : lines).filter(l => !/^\s*(<\/?[A-Za-z_][\w:-]*[^<>]*>\s*)+$/.test(l))
    .map(l => l.replace(/</g, "‹").replace(/>/g, "›"));
  while (kept.length && /^\s*(-{3,}|—+)?\s*$/.test(kept[kept.length - 1])) kept.pop(); // trailing separators
  return kept.join("\n");
}

/** Upload/processing/privacy state of an uploaded video (1 quota unit). undefined = YouTube doesn't know the id. */
export async function videoStatus(videoId: string): Promise<{ uploadStatus: string; privacyStatus: string; publishAt?: string; failureReason?: string; rejectionReason?: string } | undefined> {
  const token = await youtubeToken();
  const j = await httpJson<any>(`https://www.googleapis.com/youtube/v3/videos?part=status&id=${videoId}`, { headers: { authorization: `Bearer ${token}` } });
  return j.items?.[0]?.status;
}

/** Title + status of up to 50 videos (1 quota unit). Ids YouTube doesn't know are missing from the result. */
export async function videoInfo(ids: string[]): Promise<Record<string, { title: string; privacyStatus: string; uploadStatus: string; publishAt?: string }>> {
  if (!ids.length) return {};
  const token = await youtubeToken();
  const j = await httpJson<any>(`https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id=${ids.slice(0, 50).join(",")}`, { headers: { authorization: `Bearer ${token}` } });
  return Object.fromEntries((j.items ?? []).map((v: any) => [v.id, { title: v.snippet.title, privacyStatus: v.status.privacyStatus, uploadStatus: v.status.uploadStatus, publishAt: v.status.publishAt }]));
}

/** Current description of a video (1 quota unit). */
export async function currentDescription(videoId: string): Promise<string | undefined> {
  const token = await youtubeToken();
  const j = await httpJson<any>(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${videoId}`, { headers: { authorization: `Bearer ${token}` } });
  return j.items?.[0]?.snippet?.description;
}

/** Make an uploaded (scheduled or private) video public right now, cancelling its scheduled time. */
export async function makePublicNow(videoId: string) {
  const token = await youtubeToken();
  await httpJson<any>("https://www.googleapis.com/youtube/v3/videos?part=status", {
    method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ id: videoId, status: { privacyStatus: "public", selfDeclaredMadeForKids: false, embeddable: true, license: "youtube" } }),
  });
}

/**
 * Take a scheduled/public video private and cancel its scheduled publish time. The update replaces the whole `status`
 * part, so a flat-space video (aiLabel) sends its AI label and other settings again, or YouTube would clear them.
 * (makePublicNow never runs on a flat-space video.)
 */
export async function makePrivate(videoId: string, aiLabel = false, once = false) {
  const token = await youtubeToken();
  await httpJson<any>("https://www.googleapis.com/youtube/v3/videos?part=status", {
    // once: the caller has its own retry schedule (50 quota units a call)
    method: "PUT", ...(once ? { retries: 0 } : {}),
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ id: videoId, status: { privacyStatus: "private", selfDeclaredMadeForKids: false, ...(aiLabel ? { embeddable: true, license: "youtube", containsSyntheticMedia: true } : {}) } }),
  });
}

/**
 * Post one top-level comment on a video as the channel (commentThreads.insert, 50 quota units, youtube.force-ssl scope).
 * The API cannot pin it; pinning stays a manual step in YouTube Studio. Returns the comment thread id.
 */
export async function postTopLevelComment(videoId: string, text: string): Promise<string> {
  const token = await youtubeToken();
  const j = await httpJson<any>("https://www.googleapis.com/youtube/v3/commentThreads?part=snippet", {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ snippet: { videoId, topLevelComment: { snippet: { textOriginal: text } } } }),
    retries: 0, timeoutMs: 30_000, // never resend a POST: a retry after a lost reply would post the comment twice
  });
  if (!j.id) throw new Error(`commentThreads.insert returned no id: ${JSON.stringify(j).slice(0, 200)}`);
  return j.id as string;
}

/**
 * Id of a top-level comment the channel itself already left on this video (its newest 100 threads, 1 quota unit),
 * or one whose text is exactly `text`. Guards against a second comment if the local record was lost.
 */
export async function findChannelComment(videoId: string, text?: string): Promise<string | undefined> {
  const token = await youtubeToken();
  const j = await httpJson<any>(`https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${videoId}&maxResults=100&order=time&textFormat=plainText`, { headers: { authorization: `Bearer ${token}` } });
  for (const t of j.items ?? []) {
    const c = t.snippet?.topLevelComment?.snippet ?? {};
    const own = c.authorChannelId?.value && t.snippet?.channelId && c.authorChannelId.value === t.snippet.channelId;
    if (own || (text && (c.textOriginal === text || c.textDisplay === text))) return t.id as string;
  }
  return undefined;
}

/** Delete an uploaded video (used when a remade version replaces it). */
export async function deleteVideo(videoId: string) {
  const token = await youtubeToken();
  const res = await http(`https://www.googleapis.com/youtube/v3/videos?id=${videoId}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
  if (!res.ok && res.status !== 404) throw new Error(`YouTube delete ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/** Update the description of an uploaded video (keeps title, tags, category). */
export async function updateDescription(videoId: string, description: string) {
  const token = await youtubeToken();
  const cur = await httpJson<any>(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${videoId}`, { headers: { authorization: `Bearer ${token}` } });
  const snippet = cur.items?.[0]?.snippet;
  if (!snippet) throw new Error(`video ${videoId} not found`);
  await httpJson<any>("https://www.googleapis.com/youtube/v3/videos?part=snippet", {
    method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ id: videoId, snippet: { title: snippet.title, categoryId: snippet.categoryId, tags: snippet.tags, defaultLanguage: snippet.defaultLanguage, defaultAudioLanguage: snippet.defaultAudioLanguage, description: cleanDescription(description).slice(0, 4900) } }),
  });
}

/** Resumable upload (quota: 1,600 units). Returns the video id. */
export async function uploadVideo(v: YtUpload): Promise<string> {
  const token = await youtubeToken();
  const size = statSync(v.file).size;
  const future = v.publishAt && Date.parse(v.publishAt) > Date.now() + 5 * 60_000;
  const meta = {
    snippet: {
      title: v.title.slice(0, 100), description: cleanDescription(v.description).slice(0, 4900),
      tags: trimTags(v.tags), categoryId: v.categoryId ?? "27", defaultLanguage: "en", defaultAudioLanguage: "en",
    },
    status: {
      privacyStatus: future ? "private" : "public", ...(future ? { publishAt: v.publishAt } : {}),
      selfDeclaredMadeForKids: false, embeddable: true, license: "youtube",
    },
  };
  // a resumable session can expire or drop mid-transfer (410 Gone / 404 / 5xx / network): start a fresh session, up to 3 tries
  for (let tryNo = 1; ; tryNo++) {
    const init = await http("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST", retries: 2,
      headers: {
        authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8",
        "x-upload-content-length": String(size), "x-upload-content-type": "video/mp4",
      },
      body: JSON.stringify(meta),
    });
    if (!init.ok) throw new Error(`YouTube init ${init.status}: ${(await init.text()).slice(0, 500)}`);
    const location = init.headers.get("location")!;
    let status = 0, text = "";
    try {
      const res = await fetch(location, {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "content-type": "video/mp4", "content-length": String(size) },
        body: Readable.toWeb(createReadStream(v.file)) as any,
        // @ts-expect-error Node fetch streaming body
        duplex: "half",
        signal: AbortSignal.timeout(60 * 60_000),
      });
      status = res.status; text = await res.text();
      if (res.ok) return JSON.parse(text).id;
    } catch (e) { text = (e as Error).message; }
    const retryable = status === 0 || status === 404 || status === 410 || status >= 500;
    if (!retryable || tryNo >= 3) throw new Error(`YouTube upload ${status || "network error"}: ${text.slice(0, 500)}`);
    log.warn(`YouTube upload ${status || "network error"} (try ${tryNo}/3); starting a fresh upload session`);
    await sleep(15_000 * tryNo);
  }
}

/** flat-space: one upload session, one try, exactly these bytes and settings. A retry could make a second video. */
export async function uploadOnce(bytes: Buffer, meta: { snippet: object; status: object }): Promise<string> {
  const token = await youtubeToken();
  const init = await http("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST", retries: 0,
    headers: {
      authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8",
      "x-upload-content-length": String(bytes.length), "x-upload-content-type": "video/mp4",
    },
    body: JSON.stringify(meta),
  });
  const location = init.headers.get("location");
  if (!init.ok || !location) throw new Error(`YouTube init ${init.status}: ${(await init.text()).slice(0, 500)}`);
  const { id } = await httpJson<{ id?: string }>(location, {
    method: "PUT", retries: 0, timeoutMs: 60 * 60_000,
    headers: { authorization: `Bearer ${token}`, "content-type": "video/mp4" },
    body: bytes as any,
  });
  if (!id) throw new Error("YouTube returned no video id");
  return id;
}

/** Custom thumbnail (50 units). Channel must be phone-verified for custom thumbnails. */
export async function setThumbnail(videoId: string, jpg: string | Buffer) {
  const token = await youtubeToken();
  await httpJson(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${videoId}&uploadType=media`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "image/jpeg" }, body: (typeof jpg === "string" ? readFileSync(jpg) : jpg) as any,
  });
}

export function trimTags(tags: string[]): string[] {
  const out: string[] = [];
  let len = 0;
  for (const t of tags.map(t => t.replace(/[<>#]/g, "").trim()).filter(Boolean)) {
    const add = t.length + (t.includes(" ") ? 2 : 0) + 1;
    if (len + add > 480) break;
    out.push(t); len += add;
  }
  return out;
}

export async function videoStats(ids: string[]): Promise<any[]> {
  const token = await youtubeToken();
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const j = await httpJson<any>(`https://www.googleapis.com/youtube/v3/videos?part=statistics,contentDetails&id=${ids.slice(i, i + 50).join(",")}`, { headers: { authorization: `Bearer ${token}` } });
    out.push(...(j.items ?? []));
  }
  return out;
}

/** Per-video watch metrics from the YouTube Analytics API (separate quota). */
export async function videoAnalytics(ids: string[], startDate: string, endDate: string): Promise<Record<string, any>> {
  const token = await youtubeToken();
  const out: Record<string, any> = {};
  for (let i = 0; i < ids.length; i += 200) {
    const filter = `video==${ids.slice(i, i + 200).join(",")}`;
    const j = await httpJson<any>(`https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${startDate}&endDate=${endDate}&metrics=views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained&dimensions=video&filters=${encodeURIComponent(filter)}`, { headers: { authorization: `Bearer ${token}` } });
    const cols = (j.columnHeaders ?? []).map((c: any) => c.name);
    for (const row of j.rows ?? []) out[row[0]] = Object.fromEntries(cols.map((c: string, k: number) => [c, row[k]]));
  }
  return out;
}

/**
 * YouTube Partner Program progress: subscribers, public long-form watch hours (last 365 days) and Shorts views
 * (last 90 days). YPP opens at 1,000 subscribers plus 4,000 watch hours OR 10M Shorts views.
 */
export async function partnerProgress(): Promise<{ subscribers: number; watchHours365: number; shortsViews90: number; longViews28: number; at: string }> {
  const token = await youtubeToken();
  const auth = { headers: { authorization: `Bearer ${token}` } };
  const ch = await httpJson<any>("https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true", auth);
  const subscribers = Number(ch.items?.[0]?.statistics?.subscriberCount ?? 0);
  const day = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
  const byType = async (from: string) => {
    const j = await httpJson<any>(`https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${from}&endDate=${day(0)}&metrics=views,estimatedMinutesWatched&dimensions=creatorContentType`, auth);
    const out: Record<string, { views: number; minutes: number }> = {};
    // values come back camelCase ("shorts", "videoOnDemand", "liveStream", "story"): normalise to upper case
    for (const [type, views, minutes] of j.rows ?? []) {
      const k = String(type).replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase();
      out[k] = { views: (out[k]?.views ?? 0) + Number(views), minutes: (out[k]?.minutes ?? 0) + Number(minutes) };
    }
    log.info(`YouTube Analytics content types since ${from}: ${JSON.stringify(out)}`);
    return out;
  };
  const y = await byType(day(365)), q = await byType(day(90)), m = await byType(day(28));
  const longMinutes = Object.entries(y).filter(([t]) => t !== "SHORTS" && t !== "STORY").reduce((a, [, v]) => a + v.minutes, 0);
  return {
    subscribers, watchHours365: Math.round(longMinutes / 60), shortsViews90: q.SHORTS?.views ?? 0,
    longViews28: Object.entries(m).filter(([t]) => t !== "SHORTS" && t !== "STORY").reduce((a, [, v]) => a + v.views, 0), at: new Date().toISOString(),
  };
}

/** One raw YouTube Analytics API query (separate quota from the Data API). Returns column names and rows. */
export async function analyticsTable(params: Record<string, string>): Promise<{ cols: string[]; rows: any[][] }> {
  const token = await youtubeToken();
  const qs = Object.entries({ ids: "channel==MINE", ...params }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const j = await httpJson<any>(`https://youtubeanalytics.googleapis.com/v2/reports?${qs}`, { headers: { authorization: `Bearer ${token}` } });
  return { cols: (j.columnHeaders ?? []).map((c: any) => c.name as string), rows: j.rows ?? [] };
}

/**
 * Audience retention curve for ONE video over a date range: one row per 1% of the video's length
 * (elapsedVideoTimeRatio 0.01..1.00) with audienceWatchRatio (share of views still watching; can pass 1 when
 * people re-watch) and relativeRetentionPerformance (0..1 versus YouTube videos of similar length).
 * Falls back to audienceWatchRatio alone if the relative metric is refused. Scope: yt-analytics.readonly.
 */
export async function videoRetention(id: string, startDate: string, endDate: string) {
  const base = { startDate, endDate, dimensions: "elapsedVideoTimeRatio", filters: `video==${id}` };
  try {
    return await analyticsTable({ ...base, metrics: "audienceWatchRatio,relativeRetentionPerformance" });
  } catch (e) {
    if (!/HTTP 400/.test((e as Error).message)) throw e;
    return await analyticsTable({ ...base, metrics: "audienceWatchRatio" });
  }
}

/** Top rows (views, minutes) for one traffic source type of one video: RELATED_VIDEO gives referring video ids, YT_SEARCH gives search terms. */
export async function videoTrafficDetail(id: string, sourceType: string, startDate: string, endDate: string, max = 10) {
  return analyticsTable({
    startDate, endDate, dimensions: "insightTrafficSourceDetail", metrics: "views,estimatedMinutesWatched",
    filters: `video==${id};insightTrafficSourceType==${sourceType}`, sort: "-views", maxResults: String(max),
  });
}

/** Titles for video ids (Data API, 1 unit per 50). */
export async function videoTitles(ids: string[]): Promise<Record<string, string>> {
  const token = await youtubeToken();
  const out: Record<string, string> = {};
  for (let i = 0; i < ids.length; i += 50) {
    const j = await httpJson<any>(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${ids.slice(i, i + 50).join(",")}`, { headers: { authorization: `Bearer ${token}` } });
    for (const it of j.items ?? []) out[it.id] = String(it.snippet?.title ?? "");
  }
  return out;
}
