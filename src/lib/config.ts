import { readFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = process.cwd();
// local runs: load git-ignored .env (CI passes secrets as real environment variables)
try { process.loadEnvFile(join(ROOT, ".env")); } catch { /* no .env */ }
export const DATA = join(ROOT, "data");
export const OUT = join(ROOT, "out");

/** One posting slot list per content kind: every platform of that kind posts at the same time. */
export type ScheduleKey = "short" | "long" | "carousel";

export interface ChannelConfig {
  brand: {
    name: string; handle: string; tagline: string; mission: string;
    colors: Record<"blue" | "green" | "dark" | "light" | "alert" | "highlight", string>;
    gradient: string;
    fonts: { display: string; body: string; googleFontsCss: string };
    logos: Record<"horizontalOnLight" | "horizontalOnDark" | "horizontalWhite" | "icon" | "iconWhite", string>;
  };
  audience: { description: string; timezone: string; language: string };
  accounts: Record<string, string>;
  cadence: {
    longPerDay: number; shortPerDay: number; carouselPerDay: number; carouselDays?: string[];
    longTargetMinutes: [number, number]; shortTargetSeconds: [number, number];
  };
  /** Formats the owner has paused (see src/lib/pause.ts). Paused formats are never planned, produced, replaced or posted. */
  paused?: { formats: string[]; approvedFormats?: string[]; since: string; reason: string };
  /** The same switch for hero-diorama releases, separate from flat-space's. Missing or anything except exactly true means no. Only the owner changes it. */
  heroDiorama?: { automationMayApprove?: boolean; /** the most a day (src/flat/settings.ts heroQuota); missing means none */ shortPerDay?: number };
  /** A flat-space release approved by the automation is refused unless this is exactly true (src/publish/release.ts). */
  flatSpace?: { automationMayApprove?: boolean; /** "block" or "warn" (src/flat/settings.ts shouldFindings); anything else is "block" */ shouldFindings?: unknown };
  schedule: Record<ScheduleKey, string[]>;
  platforms: Record<"youtube" | "instagram" | "facebook" | "tiktok" | "threads", boolean>;
  voice: {
    provider: "elevenlabs" | "chirp" | "chatterbox" | "kokoro"; chatterboxModel: "turbo" | "base"; voiceRef?: string; exaggeration: number;
    chirp?: { voice: string; monthlyFreeChars: number };
    elevenlabs: { voiceId: string; model: string; stability: number; similarity: number; style: number; monthlyCredits: number; creditsPerChar: number; useFor: string[]; renewDay: number };
    kokoroVoice: string; kokoroShortVoice: string; baseSpeed: number; sampleRate: number;
  };
  video: {
    style: "animated"; theme: "vibrant" | "doodle"; fps: number; quality: "draft" | "standard" | "high";
    burnCaptionsLong: boolean; musicVolume: number; sfxVolume: number;
  };
  music: { provider: "library" | "elevenlabs" | "generated"; elevenModel: string; prompts: Record<string, string> };
  sfx: { provider: "kit" | "synth"; customPerVideo: number };
  qa: { enabled: boolean; narrationMaxRetakes: number; sceneWerThreshold: number; maskingWerDelta: number; visualRounds: number; minShotScore: number };
  safety: { policy: string; maxRevisionRounds: number; disclaimer: string; bannedTopics: string[] };
  review: { mode: "auto" | "human" };
  youtube?: {
    playlists: { pillar: string; title: string; description: string }[]; shortsPlaylist?: { title: string; description: string };
    /** Series playlists for in-niche long videos: the first whose `match` (regex on title + topic) hits; one without `match` catches the rest. */
    series?: { title: string; description: string; match?: string }[];
    /** The channel's first comment on each long upload (src/publish/firstComment.ts). Off with enabled=false or env YT_FIRST_COMMENT=off. */
    firstComment?: { enabled: boolean };
  };
  spacing: Record<"long" | "short" | "carousel", number>;
  niche: {
    enabled: boolean; name: string; brief: string; pillars: string[]; guardrails: string[];
    radar: { match: string; subreddits: string[]; youtube: string[]; news: string[]; pubmed: string };
    /** Playlists for this focus: every video goes into `playlist`, Shorts also into `shortsPlaylist` (instead of the pillar lists). */
    youtube?: { playlist: { title: string; description: string }; shortsPlaylist?: { title: string; description: string } };
  };
  /** Claude usage controls (src/lib/meter.mjs, src/lib/aiBudget.ts). No paid API backup exists; the backup is the private subscription relay only. */
  aiBudget: { shares: Record<string, number>; unknownLimitCooldownHours: number; slotGiveUpAfter: number };
  models: Record<"default" | "trendScout" | "factChecker" | "writer" | "packaging" | "analyst" | "motionShort" | "motionLong" | "critic" | "polish", string>;
}

export const config: ChannelConfig = JSON.parse(readFileSync(join(ROOT, "config", "channel.json"), "utf8"));
// optional overrides for one-off runs
if (process.env.MUSIC_PROVIDER) config.music.provider = process.env.MUSIC_PROVIDER as ChannelConfig["music"]["provider"];

export function env(name: string, required = false): string | undefined {
  const v = process.env[name];
  if (required && !v) throw new Error(`Missing required environment variable ${name}`);
  return v || undefined;
}

export const DRY_RUN = process.env.DRY_RUN === "1";
