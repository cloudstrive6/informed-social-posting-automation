/**
 * Save small files straight to main, on top of whatever main holds at that moment. Git accepts the push only if main
 * hasn't moved since we read it, so two runs can never both win the same claim. The working folder isn't touched, so
 * commit-data.sh has nothing of ours to commit, rebase or undo. Tested against a local bare repo.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../lib/config.js";
import { sleep } from "../lib/http.js";
import { log } from "../lib/log.js";

/** Text of a file on main, or undefined if main doesn't have it. Any other problem throws. */
export type Read = (path: string) => string | undefined;
/** Files to save, worked out again from the newest main on every try. {} = nothing to do. Throw = refuse. */
export type Change = (read: Read) => Record<string, string>;
export type Push = (message: string, change: Change) => Promise<void>;

const MAIN = "refs/heads/main"; // always main, whatever branch a run was started from
const TRIES = 5;

/** Resolves only when the change is on main. */
export const pushToMain: Push = async (message, change) => {
  const tmp = mkdtempSync(join(tmpdir(), "informed-push-"));
  const git = (args: string[], input?: string) => execFileSync("git", args, {
    cwd: ROOT, encoding: "utf8", input, timeout: 120_000, maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env, GIT_INDEX_FILE: join(tmp, "index"), GIT_TERMINAL_PROMPT: "0", TZ: "UTC0",
      GIT_AUTHOR_NAME: "informed-bot", GIT_AUTHOR_EMAIL: "informed-bot@users.noreply.github.com",
      GIT_COMMITTER_NAME: "informed-bot", GIT_COMMITTER_EMAIL: "informed-bot@users.noreply.github.com",
    },
  });
  try {
    for (let n = 1; ; n++) {
      let refused = false;
      try {
        git(["fetch", "-q", "--no-tags", "origin", MAIN]);
        const base = git(["rev-parse", "FETCH_HEAD"]).trim();
        const read: Read = path => {
          const blob = /^\d+ blob ([0-9a-f]+)\t/.exec(git(["ls-tree", "--full-tree", base, "--", path]))?.[1];
          return blob && git(["cat-file", "blob", blob]);
        };
        let files: Record<string, string>;
        try { files = change(read); } catch (e) { refused = true; throw e; }
        if (!Object.keys(files).length) return;
        git(["read-tree", base]);
        for (const [path, text] of Object.entries(files)) {
          git(["update-index", "--add", "--cacheinfo", `100644,${git(["hash-object", "-w", "--stdin"], text).trim()},${path}`]);
        }
        const commit = git(["commit-tree", git(["write-tree"]).trim(), "-p", base, "-m", message]).trim();
        git(["push", "-q", "origin", `${commit}:${MAIN}`]);
        return;
      } catch (e) {
        // a push can also fail after main took it: the next try reads main again and finds our change there
        if (refused || n >= TRIES) throw e;
        log.warn(`push to main, try ${n}/${TRIES}: ${(e as Error).message.split("\n")[0].slice(0, 200)}`);
        await sleep(1000 * n + Math.random() * 1000);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
};
