import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TSX = join(ROOT, "node_modules/tsx/dist/cli.mjs");
const SERVER = join(ROOT, "src/mcp/server.ts");

describe("skillsmith_test strict", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "skillsmith-strict-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("fails on warnings when strict is the boolean true, as it does for the string", () => {
    writeFileSync(
      join(dir, "SKILL.md"),
      "---\nname: demo\ndescription: Use when testing.\n---\n\n# Demo\n\nDoes one thing.\n\n## When to Use\n\n- When asked.\n\n## Steps\n\n1. Do it.\n",
    );
    const passed = (strict: unknown): boolean => {
      const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "skillsmith_test", arguments: { path: dir, strict } } };
      const run = spawnSync(process.execPath, [TSX, SERVER], { input: JSON.stringify(call) + "\n", encoding: "utf8" });
      return JSON.parse(JSON.parse(run.stdout).result.content[0].text).passed;
    };
    expect(passed("true")).toBe(false);
    expect(passed(true)).toBe(false);
    expect(passed("false")).toBe(true);
  }, 60000);
});
