/**
 * Save files straight to main (or the media branch), on top of whatever it holds at that moment. Git accepts the push
 * only if the branch hasn't moved since we read it, so two runs can never both win the same claim. The working folder
 * isn't touched, so commit-data.sh has nothing of ours to commit, rebase or undo.
 *
 * These commits are public. Each one is made with the bot's name and UTC dates, and checked before it's pushed, whatever
 * this machine's git settings, account or time zone are. Tested against a local bare repo.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../lib/config.js";
import { sleep } from "../lib/http.js";
import { log } from "../lib/log.js";
import { stableJson } from "./release.js";

/** Text of a file on main, or undefined if main doesn't have it. Any other problem throws. */
export type Read = (path: string) => string | undefined;
/** Files to save, worked out again from the newest main on every try. {} = nothing to do. Throw = refuse. */
export type Change = (read: Read) => Record<string, string>;
export type Push = (message: string, change: Change) => Promise<void>;

const NAME = "informed-bot", EMAIL = "informed-bot@users.noreply.github.com";
const TRIES = 5;

/** Resolves only when the change is on the branch (always this one, whatever branch a run was started from). */
async function pushFiles(branch: "main" | "media", message: string, change: (read: (path: string) => Buffer | undefined) => Record<string, string | Buffer>) {
  const target = `refs/heads/${branch}`;
  const tmp = mkdtempSync(join(tmpdir(), "informed-push-"));
  const bytes = (args: string[], input?: string | Buffer) => execFileSync("git", args, {
    cwd: ROOT, input, timeout: 600_000, maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env, GIT_INDEX_FILE: join(tmp, "index"), GIT_TERMINAL_PROMPT: "0", TZ: "UTC0",
      GIT_AUTHOR_NAME: NAME, GIT_AUTHOR_EMAIL: EMAIL, GIT_AUTHOR_DATE: undefined,
      GIT_COMMITTER_NAME: NAME, GIT_COMMITTER_EMAIL: EMAIL, GIT_COMMITTER_DATE: undefined,
    },
  });
  const git = (args: string[], input?: string | Buffer) => bytes(args, input).toString().trim();
  try {
    for (let n = 1; ; n++) {
      let refused = false;
      try {
        git(["fetch", "-q", "--no-tags", "origin", target]);
        const base = git(["rev-parse", "FETCH_HEAD"]);
        const read = (path: string) => {
          const blob = /^\d+ blob ([0-9a-f]+)\t/.exec(git(["ls-tree", "--full-tree", base, "--", path]))?.[1];
          return blob ? bytes(["cat-file", "blob", blob]) : undefined;
        };
        let files: Record<string, string | Buffer>;
        try { files = change(read); } catch (e) { refused = true; throw e; }
        if (!Object.keys(files).length) return;
        git(["read-tree", base]);
        for (const [path, data] of Object.entries(files)) {
          git(["update-index", "--add", "--cacheinfo", `100644,${git(["hash-object", "-w", "--stdin"], data)},${path}`]);
        }
        const commit = git(["commit-tree", git(["write-tree"]), "-p", base, "-m", message]);
        const head = git(["cat-file", "commit", commit]);
        if (!["author", "committer"].every(k => new RegExp(`^${k} ${NAME} <${EMAIL}> \\d+ \\+0000$`, "m").test(head))) {
          refused = true;
          throw new Error("the commit doesn't have the bot's name and UTC dates, so it wasn't pushed");
        }
        git(["push", "-q", "origin", `${commit}:${target}`]);
        return;
      } catch (e) {
        // a push can also fail after the branch took it: the next try reads it again and finds our change there
        if (refused || n >= TRIES) throw e;
        log.warn(`push to ${branch}, try ${n}/${TRIES}: ${(e as Error).message.split("\n")[0].slice(0, 200)}`);
        await sleep(1000 * n + Math.random() * 1000);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Once a queue item is on main, only its results, holds and slots may change. A different item never replaces it. */
function assertSameItem(path: string, old: string | undefined, next: string) {
  if (old === undefined || !/^data\/queue\/[^/]+\/[^/]+\.json$/.test(path) || path.endsWith("/plan.json")) return;
  const fixed = (text: string) => {
    const { status, hold_reason, posts, ...rest } = JSON.parse(text);
    return stableJson([rest, Array.isArray(posts) ? posts.map(p => [p?.platform, p?.format]) : posts]);
  };
  let same = false;
  try { same = fixed(old) === fixed(next); } catch { /* one of them can't be read */ }
  if (!same) throw new Error(`a different item is already at ${path}, so it wasn't replaced`);
}

/** Save text files to main. It refuses to replace a different queue item. */
export const pushToMain: Push = (message, change) => pushFiles("main", message, readBytes => {
  const read: Read = path => readBytes(path)?.toString("utf8");
  const files = change(read);
  for (const [path, text] of Object.entries(files)) assertSameItem(path, read(path), text);
  return files;
});

/** Add one file to the public media branch, byte for byte. A different file that's already there is never replaced. */
export const addToMedia = (path: string, data: Buffer) => pushFiles("media", `media: ${path}`, (read): Record<string, Buffer> => {
  const there = read(path);
  if (there && !there.equals(data)) throw new Error(`a different file is already at ${path} on the media branch, so it wasn't replaced`);
  return there ? {} : { [path]: data };
});
