import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TSX = join(ROOT, "node_modules/tsx/dist/cli.mjs");
const SERVER = join(ROOT, "src/mcp/server.ts");

describe("skillsmith_init with an empty dir", () => {
  let cwd: string;

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "skillsmith-init-"));
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it("writes to <cwd>/<name> and leaves a SKILL.md in the working folder alone", () => {
    writeFileSync(join(cwd, "SKILL.md"), "keep me");
    const call = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "skillsmith_init", arguments: { name: "my-skill", dir: "" } },
    };
    const run = spawnSync(process.execPath, [TSX, SERVER], { cwd, input: JSON.stringify(call) + "\n", encoding: "utf8" });
    expect(JSON.parse(run.stdout).error).toBeUndefined();
    expect(readFileSync(join(cwd, "SKILL.md"), "utf8")).toBe("keep me");
    expect(existsSync(join(cwd, "my-skill", "SKILL.md"))).toBe(true);
  }, 30000);
});
