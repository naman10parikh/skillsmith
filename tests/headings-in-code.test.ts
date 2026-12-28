import { afterEach, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxRunCommand } from "../src/commands/sandbox-run.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "skillsmith-"));
const file = join(dir, "SKILL.md");
const uploaded = join(dir, "uploaded.md");
const node = (args: string[], input = "") =>
  spawnSync(process.execPath, args, { cwd: ROOT, input, encoding: "utf8" }).stdout;

// No sandbox boots: the check script runs with the local sh on the uploaded text.
vi.mock("e2b", () => ({
  Sandbox: {
    create: async () => ({
      sandboxId: "local",
      files: { write: async (_path: string, content: string) => writeFileSync(uploaded, content) },
      commands: {
        run: async (script: string) =>
          spawnSync("sh", ["-c", script.replace("/home/user/skill/SKILL.md", `'${uploaded}'`)], { encoding: "utf8" }),
      },
      kill: async () => undefined,
    }),
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  process.exitCode = undefined; // sandbox-run sets it for a failing skill
});

// The real CLI, MCP server and hook on one SKILL.md
function check(lines: string[]) {
  const content = lines.join("\n");
  writeFileSync(file, content);
  const cli = JSON.parse(node(["--import", "tsx", "src/index.ts", "test", file, "--json"]));
  const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "skillsmith_validate_spec", arguments: { content } } };
  const reply = JSON.parse(node(["--import", "tsx", "src/mcp/server.ts"], JSON.stringify(call) + "\n"));
  const mcp = JSON.parse(reply.result.content[0].text);
  const hook = node(["hooks/check-skill.cjs"], JSON.stringify({ tool_input: { file_path: file } })).trim();
  return { passed: [cli.passed, mcp.passed, hook === "{}"], warnings: [cli.warnings, mcp.warnings] };
}

// The checks that fail in the sandbox script
async function sandboxFailures(lines: string[]): Promise<string[]> {
  vi.stubEnv("E2B_API_KEY", "not-a-real-key");
  vi.stubEnv("SKILLSMITH_RUNS_FILE", join(dir, "runs.jsonl"));
  writeFileSync(file, lines.join("\n"));
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  await sandboxRunCommand(file, { template: "base", json: true });
  const out = JSON.parse(String(log.mock.calls.at(-1)?.[0])) as { checks: { name: string; passed: boolean }[] };
  expect(out.checks).toHaveLength(6);
  return out.checks.filter((c) => !c.passed).map((c) => c.name);
}

const FRONTMATTER = ["---", "name: demo", "description: Demo. Use when testing.", "---", ""];
// a complete skill; the steps come first, so a block that hides too much hides the other sections
const complete = (steps: string[]) => [
  ...FRONTMATTER, "# Demo", "", "Does one thing.", "", "## Steps", "", ...steps, "", "## When to Use", "", "When asked.", "",
  "## Example", "", "One.", "", "## Output", "", "A report.", "",
];
const LIST_BLOCK = ["1. ```bash", "   # install", "   ```", "2. Report."];
const GOOD = { passed: [true, true, true], warnings: [0, 0] };

it("does not count a heading in a code block or a sentence as a section", () => {
  const onlyInSample = [...FRONTMATTER, "# Demo", "", "Write a `## Steps` list.", "", "```md", "## When to Use", "", "When asked.", "```", ""];
  expect(check(onlyInSample).passed).toEqual([false, false, false]);
}, 60000);

it("does not read shell comments as empty sections", () => {
  expect(check(complete(["```bash", "# install", "# run", "```"]))).toEqual(GOOD);
}, 60000);

it("still sees the sections after a code block that opens on a list line", () => {
  expect(check(complete(LIST_BLOCK))).toEqual(GOOD);
}, 60000);

it("does not let an empty heading borrow the next line, or a frontmatter comment pass for a title", async () => {
  const empty = [...FRONTMATTER, "#", "Demo", "", "##", "When asked.", "", "##", "", "Steps follow.", ""];
  expect(check(empty).passed).toEqual([false, false, false]);
  expect(await sandboxFailures(empty)).toEqual(["title", "trigger", "steps"]);
  const comment = ["---", "# about this skill", ...FRONTMATTER.slice(1), "## When to Use", "", "Now.", "", "## Steps", "", "1. Go.", ""];
  expect(check(comment).passed).toEqual([false, false, false]);
  expect(await sandboxFailures(comment)).toEqual(["title"]);
}, 60000);

it("sees a heading behind one to three spaces or before a tab", async () => {
  const indented = complete(["1. Go."]).map((l) => l.replace(/^#/, "   #").replace("# Demo", "#\tDemo"));
  expect(check(indented).passed).toEqual([true, true, true]);
  expect(await sandboxFailures(indented)).toEqual([]);
}, 60000);

it("sandbox-run's script leaves code blocks out too", async () => {
  const onlyInSample = [...FRONTMATTER, "```md", "# Demo", "", "## When to Use", "", "## Steps", "```", ""];
  expect(await sandboxFailures(onlyInSample)).toEqual(["title", "trigger", "steps"]);
  expect(await sandboxFailures(complete(LIST_BLOCK))).toEqual([]);
}, 60000);
