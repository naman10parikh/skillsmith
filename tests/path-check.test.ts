import { it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const node = (args: string[], input = "") =>
  spawnSync(process.execPath, args, { cwd: ROOT, input, encoding: "utf8" }).stdout;

// The verdicts of the real CLI, MCP server and hook on a skill with this one step
function verdicts(step: string): boolean[] {
  const content = [
    "---", "name: demo", "description: Demo. Use when testing.", "---", "",
    "# Demo", "", "Does one thing.", "", "## When to Use", "", "When asked.", "", "## Steps", "", step, "",
  ].join("\n");
  const file = join(mkdtempSync(join(tmpdir(), "skillsmith-")), "SKILL.md");
  writeFileSync(file, content);
  const cli = JSON.parse(node(["--import", "tsx", "src/index.ts", "test", file, "--json"]));
  const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "skillsmith_validate_spec", arguments: { content } } };
  const reply = JSON.parse(node(["--import", "tsx", "src/mcp/server.ts"], JSON.stringify(call) + "\n"));
  const mcp = JSON.parse(reply.result.content[0].text);
  const hook = node(["hooks/check-skill.cjs"], JSON.stringify({ tool_input: { file_path: file } })).trim();
  return [cli.passed, mcp.passed, hook === "{}"];
}

it.each([
  "See https://docs.example.com/home/intro and write ./tmp/report.md.",
  "Edit src/app/home/page.tsx and ../../var/log.txt.",
  "Edit app/[locale]/(shop)/home/page.tsx and read runs/<name>/tmp/out.log.",
])("accepts a web address or a relative path: %s", (step) => {
  expect(verdicts(step)).toEqual([true, true, true]);
}, 60000);

it.each([
  "Open /Users/alex/project.",
  "Open file:///home/alex/notes.",
  "Read /private/tmp/scratch.",
  "Run cc -I/home/alex/include main.c.",
  "See [docs/guide](/Users/alex/guide.md).",
])("flags a path from one machine: %s", (step) => {
  expect(verdicts(step)).toEqual([false, false, false]);
}, 60000);
