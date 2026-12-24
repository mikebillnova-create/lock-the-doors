import type { TableReport } from "../src/doors.ts";

const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const isOpen = (r: TableReport) => [r.visitor, r.read, r.change, r.remove, r.add, r.move].some((d) => d.state === "open");

export const ROOMS: Record<string, string> = {
  projects: "Projects", budgets: "Budgets", drawings: "Drawings", contracts: "Contracts",
  schedule: "Schedule", members: "Members", companies: "Companies", project_totals: "Project totals",
};

/** What the report says about one room, in words. */
export function words(r: TableReport): string {
  if (!isOpen(r)) return r.own.state === "open" ? "Locked. Ana sees only Acorn’s." : "Locked for everybody. That is broken too.";
  if (r.table === "members") return "Ana can move herself into Birch.";
  const them = r.table === "schedule" ? "it" : "them";
  const write = [r.change.state === "open" && `overwrite ${them}`, r.remove.state === "open" && `delete ${them}`, r.add.state === "open" && `add to ${them}`].filter(Boolean) as string[];
  const list = write.length > 1 ? `${write.slice(0, -1).join(", ")} and ${write.at(-1)}` : write[0];
  if (r.visitor.state === "open") return `Anyone can read ${them}, without signing in.${list ? ` Ana can also ${list}.` : ""}`;
  if (r.read.state === "open") return `Ana can read ${them}${list ? `, ${list}` : ""}.`;
  return `Ana can ${list}${r.change.state === "open" ? `, though she cannot read ${them}` : ""}.`;
}

/** The row Ana was never meant to see. */
export function leaked(r: TableReport): string {
  const s = r.seen;
  if (!s) return "";
  const usd = (n: unknown) => `$${Number(n).toLocaleString("en-US")}`;
  if (r.table === "budgets") return `${s.item}, ${usd(s.amount_usd)}`;
  if (r.table === "drawings") return `${s.sheet}, version ${s.version}`;
  if (r.table === "project_totals") return `${s.project}, ${usd(s.total_usd)}`;
  return "";
}

const say = (r: TableReport) => `<p>${esc(words(r))}</p>${leaked(r) ? `<p class="leak">${esc(leaked(r))}</p>` : ""}`;

/** One list for both revisions, so the switch works without scripting and the doors can swing. */
export function rooms(first: TableReport[], fixed: TableReport[]): string {
  return Object.entries(ROOMS).map(([table, title]) => {
    const [a, b] = [first, fixed].map((report) => report.find((r) => r.table === table)!);
    return `<li class="room${isOpen(a!) ? " open-1" : ""}${isOpen(b!) ? " open-2" : ""}" data-table="${table}">
        <h3>${title}</h3><div class="say say-1">${say(a!)}</div><div class="say say-2">${say(b!)}</div>
        <svg class="door" viewBox="-2 -2 64 64" aria-hidden="true"><path class="gap" d="M0 0H60"/><path class="swing" d="M60 0A60 60 0 0 1 0 60"/><path class="leaf" d="M0 0H60"/></svg></li>`;
  }).join("\n      ");
}
