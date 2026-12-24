import { checkDoors, verdict, type TableReport } from "../src/doors.ts";
import { print } from "../src/print.ts";
import { PEOPLE, walkIn } from "../demo/demo.ts";
import { rooms } from "./plan.ts";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const button = $<HTMLButtonElement>("#run"), status = $("#status"), plan = $("#plan"), raw = $("#raw");
const paint = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
const text = async (path: string) => (await fetch(path)).text();
const unzip = async (path: string, type: string) => {
  const response = await fetch(path);
  if (!response.ok || !response.body) throw new Error(`${path}: ${response.status}`);
  return new Response(response.body.pipeThrough(new DecompressionStream("gzip")), { headers: { "content-type": type } });
};

button.addEventListener("click", async () => {
  button.disabled = true;
  plan.classList.add("waiting"); // shut every door until this browser has its own answer
  try {
    status.textContent = "Fetching a real Postgres database, 5 MB.";
    const [{ PGlite }, wasm, init, data, schema, before, after] = await Promise.all([
      import("@electric-sql/pglite"),
      unzip("pglite.wasm.gz", "application/wasm").then((r) => WebAssembly.compileStreaming(r)),
      unzip("initdb.wasm.gz", "application/wasm").then((r) => WebAssembly.compileStreaming(r)),
      unzip("pglite.data.gz", "application/octet-stream").then((r) => r.blob()),
      text("schema.sql"), text("before.sql"), text("after.sql"),
    ]);
    status.textContent = "Starting it in this tab, then signing in as Ana.";
    await paint();
    const db = await PGlite.create({ pgliteWasmModule: wasm, initdbWasmModule: init, fsBundle: data });
    await db.exec(schema);
    await db.exec(before);
    const start = performance.now();
    const contract = await walkIn(db);
    const first = await checkDoors(db, PEOPLE);
    await db.exec(after);
    const fixed = await checkDoors(db, PEOPLE);
    const seconds = ((performance.now() - start) / 1000).toFixed(1);
    const count = (report: TableReport[]) => verdict(report).open.length;

    plan.innerHTML = rooms(first, fixed);
    await paint();
    raw.textContent = `FIRST VERSION\n\n${print(first)}\n${contract ? `Ana moved herself into Birch and read: ${contract.title}, ${contract.terms}\n` : ""}\nAFTER THE FIX\n\n${print(fixed)}`;
    status.textContent = `Done in ${seconds} seconds, in your own browser. ${count(first)} ways in before the fix, ${count(fixed)} after it.`;
    button.textContent = "Run it again";
  } catch (error) {
    status.textContent = `It did not start in this browser (${error instanceof Error ? error.message : error}). The drawing shows the result of the last build.`;
  } finally {
    plan.classList.remove("waiting");
    button.disabled = false;
  }
});
