import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { testCommand } from "../src/commands/test.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BODY =
  "# Demo\n\nDoes one thing.\n\n## When to Use\n\n- When asked.\n\n## Steps\n\n1. Do it.\n\n## Example\n\nUser asks; agent does it.\n\n## Output\n\nA short report.\n";

// what the frontmatter holds -> [its lines, whether the skill passes]
const CASES: Record<string, [string, boolean]> = {
  "an empty name": ["name:\ndescription: Demo skill. Use when testing.", false],
  "an empty description": ["description:\nname: demo", false],
  "a description that is only a comment": ["name: demo\ndescription: # todo", false],
  "a null description": ["name: demo\ndescription: null", false],
  "a description with no space after the colon": ["name: demo\ndescription:Demo skill.", false],
  "a comment before a description on the next line": ["name: demo\ndescription: # what agents read\n  Demo skill.", true],
  "both values": ["name: demo\ndescription: Demo skill. Use when testing.", true],
  "a description indented on the next line": ["name: demo\ndescription:\n  Demo skill. Use when testing.", true],
};

describe("the frontmatter check in the CLI, the MCP server and the hook", () => {
  let dir = "";
  let before: typeof process.exitCode;

  beforeEach(() => {
    before = process.exitCode;
    dir = mkdtempSync(join(tmpdir(), "skillsmith-frontmatter-"));
  });

  afterEach(() => {
    process.exitCode = before;
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  async function cliPasses(): Promise<boolean> {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await testCommand(dir, { strict: true, json: true });
    return (JSON.parse(String(log.mock.calls[0][0])) as { passed: boolean }).passed;
  }

  function mcpPasses(content: string): boolean {
    const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "skillsmith_validate_spec", arguments: { content } } };
    const out = spawnSync(process.execPath, ["--import", "tsx", "src/mcp/server.ts"], {
      cwd: ROOT,
      input: JSON.stringify(call) + "\n",
      encoding: "utf8",
    });
    const reply = JSON.parse(out.stdout) as { result: { content: { text: string }[] } };
    return (JSON.parse(reply.result.content[0].text) as { passed: boolean }).passed;
  }

  function hookPasses(file: string): boolean {
    const input = JSON.stringify({ tool_name: "Write", tool_input: { file_path: file } });
    const out = spawnSync(process.execPath, [join(ROOT, "hooks/check-skill.cjs")], { input, encoding: "utf8" });
    return out.stdout.trim() === "{}";
  }

  for (const [name, [frontmatter, passes]] of Object.entries(CASES)) {
    it(`${passes ? "accepts" : "rejects"} ${name}`, async () => {
      const content = `---\n${frontmatter}\n---\n\n${BODY}`;
      const file = join(dir, "SKILL.md");
      writeFileSync(file, content);
      expect({ cli: await cliPasses(), mcp: mcpPasses(content), hook: hookPasses(file) }).toEqual({
        cli: passes,
        mcp: passes,
        hook: passes,
      });
    }, 30000);
  }
});
