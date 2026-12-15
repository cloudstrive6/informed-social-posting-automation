import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { Ajv } from "ajv";
import type { AgentRun } from "./agent.js";
import { ROOT } from "./config.js";

const offline = new Set(["performance-analyst", "quality-coach", "content-strategist", "carousel-designer",
  "social-copywriter", "playlist-curator", "editor-in-chief"]);
/** `message` is the limit message itself, kept only to read its reset time for the cooldown. */
export class Quota extends Error { constructor(readonly message_?: unknown) { super("Confirmed Claude subscription limit"); } }
export class HandoffHeld extends Error { constructor() { super("Private verification unavailable or incomplete. Hold for retry."); } }
/** The relay itself failed to start, was unreachable or refused. Only this records a "held" cooldown. */
export class RelayDown extends HandoffHeld {}

export function capped(m: any) {
  if (m?.type === "rate_limit_event") {
    const r = m.rate_limit_info ?? {};
    return r.status === "rejected" && !r.overageInUse && !r.isUsingOverage &&
      ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet"].includes(r.rateLimitType);
  }
  if (m?.type !== "result" || m.is_error !== true || (m.api_error_status && m.api_error_status !== 429)) return false;
  const text = [m.result, ...(Array.isArray(m.errors) ? m.errors : [])].filter(x => typeof x === "string").join(" ").trim();
  return /^(?:you['’]ve hit your (?:weekly |session |subscription )(?:usage )?limit|subscription usage limit (?:hit|reached))(?:$|[ .·])/i.test(text);
}

// The Claude child never receives the dispatch capability or a paid provider key.
export function primaryEnv(env: NodeJS.ProcessEnv) {
  const entries = Object.entries(env).filter(([k]) =>
    /^(?:PATH|HOME|LANG|TMPDIR|TMP|TEMP|TZ|SYSTEMROOT|USERPROFILE|APPDATA|LOCALAPPDATA|CLAUDE_CODE_OAUTH_TOKEN)$/i.test(k));
  return Object.fromEntries(entries);
}

function normalizedSchema(schema: object) {
  return JSON.parse(JSON.stringify(schema, (_k,v) =>
    v && typeof v === "object" && !v.type && Array.isArray(v.enum) && v.enum.every((s: unknown)=>typeof s==="string")
      ? { ...v, type: "string" } : v));
}

export async function legacyBackup<T>(run: AgentRun<T>, system: string, env = process.env, send = spawnSync): Promise<T> {
  try {
    const trends = run.agent === "trend-scout" || run.agent === "growth-strategist";
    const research = trends || run.agent === "fact-checker";
    const ops = run.agent === "ops-engineer";
    // Ops has shell tools on Claude; private backup is advisory-only (Grok then Codex) with no shell.
    if ((!research && !offline.has(run.agent) && !ops) ||
        (!ops && (!!run.web !== research || !!run.tools?.length || !!run.cwd)) ||
        (ops && !!run.web) ||
      !env.SUBSCRIPTION_DISPATCH_TOKEN || !env.LEGACY_RELAY_PYTHON || env.GITHUB_ACTIONS !== "true" ||
      env.GITHUB_REPOSITORY !== "cloudstrive6/informed-social-posting-automation" || env.GITHUB_REF !== "refs/heads/main") throw new HandoffHeld();
    const input = run.input as any;
    if (run.agent === "fact-checker" && !["topic_screen","content_check","packaging_check"].includes(input.mode)) throw new HandoffHeld();
    if (run.agent === "editor-in-chief" && (input.kind !== "carousel" || input.fact_check?.verdict !== "PASS" ||
        input.packaging_check?.verdict !== "PASS" || input.qa?.blocking?.length)) throw new HandoffHeld();
    const opsSystem = ops
      ? system + "\nYou have NO shell and cannot edit or commit. Diagnose from the incident text only. Prefer status needs_owner. Never claim fixed or mitigated unless the incident text alone proves a no-code resolution. commits must be []."
      : system;
    const request = {name:run.agent, system:opsSystem, input, schema:normalizedSchema(run.schema), labels:[]};
    const r = send(env.LEGACY_RELAY_PYTHON, ["-I", join(ROOT, "scripts", "legacy_relay.py")], {
      encoding:"utf8", input: JSON.stringify(request), maxBuffer:4_000_000, timeout:1600_000,
      env: {PATH:env.PATH, LANG:"C.UTF-8", GITHUB_REPOSITORY:env.GITHUB_REPOSITORY,
        SUBSCRIPTION_DISPATCH_TOKEN:env.SUBSCRIPTION_DISPATCH_TOKEN, RELAY_SOURCE_TOKEN:env.RELAY_SOURCE_TOKEN}
    });
    if (r.status !== 0 || r.error || !r.stdout) throw new RelayDown();
    const reply = JSON.parse(r.stdout), out = JSON.parse(reply.answer);
    if (typeof reply.searched !== "boolean" || reply.searched !== research || !Array.isArray(reply.opened) ||
        !new Ajv({strict:false}).validate<any>(run.schema, out)) throw new HandoffHeld();
    if (trends) {
      const scout = run.agent === "trend-scout", minimum = scout ? 8 : 2;
      const approved = scout ? /^https:\/\/(?:pubmed\.ncbi\.nlm\.nih\.gov\/[1-9]\d{5,8}\/|www\.fda\.gov\/[a-z0-9/-]{8,220})$/ :
        /^https:\/\/support\.google\.com\/youtube\/answer\/\d+(?:\?hl=en)?$/;
      if (!/^[a-f0-9]{64}$/.test(reply.evidenceDigest) || !Number.isSafeInteger(reply.searches) || reply.searches < minimum ||
          reply.opened.some((u: string)=>typeof u!=="string" || !approved.test(u) || new URL(u).href!==u || u.includes("//",8)) ||
          new Set(reply.opened.map((u: string)=>u.split("?")[0])).size < minimum) throw new HandoffHeld();
      if (scout) {
        const c=out.candidates;
        if (c.length<12 || c.length>20 || new Set(c.map((x:any)=>x.topic.trim().toLowerCase())).size!==c.length ||
            c.some((x:any,i:number)=>(i<8 && !x.evidence.length) || x.evidence.some((e:any)=>!reply.opened.includes(e.url))) ||
            new Set(c.slice(0,8).flatMap((x:any)=>x.evidence.map((e:any)=>e.url))).size<8) throw new HandoffHeld();
      } else {
        const running=out.experiments.filter((e:any)=>e.status==="running").length;
        if (running<1 || running>3 || !out.playbook_markdown.trim()) throw new HandoffHeld();
      }
      console.log("Verified public research digest " + reply.evidenceDigest);
    } else if (research) {
      if (!/^[a-f0-9]{64}$/.test(reply.evidenceDigest) || !Number.isSafeInteger(reply.searches) || reply.searches < 2 ||
          new Set(reply.opened).size < 2 || reply.opened.some((url: string)=>!/^https:\/\/eutils\.ncbi\.nlm\.nih\.gov\/entrez\/eutils\/efetch\.fcgi\?db=pubmed&id=[1-9]\d{5,8}&retmode=xml$/.test(url))) throw new HandoffHeld();
      if (input.mode === "topic_screen") {
        if (input.topics?.length !== 1 || input.topics[0].kind !== "carousel" || out.decisions?.length !== 1 ||
            out.decisions[0].id !== input.topics[0].id || !["approve","reject"].includes(out.decisions[0].verdict)) throw new HandoffHeld();
      } else if (out.verdict === "PASS") {
        const urls = out.verified_sources.map((s: any)=>s.url);
        if (out.issues.length || new Set(urls).size < 2 || urls.some((u: string)=>!reply.opened.includes(u))) throw new HandoffHeld();
      } else if (out.verdict === "REVISE" && out.issues.every((i: any)=>i.severity==="minor")) throw new HandoffHeld();
      console.log("Verified private review digest " + reply.evidenceDigest);
    } else if (reply.searches !== 0 || reply.opened.length) throw new HandoffHeld();
    if (run.agent === "content-strategist" && (!out.pieces?.length || out.pieces.some((p: any)=>p.kind!=="carousel"))) throw new HandoffHeld();
    if (run.agent === "editor-in-chief" && out.decision === "publish" && out.risk !== "low") throw new HandoffHeld();
    if (ops) {
      if (!["fixed", "mitigated", "needs_owner", "no_action"].includes(out.status)) throw new HandoffHeld();
      // Advisory Grok/Codex path cannot apply shell fixes.
      if (out.status === "fixed" || out.status === "mitigated") {
        out.status = "needs_owner";
        out.commits = [];
        out.owner_action = [out.owner_action, "Private Grok advisory only; shell fix not applied."]
          .filter((s: string) => typeof s === "string" && s.trim()).join(" ");
      }
      console.log("Ops Claude-limit handoff answered via private Grok/Codex advisory.");
    }
    return out as T;
  } catch (e) { throw e instanceof RelayDown ? e : new HandoffHeld(); }
}
