/** Two rules on the disk, each tried on 1,000 or more generated calls: a scaffold never touches a file that is there, and a test never drops what it was asked. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { CATALOG } from "../src/catalog.js";
import { initCommand } from "../src/commands/init.js";
import { installCommand } from "../src/commands/install.js";
import { writeNewFiles } from "../src/new-files.js";
import { getAdvancedTemplate, getBasicTemplate, getMcpTemplate } from "../src/templates/index.js";

const root = realpathSync(mkdtempSync(join(tmpdir(), "skillsmith-keeps-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => (vi.restoreAllMocks(), (process.exitCode = undefined)));
let seed = 20261228;
const rand = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];

interface Answer { id: number; result?: { content: { text: string }[] }; error?: { code: number; message: string } }
/** The real server, in this process, on the real disk. */
async function serve(calls: { name: string; arguments: object }[]): Promise<Answer[]> {
  let out = "";
  const lines = calls.map((params, id) => JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params }) + "\n");
  vi.spyOn(process, "stdin", "get").mockReturnValue(Readable.from(lines.map((l) => Buffer.from(l)), { objectMode: false }) as never);
  vi.spyOn(process.stdout, "write").mockImplementation(((text: string, sent?: () => void) => ((out += text), sent?.(), true)) as never);
  const closed = new Promise((done) => vi.spyOn(process, "exit").mockImplementation(done as never));
  vi.resetModules();
  await import("../src/mcp/server.js");
  await closed;
  return (out.trim().split("\n").map((l) => JSON.parse(l)) as Answer[]).sort((a, b) => a.id - b.id);
}

/** Every file below a folder, with its text. */
function files(dir: string): Record<string, string> {
  if (!existsSync(dir)) return {};
  const names = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  return Object.fromEntries(names.map((f) => join(f.parentPath, f.name)).sort().map((path) => [path.slice(dir.length + 1), readFileSync(path, "utf8")]));
}

it("a plain file where a folder must go stops everything before the first file is written", async () => {
  const dir = join(root, "plain-file");
  mkdirSync(dir), writeFileSync(join(dir, "evals"), "mine");
  await expect(writeNewFiles(dir, { "SKILL.md": "a", "evals/one.json": "b" })).rejects.toThrow(/nothing was written/);
  expect(files(dir)).toEqual({ evals: "mine" });
});

it("init, install and skillsmith_init write all their files or none, and never change one that is there", async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  const templates = { basic: getBasicTemplate, advanced: getAdvancedTemplate, mcp: getMcpTemplate };
  const cases = Array.from({ length: 1200 }, (_, i) => {
    const how = pick(["init", "install", "mcp"] as const);
    const template = pick(["basic", "advanced", "mcp"] as const);
    const name = how === "install" ? pick(CATALOG).name : pick(["demo", "null", "a-1"]);
    const dir = join(root, String(i), name);
    const makes = how === "install" ? ["SKILL.md"] : Object.keys(templates[template](name));
    for (const file of ["SKILL.md", "notes.md", ...makes]) {
      if (rand() < 0.15) mkdirSync(dirname(join(dir, file)), { recursive: true }), writeFileSync(join(dir, file), pick(["", "mine", "---\nname: mine\n---\n"]));
    }
    return { how, template, name, dir, makes, before: files(dir), done: false };
  });
  for (const c of cases.filter((c) => c.how !== "mcp")) {
    const parent = dirname(c.dir);
    const run = c.how === "init" ? initCommand(c.name, { template: c.template, dir: parent }) : installCommand(c.name, { global: false, dir: parent });
    c.done = await run.then(() => true, () => false);
  }
  const mcp = cases.filter((c) => c.how === "mcp");
  const answers = await serve(mcp.map(({ name, template, dir }) => ({ name: "skillsmith_init", arguments: { name, template, dir } })));
  mcp.forEach((c, i) => (c.done = answers[i].error === undefined));

  const broken = cases.filter(({ dir, makes, before, done }) => {
    const after = files(dir);
    const free = makes.every((file) => !(file in before));
    const kept = Object.entries(before).every(([file, text]) => after[file] === text);
    const added = Object.keys(after).filter((file) => !(file in before)).sort();
    return !kept || done !== free || added.join() !== (free ? [...makes].sort().join() : "");
  });
  expect(broken.slice(0, 3)).toEqual([]);
}, 60_000);

it("skillsmith_test judges the path it was given, as strictly as it was asked, or gives an error", async () => {
  const skill = "---\nname: demo\ndescription: Use it.\n---\n# Demo\n\nA demo.\n\n## When to Use\n\nNow.\n\n## Steps\n\n1. Go.\n";
  const [plain, full] = ["plain", "full"].map((name) => join(root, name));
  for (const dir of [plain, full]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(plain, "SKILL.md"), skill); // two warnings: no example, no output section
  writeFileSync(join(full, "SKILL.md"), skill + "\n## Example\n\nx\n\n## Output\n\ny\n");
  const cases = Array.from({ length: 1000 }, () => {
    const path = rand() < 0.8 ? pick([plain, full, join(plain, "SKILL.md")]) : pick(["", null, undefined, 5, [full], {}, join(root, "gone")]);
    const strict = pick<unknown>([undefined, null, "", false, "false", true, "true", true, "true", "True", "TRUE", "yes", "1", 1, 0, "strict", [true], {}]);
    const clear = [undefined, null, "", false, "false", true, "true"].includes(strict as string);
    const isStrict = strict === true || strict === "true";
    const known = typeof path === "string" && path.startsWith(root) && !path.endsWith("gone");
    return { path, strict, want: known && clear ? String(path === full || !isStrict) : "error" };
  });
  const answers = await serve(cases.map(({ path, strict }) => ({ name: "skillsmith_test", arguments: { path, strict } })));
  const got = answers.map((a) => (a.error ? "error" : String(JSON.parse(a.result!.content[0].text).passed)));
  expect(cases.map((c, i) => ({ ...c, got: got[i] })).filter((c) => c.got !== c.want).slice(0, 3)).toEqual([]);
}, 60_000);
