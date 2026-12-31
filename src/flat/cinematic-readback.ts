import { fileSha } from "./state.js";
import type { Store } from "./store.js";

export async function verifyStoredFile(store: Store, sha: string, destination: string) {
  if (!/^[0-9a-f]{64}$/.test(sha) || !(await store.download("blobs/" + sha, destination)) || fileSha(destination) !== sha)
    throw Error("Private V3 file failed readback");
}
