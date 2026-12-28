/** The takes to send, from "t00_r1_0 t00_r2_1": one to four names, each exactly the form a saved take has, so a name can never be a path. */
export function takeNames(list: string | undefined): string[] {
  const names = [...new Set((list ?? "").split(/[\s,]+/).filter(Boolean))];
  if (!names.length || names.length > 4 || names.some(n => !/^t\d\d_r\d+_\d+$/.test(n))) throw new Error("name one to four saved takes");
  return names;
}
