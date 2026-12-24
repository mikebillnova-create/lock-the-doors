/**
 * Signs in as someone from company A and tries every table that holds company B's rows.
 * Everything happens inside one transaction that is rolled back, so the database ends up as it was.
 */
export type Row = Record<string, unknown>;

/** Works with `pg` (a real database) and with PGlite (Postgres inside Node or a browser tab). */
export interface Db {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

export interface Person {
  /** The user id your policies see, `auth.uid()` on Supabase. */
  user: string;
  /** The id of the company this person belongs to. */
  company: string;
}

export interface Options {
  /** Tries the doors. */
  intruder: Person;
  /** Owns the rows behind them. */
  owner: Person;
  schema?: string;
  /** The column that says which company a row belongs to. */
  companyColumn?: string;
  /** Database role of a signed-in user. */
  signedIn?: string;
  /** Database role of a visitor who has not signed in. */
  visitor?: string;
}

export type State = "locked" | "open" | "untested" | "n/a";

export interface Door {
  state: State;
  /** Why it is untested, or what stopped an attempt that got past the policies. */
  note?: string;
}

export interface TableReport {
  table: string;
  kind: "table" | "view";
  /** How a row is traced to its company, for example `project_id > projects.company_id`. */
  via: string;
  /** The intruder's own row must stay readable. Locking everybody out is not a fix. */
  own: Door;
  /** A visitor who has not signed in reads the owner's row. */
  visitor: Door;
  read: Door;
  change: Door;
  remove: Door;
  add: Door;
  /** The intruder hands their own row to the other company. On a membership table that means walking in. */
  move: Door;
  /** The owner's row as the intruder saw it, when `read` is open. */
  seen?: Row;
}

export const ATTEMPTS = ["visitor", "read", "change", "remove", "add", "move"] as const;

interface Column {
  name: string;
  pk: boolean;
  has_default: boolean;
  generated: boolean;
  can_select: boolean;
  visitor_select: boolean;
  can_insert: boolean;
  can_update: boolean;
}
interface Relation { oid: number; name: string; kind: string; columns: Column[] }
interface Link { from: string; column: string; to: string; target: string }

const q = (name: string) => `"${name.replaceAll('"', '""')}"`;
const NA: Door = { state: "n/a" };
interface Seen extends Door { row?: Row }

export async function checkDoors(db: Db, options: Options): Promise<TableReport[]> {
  const { intruder, owner } = options;
  const schema = options.schema ?? "public";
  const companyColumn = options.companyColumn ?? "company_id";
  const signedIn = options.signedIn ?? "authenticated";
  const visitor = options.visitor ?? "anon";

  const rows = async <T = Row>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as T[];
  const full = (table: string) => `${q(schema)}.${q(table)}`;

  const roles = (await rows<{ rolname: string }>("select rolname from pg_roles where rolname = any($1)", [[signedIn, visitor]])).map((r) => r.rolname);
  if (!roles.includes(signedIn)) throw new Error(`role "${signedIn}" does not exist in this database`);
  const hasVisitor = roles.includes(visitor);

  const relations = await rows<Relation>(
    `select c.oid::int as oid, c.relname as name, c.relkind::text as kind,
       (select jsonb_agg(jsonb_build_object(
          'name', a.attname, 'pk', coalesce(i.indisprimary, false),
          'has_default', a.atthasdef or a.attidentity <> '', 'generated', a.attgenerated <> '' or a.attidentity = 'a',
          'can_select', has_column_privilege($2, c.oid, a.attnum, 'select'),
          'visitor_select', $3 <> '' and has_column_privilege(coalesce(nullif($3, ''), $2), c.oid, a.attnum, 'select'),
          'can_insert', has_column_privilege($2, c.oid, a.attnum, 'insert'),
          'can_update', has_column_privilege($2, c.oid, a.attnum, 'update')) order by a.attnum)
        from pg_attribute a
        left join pg_index i on i.indrelid = c.oid and i.indisprimary and a.attnum = any(i.indkey)
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
     from pg_class c
     where c.relnamespace = (select oid from pg_namespace where nspname = $1) and c.relkind in ('r', 'p', 'v', 'm') and not c.relispartition
     order by c.relkind in ('v', 'm'), c.relname`,
    [schema, signedIn, hasVisitor ? visitor : ""],
  );
  const links = await rows<Link>(
    `select f.relname as "from", a.attname as "column", t.relname as "to", b.attname as target
     from pg_constraint k
     join pg_class f on f.oid = k.conrelid join pg_class t on t.oid = k.confrelid
     join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
     join pg_attribute b on b.attrelid = k.confrelid and b.attnum = k.confkey[1]
     where k.contype = 'f' and cardinality(k.conkey) = 1
       and f.relnamespace = (select oid from pg_namespace where nspname = $1) and t.relnamespace = f.relnamespace
     order by k.conname`,
    [schema],
  );
  const hasCompany = new Set(relations.filter((r) => r.columns.some((c) => c.name === companyColumn)).map((r) => r.name));
  const companies = links.find((l) => l.column === companyColumn);

  /** Shortest chain of foreign keys from a table to one that names the company. */
  function trace(table: string): Link[] | undefined {
    const seen = new Set([table]);
    let paths: Link[][] = [[]];
    while (paths.length) {
      const next: Link[][] = [];
      for (const path of paths) {
        const at = path.at(-1)?.to ?? table;
        if (hasCompany.has(at)) return path;
        for (const l of links) if (l.from === at && !seen.has(l.to)) { seen.add(l.to); next.push([...path, l]); }
      }
      paths = next;
    }
    return undefined;
  }

  const report: TableReport[] = [];
  await db.query("begin");
  try {
    // A foreign key can stop a delete that the policies allow, which would hide an open door. Rolled back with the rest.
    for (const k of await rows<{ t: string; name: string }>(
      `select conrelid::regclass::text as t, conname as name from pg_constraint
       where contype = 'f' and conparentid = 0 and connamespace = (select oid from pg_namespace where nspname = $1)`, [schema]))
      await db.query(`alter table ${k.t} drop constraint ${q(k.name)}`);

    for (const rel of relations) report.push(await tryTable(rel));
  } finally {
    await db.query("rollback");
  }
  return report;

  async function tryTable(rel: Relation): Promise<TableReport> {
    const isView = rel.kind === "v" || rel.kind === "m";
    const t = full(rel.name);
    const out: TableReport = { table: rel.name, kind: isView ? "view" : "table", via: "", own: NA, visitor: NA, read: NA, change: NA, remove: NA, add: NA, move: NA };
    const untested = (note: string): TableReport => {
      const door: Door = { state: "untested", note };
      return { ...out, own: door, visitor: hasVisitor ? door : NA, read: door, ...(isView ? {} : { change: door, remove: door, add: door, move: door }) };
    };

    const isCompanies = companies?.to === rel.name;
    const path = isCompanies ? [] : trace(rel.name);
    if (!path) return untested(`no ${companyColumn} column, and no foreign key leads to one`);
    const ownerColumn = isCompanies ? companies.target : companyColumn;
    out.via = [...path.map((l) => l.column), `${path.length ? path.at(-1)!.to + "." : ""}${ownerColumn}`].join(" > ");
    const joins = path.map((l, i) => `join ${full(l.to)} j${i + 1} on ${i ? `j${i}` : "t"}.${q(l.column)} = j${i + 1}.${q(l.target)}`).join(" ");
    const find = async (company: string) =>
      (await rows<{ at: string | null; row: Row }>(
        `select ${isView ? "null" : "t.ctid::text"} as at, to_jsonb(t) as row from ${t} t ${joins}
         where ${path.length ? `j${path.length}` : "t"}.${q(ownerColumn)}::text = $1 limit 1`, [company]))[0];
    const theirs = await find(owner.company);
    const mine = await find(intruder.company);
    if (!theirs) return untested("the other company has no row here to try");

    /** Can this role see exactly this row, through the columns it may read? */
    const see = (role: string, row: Row, allowed: (c: Column) => boolean) => {
      const columns = rel.columns.filter(allowed).map((c) => c.name);
      if (!columns.length) return Promise.resolve<Seen>({ state: "locked" });
      const json = `jsonb_build_object(${columns.map((c) => `'${c.replaceAll("'", "''")}', ${q(c)}`).join(", ")})`;
      const wanted = Object.fromEntries(columns.map((c) => [c, row[c]]));
      return attempt(role, async () => {
        const [hit] = await rows<{ row: Row }>(`select ${json} as row from ${t} where ${json} = $1::jsonb limit 1`, [JSON.stringify(wanted)]);
        return async () => (hit ? { state: "open", row: hit.row } : { state: "locked" });
      });
    };
    /** After a blind write: is this row version gone, so was it changed or deleted? */
    const touched = (at: string) => async (): Promise<Door> =>
      (await rows(`select 1 from ${t} where ctid = $1::tid`, [at])).length ? { state: "locked" } : { state: "open" };
    const valueOf = (column: string) => `(select ${q(column)} from jsonb_populate_record(null::${t}, $1::jsonb))`;

    out.own = mine ? flip(await see(signedIn, mine.row, (c) => c.can_select)) : { state: "untested", note: "your own test company has no row here" };
    const { row: seen, ...read } = await see(signedIn, theirs.row, (c) => c.can_select);
    out.read = read;
    if (seen) out.seen = seen;
    if (hasVisitor) out.visitor = strip(await see(visitor, theirs.row, (c) => c.visitor_select));
    if (isView) return out;

    const link = path[0]?.column ?? (isCompanies ? undefined : companyColumn);
    const plain = rel.columns.find((c) => c.can_update && !c.generated && !c.pk && c.name !== link);
    // Writes are blind: no WHERE. With a WHERE clause Postgres also applies the read policy, and that hides open writes.
    out.change = !plain ? { state: "locked" } : await attempt(signedIn, async () => {
      await db.query(`update ${t} set ${q(plain.name)} = ${valueOf(plain.name)}`, [JSON.stringify(theirs.row)]);
      return touched(theirs.at!);
    });
    out.remove = await attempt(signedIn, async () => {
      await db.query(`delete from ${t}`);
      return touched(theirs.at!);
    });
    const insert = rel.columns.filter((c) => c.can_insert && !c.generated && !(c.pk && c.has_default)).map((c) => q(c.name)).join(", ");
    out.add = !insert ? { state: "locked" } : await attempt(signedIn, async () => {
      await db.query(`insert into ${t} (${insert}) select ${insert} from jsonb_populate_record(null::${t}, $1::jsonb)`, [JSON.stringify(theirs.row)]);
      return async () => ({ state: "open" });
    });
    if (link) {
      const may = rel.columns.find((c) => c.name === link)?.can_update;
      out.move = !may ? { state: "locked" } : !mine ? { state: "untested", note: "your own test company has no row here" } : await attempt(signedIn, async () => {
        await db.query(`update ${t} set ${q(link)} = ${valueOf(link)}`, [JSON.stringify(theirs.row)]);
        return touched(mine.at!);
      });
    }
    return out;
  }

  /** Runs `work` as the given role, looks at the result as the database owner, then undoes both. */
  async function attempt(role: string, work: () => Promise<() => Promise<Seen>>): Promise<Seen> {
    await db.query("savepoint door");
    try {
      const claims = role === visitor ? { role } : { sub: intruder.user, role };
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      await db.query(`set local role ${q(role)}`);
      const look = await work();
      await db.query("reset role");
      return await look();
    } catch (error) {
      const { code = "", message = String(error) } = error as { code?: string; message?: string };
      if (code === "42501" || code === "P0001") return { state: "locked" };
      // The policies let the write through; only a data rule (duplicate, missing value) stopped this particular one.
      if (code.startsWith("23")) return { state: "open", note: `past the policies, stopped by a data rule: ${message}` };
      return { state: "untested", note: message };
    } finally {
      await db.query("rollback to savepoint door");
    }
  }
}

const strip = (d: Door): Door => ({ state: d.state, ...(d.note ? { note: d.note } : {}) });
/** For the intruder's own row "open" is the good answer. */
const flip = (d: Door): Door => (d.state === "untested" ? strip(d) : { state: d.state === "open" ? "open" : "locked" });

/** Doors that should be shut, own rows that can no longer be read, and anything that could not be tried. */
export function verdict(report: TableReport[]) {
  const open = report.flatMap((r) => ATTEMPTS.filter((a) => r[a].state === "open").map((a) => ({ table: r.table, attempt: a })));
  const lockedOut = report.filter((r) => r.own.state === "locked").map((r) => r.table);
  const untested = report.filter((r) => [r.own, ...ATTEMPTS.map((a) => r[a])].some((d) => d.state === "untested")).map((r) => r.table);
  return { open, lockedOut, untested, safe: !open.length && !lockedOut.length && !untested.length };
}
