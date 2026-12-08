/**
 * Packs the private scoring kit for the private store. None of its contents or paths are in this repo.
 *
 *   npx tsx scripts/flat-make-kit.ts <spec.json> <output folder> [--upload]
 *
 * Keep the spec and the output folder outside the repo. The spec lists each file and what it's for:
 *   {"files": {"<path in the kit>": "<full path on this computer>"}, "roles": {"score_tool": "<path in the kit>", ...}}
 * It needs every role in KIT_ROLES (src/flat/store.ts). Include any file the scoring tool reads from its own folders.
 *
 * It prints one hash. Save it as the repository variable FLAT_KIT_SHA256. --upload needs the private store's keys.
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { ROOT } from "../src/lib/config.js";
import { fileSha, loadJson, sha256, stable, writeWhole } from "../src/flat/state.js";
import { b2Store, KIT_ROLES, type Store } from "../src/flat/store.js";

interface Spec { files: Record<string, string>; roles: Record<string, string> }

/** Copies the files, writes manifest.json and returns its hash. */
export function packKit(spec: Spec, out: string): string {
  const inside = relative(ROOT, resolve(out));
  if (!inside || (!inside.startsWith("..") && !isAbsolute(inside))) throw new Error("the output folder must be outside the repo");
  const missing = KIT_ROLES.filter(r => !Object.hasOwn(spec.files, spec.roles[r] ?? ""));
  if (missing.length) throw new Error(`the spec is missing: ${missing.join(", ")}`);
  const files: Record<string, string> = {};
  for (const [name, from] of Object.entries(spec.files)) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/.test(name) || name.includes("..")) throw new Error("the spec has an unsafe path");
    const to = join(out, "files", name);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
    files[name] = fileSha(to);
  }
  const manifest = stable({ files, roles: Object.fromEntries(KIT_ROLES.map(r => [r, spec.roles[r]])) });
  writeWhole(join(out, "manifest.json"), manifest);
  return sha256(manifest);
}

/** The list goes up last, so a kit that's only partly uploaded can't be used. */
export async function uploadKit(store: Store, out: string, hash: string) {
  for (const name of Object.keys(loadJson<Spec>(join(out, "manifest.json")).files)) await store.upload(`kit/${hash}/files/${name}`, join(out, "files", name));
  await store.upload(`kit/${hash}/manifest.json`, join(out, "manifest.json"));
}

if (process.argv[1]?.endsWith("flat-make-kit.ts")) {
  const [spec, out, flag] = process.argv.slice(2);
  if (!spec || !out) throw new Error("usage: npx tsx scripts/flat-make-kit.ts <spec.json> <output folder> [--upload]");
  const hash = packKit(loadJson<Spec>(spec), out);
  if (flag === "--upload") await uploadKit(b2Store(), out, hash);
  console.log(hash);
}
