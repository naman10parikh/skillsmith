import { it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const node = (args: string[], input = "") =>
  spawnSync(process.execPath, args, { cwd: ROOT, input, encoding: "utf8" }).stdout;

// The warning counts of the real CLI and MCP server on a skill with these steps
function warnings(steps: string[]): number[] {
  const content = [
    "---", "name: demo", "description: Demo. Use when testing.", "---", "",
    "# Demo", "", "Does one thing.", "", "## When to Use", "", "When asked.", "", "## Steps", "", ...steps, "",
    "## Example", "", "One.", "", "## Output", "", "A report.", "",
  ].join("\n");
  const file = join(mkdtempSync(join(tmpdir(), "skillsmith-")), "SKILL.md");
  writeFileSync(file, content);
  const cli = JSON.parse(node(["--import", "tsx", "src/index.ts", "test", file, "--json"]));
  const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "skillsmith_validate_spec", arguments: { content } } };
  const reply = JSON.parse(node(["--import", "tsx", "src/mcp/server.ts"], JSON.stringify(call) + "\n"));
  return [cli.warnings, JSON.parse(reply.result.content[0].text).warnings];
}

it("does not call a section empty when it holds sub-headings", () => {
  expect(warnings(["### 1. Build", "", "Build it.", "", "### 2. Ship", "", "Ship it."])).toEqual([0, 0]);
  // a sub-heading with nothing under it is still empty
  expect(warnings(["### 1. Build", "", "### 2. Ship", "", "Ship it."])).toEqual([1, 1]);
}, 30000);
