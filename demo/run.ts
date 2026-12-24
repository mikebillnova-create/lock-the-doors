import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { checkDoors } from "../src/doors.ts";
import { print } from "../src/print.ts";
import { PEOPLE, walkIn } from "./demo.ts";

const db = new PGlite();
for (const [file, title] of [["schema"], ["before", "FIRST VERSION"], ["after", "AFTER THE FIX"]] as const) {
  await db.exec(await readFile(new URL(`${file}.sql`, import.meta.url), "utf8"));
  if (!title) continue;
  const contract = await walkIn(db);
  console.log(`\n${title}\n\n${print(await checkDoors(db, PEOPLE))}`);
  console.log(contract ? `Ana moved herself into Birch and read: ${contract.title}, ${contract.terms}` : "Ana could not move herself into Birch.");
}
