import { it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const node = (args: string[], input = "") =>
  spawnSync(process.execPath, args, { cwd: ROOT, input, encoding: "utf8" }).stdout;

// The verdicts of the real CLI, MCP server and hook on a skill with this frontmatter
function verdicts(name: string, description: string): boolean[] {
  const content = [
    "---", `name: ${name}`, `description: ${description}`, "---", "",
    "# Demo", "", "Does one thing.", "", "## When to Use", "", "When asked.", "", "## Steps", "", "1. Do it.", "",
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

it("treats empty quotes in the frontmatter as a missing value", () => {
  expect(verdicts("demo", '""')).toEqual([false, false, false]);
  expect(verdicts("''", "Demo. Use when testing.")).toEqual([false, false, false]);
  expect(verdicts('"demo"', '"Demo. Use when testing."')).toEqual([true, true, true]);
}, 30000);
