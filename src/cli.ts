// Run this on a staging copy, never on the live database: while it runs, it holds locks on your tables.
import { parseArgs } from "node:util";
import pg from "pg";
import { checkDoors, verdict, type Person } from "./doors.ts";
import { print } from "./print.ts";

const { values } = parseArgs({ options: { intruder: { type: "string" }, owner: { type: "string" }, "company-column": { type: "string" }, schema: { type: "string" } } });
const person = (value = ""): Person => { const [user = "", company = ""] = value.split(":"); return { user, company }; };
const intruder = person(values.intruder), owner = person(values.owner);
if (!process.env.DATABASE_URL || !intruder.company || !owner.company) {
  console.error("DATABASE_URL=postgres://... node src/cli.ts --intruder <user id>:<company id> --owner <user id>:<company id> [--company-column company_id] [--schema public]");
  process.exit(2);
}
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const report = await checkDoors(client, {
    intruder, owner,
    ...(values.schema ? { schema: values.schema } : {}),
    ...(values["company-column"] ? { companyColumn: values["company-column"] } : {}),
  });
  console.log(print(report));
  process.exitCode = verdict(report).safe ? 0 : 1;
} finally {
  await client.end();
}
