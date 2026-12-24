import { ATTEMPTS, verdict, type TableReport } from "./doors.ts";

const HEAD = { visitor: "not signed in", read: "read", change: "change", remove: "delete", add: "add", move: "move over" };
const CELL = { locked: "locked", open: "OPEN", untested: "?", "n/a": "-" };

export function print(report: TableReport[]): string {
  const table = [["", "own rows", ...ATTEMPTS.map((a) => HEAD[a])],
    ...report.map((r) => [r.table, r.own.state === "open" ? "ok" : r.own.state === "locked" ? "LOCKED OUT" : "?", ...ATTEMPTS.map((a) => CELL[r[a].state])])];
  const width = table[0]!.map((_, i) => Math.max(...table.map((row) => row[i]!.length)));
  const v = verdict(report);
  const notes = report.flatMap((r) => [r.own, ...ATTEMPTS.map((a) => r[a])].map((d) => d.note).filter((n, i, all) => n && all.indexOf(n) === i).map((n) => `  ${r.table}: ${n}`));
  return [...table.map((row) => row.map((cell, i) => cell.padEnd(width[i]!)).join("  ").trimEnd()), "",
    `${v.open.length} open doors, ${v.lockedOut.length} tables that lock out their own people, ${v.untested.length} not fully tested.`, ...(notes.length ? ["", ...notes] : [])].join("\n");
}
