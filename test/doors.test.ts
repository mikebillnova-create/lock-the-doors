import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { checkDoors, verdict, type Options } from "../src/doors.ts";
import { PEOPLE, walkIn } from "../demo/demo.ts";

const sql = (name: string) => readFile(new URL(`../demo/${name}.sql`, import.meta.url), "utf8");
const doors = async (db: PGlite, options: Options = PEOPLE) => {
  const v = verdict(await checkDoors(db, options));
  return { ...v, open: v.open.map((d) => `${d.table}.${d.attempt}`) };
};
/** Everything in the database: rows, policies and foreign keys. */
const snapshot = async (db: PGlite) => {
  const names = (await db.query<{ n: string }>("select relname as n from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")).rows;
  const tables = [];
  for (const { n } of names) tables.push([n, (await db.query(`select to_jsonb(t) as r from public.${n} t order by 1`)).rows]);
  const rules = (await db.query("select polname as n, polrelid::regclass::text as t from pg_policy union all select conname, conrelid::regclass::text from pg_constraint order by 1, 2")).rows;
  return JSON.stringify([tables, rules]);
};
const asAna = async (db: PGlite, statement: string) => {
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: PEOPLE.intruder.user })]);
  await db.query("set role authenticated");
  try { return await db.query(statement); } finally { await db.query("reset role"); }
};

let first: PGlite, fixed: PGlite;
before(async () => {
  const start = async (...files: string[]) => { const db = new PGlite(); for (const f of files) await db.exec(await sql(f)); return db; };
  [first, fixed] = await Promise.all([start("schema", "before"), start("schema", "before", "after")]);
});

test("first version: finds exactly the doors that are open", async () => {
  const { open, lockedOut, untested } = await doors(first);
  assert.deepEqual(open.sort(), [
    "budgets.read", "contracts.change", "contracts.move",
    "drawings.add", "drawings.change", "drawings.move", "drawings.read", "drawings.remove", "drawings.visitor",
    "members.move", "project_totals.read", "project_totals.visitor", "schedule.add"]);
  assert.deepEqual([lockedOut, untested], [[], []]);
});

test("after the fix: every door is shut and people still reach their own rows", async () => {
  assert.equal((await doors(fixed)).safe, true);
  assert.equal(await walkIn(fixed), undefined);
});

test("the check leaves the database as it was", async () => {
  const was = await snapshot(first);
  await checkDoors(first, PEOPLE);
  assert.equal(await snapshot(first), was);
});

test("by hand: Ana overwrites a contract she cannot read, and walks into the other company", async () => {
  await first.query("begin");
  assert.equal((await asAna(first, "select * from contracts where title = 'Land purchase'")).rows.length, 0);
  await asAna(first, "update contracts set terms = 'overwritten'");
  assert.deepEqual((await first.query("select terms from contracts where title = 'Land purchase'")).rows, [{ terms: "overwritten" }]);
  await first.query("rollback");
  assert.deepEqual(await walkIn(first), { title: "Land purchase", terms: "USD 4,400,000, closing 15 March" });
});

test("shutting everybody out is not a fix", async () => {
  await fixed.exec(`drop policy "company projects" on projects`);
  const v = await doors(fixed);
  assert.deepEqual([v.open, v.safe], [[], false]);
  assert.deepEqual(v.lockedOut, ["budgets", "contracts", "drawings", "projects", "schedule", "project_totals"]);
  await fixed.exec(`create policy "company projects" on projects for all to authenticated using (company_id in (select company_id from members where user_id = auth.uid()))`);
  assert.equal((await doors(fixed)).safe, true);
});

test("a foreign key does not hide a delete that the policies allow", async () => {
  await fixed.exec(`create table permits (id serial primary key, budget_id uuid not null references budgets (id));
    insert into permits (budget_id) select id from budgets; alter table permits enable row level security;
    create policy p on permits for select to authenticated using (budget_id in (select id from budgets)); grant select on permits to authenticated;
    create policy "oops" on budgets for delete to authenticated using (true)`);
  await assert.rejects(asAna(fixed, "delete from budgets"), /permits/); // looks safe from the outside
  assert.deepEqual((await doors(fixed)).open, ["budgets.remove"]);
  await fixed.exec(`drop policy "oops" on budgets; drop table permits`);
});

test("a table that cannot be traced to a company is reported, not passed", async () => {
  await fixed.exec("create table notes (id serial primary key, body text); insert into notes (body) values ('x')");
  const v = await doors(fixed);
  assert.deepEqual([v.untested, v.safe], [["notes"], false]);
  await fixed.exec("drop table notes");
});
