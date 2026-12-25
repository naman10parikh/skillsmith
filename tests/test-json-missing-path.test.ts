import { afterEach, describe, it, expect, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testCommand } from "../src/commands/test.js";

describe("test --json on a missing path", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  it("prints a failed JSON result and exits 1", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const missing = join(mkdtempSync(join(tmpdir(), "skillsmith-missing-")), "no-such-skill");
    await testCommand(missing, { strict: false, json: true });
    expect(log).toHaveBeenCalledTimes(1);
    const verdict = JSON.parse(String(log.mock.calls[0][0]));
    expect([verdict.passed, verdict.errors, verdict.warnings]).toEqual([false, 1, 0]);
    expect(verdict.results[0].message).toContain("Path not found");
    expect(process.exitCode).toBe(1);
  });
});
