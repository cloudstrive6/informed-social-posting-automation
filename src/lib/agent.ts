import { capped, legacyBackup, primaryEnv, Quota, HandoffHeld, RelayDown } from "./legacySubscription.js";
import { charge, CoolingLimit, noteLimit } from "./meter.mjs";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { join } from "node:path";
import { config, DATA, ROOT } from "./config.js";
import { readText } from "./fsx.js";
import { log } from "./log.js";
import { expireRules } from "../analytics/measure.js";

export type AgentName =
  | "trend-scout" | "content-strategist" | "fact-checker" | "scriptwriter-long" | "scriptwriter-short"
  | "narration-director" | "title-writer" | "thumbnail-designer" | "seo-writer"
  | "carousel-designer" | "social-copywriter" | "performance-analyst" | "motion-designer" | "visual-critic" | "sound-designer" | "packaging-editor" | "quality-coach" | "thumbnail-judge" | "editor-in-chief" | "pronunciation-coach" | "playlist-curator" | "ops-engineer" | "growth-strategist";

export interface AgentRun<T> {
  agent: AgentName;
  /** The task for this run. Objects are serialized as JSON. */
  input: string | object;
  /** JSON Schema (draft-07) the agent's final answer must satisfy. */
  schema: object;
  /** Built-in tools the agent may use. Research agents get WebSearch/WebFetch; others get none. */
  web?: boolean;
  /** Extra built-in tools (e.g. ["Read"] so a critic can look at frame images). */
  tools?: string[];
  cwd?: string;
  model?: string;
  maxTurns?: number;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  /** An extra prompt file in agents/ (name without .md) added after the role file, for rules that apply to one
   *  format only (motion-designer-long: the long-video pace, kept out of Shorts, 2026-11-17). */
  addendum?: string;
}

/**
 * What each agent gets of the three growth files (growth playbook, analytics learnings, craft notes). Every agent
 * used to get all three (about 38 KB). `craft` lists the `### ` role headings of data/craft-notes.md; the intro
 * above the first heading and the "Everyone" section always come with it. An agent not listed here gets
 * everything (safe default), and so does any run when a heading below no longer exists in the file.
 */
export interface ContextProfile { playbook: boolean; learnings: boolean; craft: string[] | "all" | "none" }
const MOTION = "Motion Designer", SCRIPTS = "Scriptwriters", CAROUSEL = "Carousel Designer", PACKAGING = "Social Copywriter & packaging";
const KNOWN_CRAFT = new Set([MOTION, SCRIPTS, CAROUSEL, PACKAGING, "Everyone"]);
export const CONTEXT_PROFILES: Partial<Record<AgentName, ContextProfile>> = {
  // strategy, topics, scripts and analysis: the full playbook and learnings
  "growth-strategist": { playbook: true, learnings: true, craft: "all" },
  "content-strategist": { playbook: true, learnings: true, craft: [SCRIPTS] },
  "trend-scout": { playbook: true, learnings: true, craft: [] },
  "performance-analyst": { playbook: true, learnings: true, craft: [] },
  "scriptwriter-long": { playbook: true, learnings: true, craft: [SCRIPTS, MOTION] }, // writes on_screen_text: the caption-card rules live under Motion Designer
  "scriptwriter-short": { playbook: true, learnings: true, craft: [SCRIPTS, MOTION] },
  // checks and audio: no growth text, only the rules their own checks cover
  "fact-checker": { playbook: false, learnings: false, craft: [SCRIPTS, PACKAGING, MOTION] }, // also runs the packaging check on titles and descriptions
  "pronunciation-coach": { playbook: false, learnings: false, craft: [MOTION] },
  "narration-director": { playbook: true, learnings: false, craft: [SCRIPTS, MOTION] },
  "sound-designer": { playbook: false, learnings: false, craft: [MOTION] },
  "visual-critic": { playbook: false, learnings: false, craft: [MOTION] },
  "motion-designer": { playbook: true, learnings: false, craft: [MOTION] },
  // packaging
  "title-writer": { playbook: true, learnings: true, craft: [PACKAGING] },
  "thumbnail-designer": { playbook: true, learnings: true, craft: [PACKAGING] },
  "thumbnail-judge": { playbook: false, learnings: false, craft: [PACKAGING] },
  "seo-writer": { playbook: true, learnings: false, craft: [PACKAGING] },
  "social-copywriter": { playbook: true, learnings: true, craft: [PACKAGING] },
  "packaging-editor": { playbook: false, learnings: false, craft: [PACKAGING] },
  "playlist-curator": { playbook: true, learnings: false, craft: [] },
  "carousel-designer": { playbook: true, learnings: false, craft: [CAROUSEL, PACKAGING] },
  // the ops engineer reads files itself when it needs them
  "ops-engineer": { playbook: false, learnings: false, craft: "none" },
  // quality-coach and editor-in-chief judge everything: no profile, so they keep the full context
};

/** The parts of data/craft-notes.md an agent needs, or the whole file for craft "all". Exported for tests and measuring. */
export function craftFor(notes: string, craft: ContextProfile["craft"]): string {
  if (craft === "all") return notes;
  if (craft === "none") return "";
  const parts = notes.split(/^(?=### )/m);
  const heading = (p: string) => /^### (.+)/.exec(p)?.[1].trim();
  const named = new Set(parts.map(heading).filter(Boolean) as string[]);
  if (craft.some(c => !named.has(c)) || !named.has("Everyone")) return notes; // file layout changed: never drop notes silently
  return parts.filter(p => { const h = heading(p); return !h || h === "Everyone" || craft.includes(h) || !KNOWN_CRAFT.has(h); /* unknown (new) headings reach everyone */ }).join("");
}

/** Shared context every agent sees: brand, audience, safety rules and (by role) the performance learnings. */
export function sharedContext(agent?: AgentName): string {
  const b = config.brand;
  const prof = agent ? CONTEXT_PROFILES[agent] : undefined;
  const parts = [
    readText(join(ROOT, "agents", "_shared.md")),
    `
## Live brand config
- Brand: ${b.name} (${b.handle}) — ${b.tagline}
- Mission: ${b.mission}`,
    `- Audience: ${config.audience.description}`,
    `- Brand colors: blue ${b.colors.blue}, green ${b.colors.green}, dark ${b.colors.dark}, light ${b.colors.light}`,
    `- Never cover: ${config.safety.bannedTopics.join("; ")}`,
    `- Today's date: ${new Date().toISOString().slice(0, 10)}`,
    ...(config.niche?.enabled ? [
      `
## Current channel focus: ${config.niche.name} (every topic, script, visual and caption must serve it)
${config.niche.brief}`,
      `
Content pillars (rotate through them):
${config.niche.pillars.map(p => `- ${p}`).join("\n")}`,
      `
Guardrails for this niche:
${config.niche.guardrails.map(g => `- ${g}`).join("\n")}`,
    ] : []),
  ];
  if (!prof || prof.playbook) parts.push(`
## This week's growth playbook (Growth Strategist; follow it, it serves the monetization goal)
${expireRules(readText(join(DATA, "growth-playbook.md"), "_No growth playbook yet._"), new Date().toISOString().slice(0, 10))}`);
  if (!prof || prof.learnings) parts.push(`
## What we've learned from our own analytics (apply it)
${readText(join(DATA, "learnings.md"), "_No learnings yet — first weeks of the channel._")}`);
  if (!prof || prof.craft !== "none") {
    const notes = readText(join(DATA, "craft-notes.md"), "_No craft notes yet._");
    parts.push(`
## Craft notes from our own quality checks (recurring mistakes to avoid; apply them)
${prof ? craftFor(notes, prof.craft) : notes}`);
  }
  return parts.join("\n");
}

/**
 * Claude subscription usage limits ("You've hit your session limit · resets 1:20am (UTC)") are temporary:
 * wait for the reset instead of failing a job that may already have hours of rendering behind it.
 * Returns how long to wait (ms), or undefined if the error isn't a usage limit or the wait is too long.
 */
export function usageLimitWait(message: string, now = new Date()): number | undefined {
  if (!/hit your .*limit|usage limit|rate.?limit|overloaded|\b429\b|\b529\b/i.test(message)) return undefined;
  // weekly caps, or resets on another day, won't clear within a job: fail fast so the item is retried another day
  if (/weekly|resets\s+[a-z]{3}\s+\d/i.test(message)) return undefined;
  const maxWait = Number(process.env.AGENT_MAX_LIMIT_WAIT_MIN ?? 150) * 60_000;
  const m = message.match(/resets\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*\((UTC|GMT)\)/i);
  let wait: number;
  if (m) {
    let h = Number(m[1]) % 12; if ((m[3] ?? "").toLowerCase() === "pm") h += 12; if (!m[3] && Number(m[1]) === 12) h = 12;
    const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, Number(m[2] ?? 0)));
    if (reset.getTime() <= now.getTime()) reset.setUTCDate(reset.getUTCDate() + 1);
    wait = reset.getTime() - now.getTime() + 90_000;
  } else if (/hit your .*limit|usage limit/i.test(message)) wait = 20 * 60_000; // limit without a parsable reset time
  else wait = 60_000; // transient overload / rate limit
  return wait <= maxWait ? wait : undefined;
}

export async function runAgent<T>(run: AgentRun<T>, primary: typeof query = query, backup = legacyBackup): Promise<T> {
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) throw new Error("Missing Claude subscription login");
  const role = readText(join(ROOT, "agents", `${run.agent}.md`));
  const extra = run.addendum ? `\n\n${readText(join(ROOT, "agents", `${run.addendum}.md`))}` : "";
  const system = `${role}${extra}\n\n---\n${sharedContext(run.agent)}`;
  const prompt = typeof run.input === "string" ? run.input : "Task input (JSON):\n```json\n" + JSON.stringify(run.input, null, 2) + "\n```";
  const tools = [...(run.web ? ["WebSearch", "WebFetch"] : []), ...(run.tools ?? [])];

  // The private backup, with the cooldown recorded when it holds too (no Claude call starts until the reset then).
  const handoff = async () => {
    try { return await backup(run, system); }
    catch (e) { if (e instanceof RelayDown && primary === query) await noteLimit("held", undefined); throw e; }
  };

  let limitWaits = 0;
  for (let attempt = 1; attempt <= 2; attempt++) {
    let receipt: Awaited<ReturnType<typeof charge>>;
    try { receipt = primary === query ? await charge("claude", [run.agent,system,prompt,run.schema]) : undefined; }
    catch (e) {
      // A confirmed limit is still cooling down: don't start Claude (it would be refused and still use a start). Try the private backup only.
      if (e instanceof CoolingLimit) { log.warn(`agent:${run.agent}: Claude limit still cooling down, using the private backup only`); return await handoff(); }
      throw e;
    }
    const started = Date.now();
    log.info(`agent:${run.agent} starting (attempt ${attempt}${run.web ? ", web" : ""})`);
    try {
      let out: T | undefined;
      let failure = "";
      for await (const msg of primary({
        prompt,
        options: {
          systemPrompt: system,
          model: run.model ?? config.models.default,
          tools,
          allowedTools: tools,
          permissionMode: "dontAsk",
          settingSources: [],
          persistSession: false,
          ...(run.cwd ? { cwd: run.cwd } : {}),
          maxTurns: run.maxTurns ?? (run.web ? 40 : run.tools?.length ? 30 : 8),
          effort: run.effort,
          env: primaryEnv(process.env), strictMcpConfig: true, mcpServers: {},
          outputFormat: { type: "json_schema", schema: run.schema as any },
        },
      })) {
        if (capped(msg)) throw new Quota(msg);
        if (msg.type === "rate_limit_event" && (msg.rate_limit_info.isUsingOverage || msg.rate_limit_info.overageInUse)) throw new HandoffHeld();
        if (msg.type === "result") {
          if (msg.subtype === "success" && !msg.is_error && msg.structured_output) out = msg.structured_output as T;
          else failure = `${msg.subtype}${"errors" in msg && msg.errors ? `: ${JSON.stringify(msg.errors).slice(0, 400)}` : ""}`;
        }
      }
      if (out) {
        log.info(`agent:${run.agent} done in ${Math.round((Date.now() - started) / 1000)}s`);
        await receipt?.("ok");
        return out;
      }
      throw new Error(`agent ${run.agent} produced no structured output (${failure || "unknown"})`);
    } catch (e) {
      if (e instanceof Quota) {
        log.warn("Confirmed Claude subscription limit. Checking private reviewer eligibility.");
        if (primary === query) await noteLimit("limit", e.message_);
        const reply = await handoff();
        await receipt?.("ok");
        return reply;
      }
      if (e instanceof HandoffHeld) throw e;
      const msg = (e as Error).message;
      log.warn("Primary agent failed without a confirmed subscription handoff.");
      const wait = limitWaits < 1 ? usageLimitWait(msg) : undefined;
      if (wait !== undefined) {
        await receipt?.("transient");
        limitWaits++;
        log.warn(`agent:${run.agent}: Claude usage limit, waiting ${Math.round(wait / 60000)} min for the reset, then retrying`);
        await new Promise(r => setTimeout(r, wait));
        attempt--; // waiting out a limit doesn't use up a retry
        continue;
      }
      if (/timeout|network|ECONNRESET|ETIMEDOUT|temporarily unavailable/i.test(msg)) await receipt?.("transient");
      if (attempt === 2 || !/timeout|network|ECONNRESET|ETIMEDOUT|temporarily unavailable/i.test(msg)) throw e;
    }
  }
  throw new Error("unreachable");
}
