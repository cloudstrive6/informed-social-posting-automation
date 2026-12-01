/**
 * Piece IDs (L1, S2, C1). The code makes every ID; whatever an agent writes is thrown away. IDs go into GitHub job
 * lists, folder names and commands, so anything else is refused. (Before 2026-12-01 the strategist's own text went
 * straight into a shell command, and it plans from summaries of public posts.) Test: scripts/piece-id-selftest.ts.
 */
export const PIECE_ID = /^[LSC][1-9][0-9]?$/;
const LETTER = { long: "L", short: "S", carousel: "C" } as const;
type Piece = { id: string; kind: keyof typeof LETTER };

export function assertPieceId(id: unknown): asserts id is string {
  if (typeof id !== "string" || !PIECE_ID.test(id)) throw new Error(`unsafe piece id: ${JSON.stringify(id)?.slice(0, 60)}`);
}

export function assertContentDate(date: unknown): asserts date is string {
  if (typeof date !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date)) throw new Error(`bad content date: ${JSON.stringify(date)?.slice(0, 60)}`);
}

/** Replace every ID with the next one for its kind: L1, S1, S2, S3, C1. IDs in `used` (flat-space items that day) are skipped. */
export function assignIds<T extends Piece>(pieces: T[], used: string[] = []): T[] {
  const n: Record<string, number> = {};
  for (const p of pieces) {
    if (!Object.hasOwn(LETTER, p.kind)) throw new Error(`unknown kind: ${JSON.stringify(p.kind)?.slice(0, 60)}`);
    do p.id = `${LETTER[p.kind]}${(n[p.kind] = (n[p.kind] ?? 0) + 1)}`; while (used.includes(p.id));
    assertPieceId(p.id);
  }
  return pieces;
}

/** Swap only rejected pieces for their replacements. A replacement never changes a piece's ID or kind. */
export function mergeReplacements<T extends Piece>(pieces: T[], rejected: T[], replacements: T[]): T[] {
  const ids = new Set(rejected.map(p => p.id));
  const by = new Map(replacements.map(p => [p.id, p]));
  return pieces.map(p => (ids.has(p.id) && by.has(p.id) ? { ...by.get(p.id)!, id: p.id, kind: p.kind } : p));
}
