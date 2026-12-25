import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initCommand } from "../src/commands/init.js";

describe("init --template", () => {
  let dir = "";
  const exitCode = process.exitCode;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "skillsmith-init-"));
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses an unknown template, names the valid ones and makes no folder", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await initCommand("my-skill", { template: "bogus" as never, dir });

    expect(process.exitCode).toBe(1);
    expect(String(error.mock.calls[0]?.[0])).toContain("basic, advanced, mcp");
    expect(existsSync(join(dir, "my-skill"))).toBe(false);
  });
});
