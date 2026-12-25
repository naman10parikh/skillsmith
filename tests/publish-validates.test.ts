import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishCommand } from "../src/commands/publish.js";

describe("publish", () => {
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "skillsmith-publish-"));
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it("exits 1 on a skill that fails the checks", async () => {
    writeFileSync(join(dir, "SKILL.md"), "# Demo\n\nNo frontmatter, no trigger, no steps.\n");
    await expect(publishCommand(dir, { dryRun: true, tag: "latest" })).rejects.toThrow("exit 1");
  });
});
