/** Send only an approved role and its data. No login, storage key or publishing tool reaches either editor. */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { ROOT } from "../lib/config.js";
import { makeAgent, type PrivateVerifier } from "./agent.js";
import { cloudWorker, cloudV3, chargeHero, localHero, localV3 } from "../lib/meter.mjs";
import { requestLocal } from "../../scripts/local-box.mjs";
import { Pause, RelayDown } from "./state.js";

export function privateReviewer(env: NodeJS.ProcessEnv, send = spawnSync): PrivateVerifier {
  return async request => {
    if (localHero(env) || localV3(env)) {
      if (!env.RELAY_SOURCE_TOKEN || !env.INFORMED_LOCAL_LINK) throw new Pause("claude");
      const end = Number(env.FLAT_DEADLINE || 0);
      if (end && Date.now()/1000 + 120 > end) throw new Pause("claude");
      try { return await requestLocal(request,env.RELAY_SOURCE_TOKEN,env.INFORMED_LOCAL_LINK,env); }
      catch { throw new Pause("claude"); }
    }
    if (!env.FLAT_RELAY_PYTHON || !env.SUBSCRIPTION_DISPATCH_TOKEN ||
        env.GITHUB_REPOSITORY !== "cloudstrive6/informed-social-posting-automation" ||
        env.GITHUB_REF !== "refs/heads/main" || env.GITHUB_ACTIONS !== "true") throw new Pause("claude");
    const deadline = Number(env.FLAT_DEADLINE || 0);
    if (deadline && Date.now() / 1000 + 120 > deadline) throw new Pause("claude");
    const reservation = cloudWorker(env) ? await chargeHero(request, env) : undefined;
    const response = send(env.FLAT_RELAY_PYTHON, ["-I", join(ROOT, "scripts", "flat_relay.py")], {
      input: JSON.stringify(request), encoding: "utf8", timeout: 1600_000, maxBuffer: 4_000_000,
      env: { PATH: env.PATH, LANG: "C.UTF-8", GITHUB_REPOSITORY: env.GITHUB_REPOSITORY,
        ...(cloudWorker(env)?{INFORMED_HERO_CLOUD:"verified"}:{}),
        SUBSCRIPTION_DISPATCH_TOKEN: env.SUBSCRIPTION_DISPATCH_TOKEN, RELAY_SOURCE_TOKEN: env.RELAY_SOURCE_TOKEN },
    });
    if (response.status !== 0 || response.error || !response.stdout) throw new RelayDown();
    const r = JSON.parse(response.stdout);
    if (!Array.isArray(r.opened) || !Number.isSafeInteger(r.searches) || typeof r.answer !== "string") throw new Pause("claude");
    const out=JSON.parse(r.answer);
    await reservation?.("ok");
    return { out, opened: r.opened, searches: r.searches,
      evidenceDigest: r.evidenceDigest || undefined, tokens: { in: 0, out: 0 } };
  };
}

export function subscriptionAgent(env: NodeJS.ProcessEnv, run?: Parameters<typeof makeAgent>[0], send = spawnSync) {
  const { SUBSCRIPTION_DISPATCH_TOKEN, RELAY_SOURCE_TOKEN, INFORMED_LOCAL_LINK, ...primary } = env;
  if (localHero(env) || localV3(env)) return makeAgent(run, primary, privateReviewer(env, send));
  const enable = (env.FLAT_MODE === "real" || cloudV3(env)) && SUBSCRIPTION_DISPATCH_TOKEN;
  return makeAgent(run, primary, enable ? privateReviewer(env, send) : undefined);
}
