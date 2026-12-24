// Runs the demo for real, draws the result into the page, and packs Postgres next to it. Output: dist/
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { build } from "esbuild";
import { checkDoors, verdict } from "../src/doors.ts";
import { print } from "../src/print.ts";
import { PEOPLE } from "../demo/demo.ts";
import { isOpen, rooms } from "./plan.ts";

const root = new URL("../", import.meta.url), at = (path: string) => new URL(path, root);
const sql = (name: string) => readFile(at(`demo/${name}.sql`), "utf8");
await rm(at("dist"), { recursive: true, force: true });
await mkdir(at("dist"), { recursive: true });

const db = new PGlite();
await db.exec(await sql("schema"));
await db.exec(await sql("before"));
const first = await checkDoors(db, PEOPLE);
await db.exec(await sql("after"));
const fixed = await checkDoors(db, PEOPLE);
if (!verdict(fixed).safe) throw new Error("the fixed version still has an open door");

const fill: Record<string, string> = {
  rooms: rooms(first, fixed),
  open1: String(first.filter(isOpen).length), open2: String(fixed.filter(isOpen).length), total: String(first.length),
  raw: `FIRST VERSION\n\n${print(first)}\n\nAFTER THE FIX\n\n${print(fixed)}`.replaceAll("<", "&lt;"),
};
const page = (await readFile(at("site/index.html"), "utf8")).replace(/\{\{(\w+)\}\}/g, (_, key: string) => fill[key] ?? (() => { throw new Error(`no value for ${key}`); })());
await writeFile(at("dist/index.html"), page);
await copyFile(at("site/style.css"), at("dist/style.css"));
for (const name of ["schema", "before", "after"]) await copyFile(at(`demo/${name}.sql`), at(`dist/${name}.sql`));
for (const weight of [400, 600]) await copyFile(at(`node_modules/@fontsource/barlow/files/barlow-latin-${weight}-normal.woff2`), at(`dist/barlow-${weight}.woff2`));
for (const file of ["pglite.wasm", "initdb.wasm", "pglite.data"])
  await writeFile(at(`dist/${file}.gz`), gzipSync(await readFile(at(`node_modules/@electric-sql/pglite/dist/${file}`)), { level: 9 }));
await build({
  entryPoints: [at("site/main.ts").pathname], outdir: at("dist").pathname, entryNames: "app", bundle: true, splitting: true, format: "esm", minify: true,
  target: "es2022", platform: "browser", external: ["fs", "fs/promises", "path", "url", "util", "module", "node:*", "os", "crypto", "stream"], logLevel: "warning",
});
console.log(`dist/: ${fill.open1} of ${fill.total} rooms open before, ${fill.open2} after`);
