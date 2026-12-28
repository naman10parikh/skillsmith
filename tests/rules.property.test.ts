/** Rules that must hold for any input, each tried on 1,000 or more generated ones. When a rule breaks, the test prints the input. */
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { sandboxRunCommand } from "../src/commands/sandbox-run.js";
import { testCommand } from "../src/commands/test.js";

// Stand-ins, so nothing touches the disk, the network or E2B: the one SKILL.md, the paths written, the run log and the sandbox
const fake = vi.hoisted(() => ({ skill: "", written: [] as string[], log: [] as { ok: boolean }[], fails: "", stdout: "", events: [] as string[] }));
const stat = vi.hoisted(() => async () => ({ isFile: () => true, isDirectory: () => false }));
vi.mock("../src/observability/runs.js", () => ({ logRun: (run: { ok: boolean }) => fake.log.push(run) }));
vi.mock("node:fs/promises", () => ({ stat, readFile: async () => fake.skill, mkdir: async (to: string) => fake.written.push(to), writeFile: vi.fn() }));
vi.mock("e2b", () => {
  const step = async (name: string, stdout = "") => (fake.fails === name ? Promise.reject(new Error(name + " failed")) : { stdout });
  const create = async (_template: string, { apiKey }: { apiKey: string }) => {
    new Headers({ "X-API-KEY": apiKey }); // as the SDK does: fetch's own error quotes a key it cannot send
    await step("create");
    fake.events.push("boot");
    const kill = () => (fake.events.push("stop"), step("kill"));
    return { sandboxId: "local", files: { write: () => step("write") }, commands: { run: () => step("run", fake.stdout) }, kill };
  };
  return { Sandbox: { create } };
});
afterEach(() => (vi.restoreAllMocks(), vi.unstubAllEnvs(), (process.exitCode = undefined)));
let seed = 20261228;
const rand = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
const json = JSON.stringify;
const TEXT = ["", "null", "a", "toString", "__proto__", "配置 🚀", String.fromCharCode(0x2028, 0x2029), "\r\n", " x ", "-1", "é".repeat(3000)];

/** The real server, in this process. The input comes in pieces that can cut a character in half. */
async function serve(lines: string[]): Promise<{ id: unknown; result?: { content: { text: string }[] }; error?: { code: number } }[]> {
  let out = "";
  const pieces = Buffer.from(lines.join("\n")).toString("latin1").match(/[^]{1,4099}/g) ?? [];
  vi.spyOn(process, "stdin", "get").mockReturnValue(Readable.from(pieces.map((p) => Buffer.from(p, "latin1")), { objectMode: false }) as never);
  vi.spyOn(process.stdout, "write").mockImplementation(((text: string, sent?: () => void) => ((out += text), sent?.(), true)) as never);
  const closed = new Promise((done) => vi.spyOn(process, "exit").mockImplementation(done as never));
  vi.resetModules();
  await import("../src/mcp/server.js");
  await closed;
  return out.trim().split("\n").map((line) => JSON.parse(line));
}

it("MCP: a request gets one answer under its own id, a line that is no request one error, a notification none; only what exists succeeds", async () => {
  const cases = Array.from({ length: 1500 }, (_, i) => {
    const id = pick([i, -i - 1, i + 0.5, 2 ** 53 - 1 - i, i + pick(TEXT)]);
    const known = pick(["ping", "tools/list", "initialize"]);
    const init = pick([{}, { name: pick([null, 7, "A b", ["ab"], ...TEXT.slice(5)]) }, { name: "ok", template: pick(["Basic", 5, "x"]) }]);
    const call = { id, method: "tools/call", params: pick([undefined, null, [], 5, { name: pick(TEXT) }, { name: "skillsmith_init", arguments: { ...init, dir: "d" + i } }]) };
    return pick<{ line: string; id?: unknown; want?: string | number }>([
      { line: json({ jsonrpc: "2.0", id, method: known }), id, want: "success" },
      { line: json(pick([call, { id, method: pick([...TEXT, "notifications/cancelled", known + " "]) }])), id, want: "error" },
      { line: json(pick([null, 12, -0.5, true, [], {}, [call], { method: 5 }, ...TEXT])), id: null, want: -32600 },
      { line: pick([json(call).slice(0, -1 - Math.floor(rand() * 9)), "hello", "{", "NaN"]), id: null, want: -32700 },
      { line: pick(["", " \r", json({ method: pick([known, "notifications/cancelled", ...TEXT]), params: pick(TEXT) })]) },
    ]);
  });
  const answers = await serve(cases.map((c) => c.line));
  const noId = answers.filter((a) => a.id === null); // these come in the order of their lines
  const broken = cases.filter(({ id, want }) => {
    const got = id === undefined ? [] : id === null ? noId.splice(0, 1) : answers.filter((a) => a.id === id);
    return got.map((a) => (typeof want === "number" ? a.error?.code : a.error ? "error" : "success")).join() !== String(want ?? "");
  });
  expect({ broken, answers: answers.length, written: fake.written }).toEqual({ broken: [], answers: cases.filter((c) => c.want).length, written: [] });
});

// Each part of a skill: as it can really be written, and as text that only looks like it
const PARTS = [
  [["name: demo", "name:\tdemo", "name: 'демо' # shown"], ["", "name:", "name:demo", "name: ''", "name: # todo", "name: null"]],
  [["description: Use it.\n# Demo\n---", "description:\n  Use it.\n---", "description: # shown\n  Use it.\n---"], ["---", 'description: "" # todo\n---', "description: ~\n---", "description: x"]],
  [["# Demo", "  #\t配置 🚀"], ["", "#", "# \n\nDemo", "#Demo", "~~~\n# Demo\n~~~"]],
  [["## When to Use", "   ### trigger"], ["", "##\nWhen asked.", "Write ## When to Use"]],
  [["## Steps", " ## How it works"], ["", "## \n\nSteps follow.", "- ~~~md\n## Steps\n~~~"]],
  [["app/[id]/home/x.tsx", "runs/<name>/tmp/x https://a.io/home/x", "../(app)/a/**/var/x"], ["/Users/al/x", "(/home/al)", "cc -I/home/al/x", "[a/b](/tmp/x)", "a/b:/var/x"]],
];
it("validator: a skill passes exactly when every part is there, in the CLI, the MCP server and the hook", async () => {
  const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;
  const hook = readFileSync(new URL("../hooks/check-skill.cjs", import.meta.url), "utf8").replace(/^#!.*/, "") + "\nreturn problems;";
  const problems = new Function("require", "process", hook)(() => ({}), { stdin: { on: () => 0 } }) as (text: string) => string[];
  const skills = Array.from({ length: 1000 }, () => {
    const parts = PARTS.map(([real, looks]) => (rand() < 0.93 ? { text: pick(real), real: true } : { text: pick(looks), real: false }));
    let text = "---\n" + parts.map((p, i) => p.text + "\n" + (i > 1 ? pick(TEXT) + "\n" : "")).join("");
    if (rand() < 0.2) text += "w ".repeat(Math.max(0, pick([2000, 2001, 3000, 3001]) - words(text)));
    text = text.replace(/\r?\n/g, pick(["\n", "\r\n"]));
    const passed = parts.every((p) => p.real) && words(text) <= 3000;
    return rand() < 0.1 ? { text: text.slice(0, rand() * text.length) } : { text, passed }; // cut off: the three must still agree
  });
  const served = await serve(skills.map(({ text }, id) => json({ id, method: "tools/call", params: { name: "skillsmith_validate_spec", arguments: { content: text } } })));
  const [log, broken] = [vi.spyOn(console, "log").mockImplementation(() => undefined), [] as object[]];
  for (const [id, { text, passed }] of skills.entries()) {
    fake.skill = text;
    await testCommand("SKILL.md", { strict: false, json: true });
    const out = [log.mock.lastCall?.[0], served.find((a) => a.id === id)?.result?.content[0].text].map((o) => JSON.parse(String(o)));
    const small = out.map((o) => o.results.find((r: { name: string }) => r.name === "Token efficiency").passed);
    const got = json([small, ...out.map((o) => o.passed), !problems(text).length]);
    if (got !== json([Array(2).fill(words(text) <= 2000), ...Array(3).fill(passed ?? out[0].passed)])) broken.push({ text: text.replace(/(..?)\1{20,}/g, "$1 (many)"), passed, got });
  }
  expect(broken).toEqual([]);
});

it("sandbox-run: the key is never printed or logged, a booted sandbox is always stopped, and only six passes pass", async () => {
  let said = "";
  for (const to of ["log", "error"] as const) vi.spyOn(console, to).mockImplementation((...out) => void (said += out.join(" ")));
  const broken = [];
  for (let i = 0; i < 1000; i++) {
    const [secret, usable] = ["e2b_" + Math.floor(rand() * 1e9), rand() < 0.7]; // usable: fetch can send it
    const key = pick(usable ? [secret, " " + secret + "\r\n"] : [secret + "\nx" + pick(TEXT) + "x", "# key\r\n" + secret, "“" + secret, "", " \n"]);
    const checks = ["frontmatter", "title", "trigger", "steps", "tokens", "paths"].map((name) => name + (rand() < 0.95 ? "|pass|" : "|fail|"));
    Object.assign(fake, { fails: pick(["", "", "", "create", "write", "run", "kill"]), stdout: checks.join("\n"), events: [], log: [] });
    vi.stubEnv("E2B_API_KEY", key);
    [said, process.exitCode] = ["", 0];
    await sandboxRunCommand("SKILL.md", { template: "base", json: rand() < 0.5 });
    const passes = usable && ["", "kill"].includes(fake.fails) && !fake.stdout.includes("fail");
    const got = json([(said + json(fake.log)).includes(secret), fake.events, process.exitCode, fake.log.map((l) => l.ok)]);
    const want = json([false, usable && fake.fails !== "create" ? ["boot", "stop"] : [], passes ? 0 : 1, [passes]]);
    if (got !== want) broken.push({ key, fails: fake.fails, stdout: fake.stdout, got, want });
  }
  expect(broken).toEqual([]);
});
