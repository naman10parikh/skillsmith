import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initCommand } from "../src/commands/init.js";

describe("init with a name on the command line", () => {
  let dir = "";
  let before: typeof process.exitCode;

  beforeEach(() => {
    before = process.exitCode;
    dir = mkdtempSync(join(tmpdir(), "skillsmith-init-"));
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.exitCode = before;
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses a name that is not kebab-case and writes nothing", async () => {
    await initCommand("My Skill", { template: "basic", dir });
    expect(readdirSync(dir)).toEqual([]);
    expect(process.exitCode).toBe(1);
  });
});
