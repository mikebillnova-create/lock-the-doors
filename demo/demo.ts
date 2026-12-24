import type { Db, Options } from "../src/doors.ts";

export const PEOPLE: Pick<Options, "intruder" | "owner"> = {
  intruder: { user: "a0000000-0000-4000-8000-0000000000aa", company: "a0000000-0000-4000-8000-000000000001" }, // Ana, Acorn
  owner: { user: "b0000000-0000-4000-8000-0000000000bb", company: "b0000000-0000-4000-8000-000000000001" }, // Ben, Birch
};

/** The open door on `members`, used for real: Ana joins Birch, then opens a contract that reads as locked in the table. */
export async function walkIn(db: Db): Promise<{ title: string; terms: string } | undefined> {
  await db.query("begin");
  try {
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: PEOPLE.intruder.user })]);
    await db.query("set local role authenticated");
    await db.query("update members set company_id = $1 where user_id = auth.uid()", [PEOPLE.owner.company]);
    const { rows } = await db.query("select title, terms from contracts where title = 'Land purchase'");
    return rows[0] as { title: string; terms: string } | undefined;
  } catch {
    return undefined; // after the fix the update itself is refused
  } finally {
    await db.query("rollback");
  }
}
