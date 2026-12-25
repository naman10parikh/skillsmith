import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { select } from "@inquirer/prompts";
import { initCommand } from "../src/commands/init.js";

vi.mock("@inquirer/prompts", () => ({
  input: vi.fn(async () => "menu-skill"),
  select: vi.fn(async () => "advanced"),
}));
// no line in the real run log, and no E2B SDK to load
vi.mock("../src/observability/runs.js", () => ({ logRun: vi.fn() }));
vi.mock("../src/commands/sandbox-run.js", () => ({ sandboxRunCommand: vi.fn() }));

describe("init template menu", () => {
  const argv = process.argv;
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "skillsmith-init-"));
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    process.argv = argv;
  });

  it("shows the menu when the CLI gets no name and no --template", async () => {
    process.argv = ["node", "skillsmith", "init", "--dir", dir];
    await import("../src/index.js");
    await vi.waitFor(
      () => expect(existsSync(join(dir, "menu-skill", "examples", "basic.md"))).toBe(true),
      { timeout: 5000 },
    );
    expect(select).toHaveBeenCalledTimes(1);
  }, 20000);

  it("uses basic without a prompt when a name is given", async () => {
    await initCommand("named-skill", { dir });
    expect(select).not.toHaveBeenCalled();
    expect(existsSync(join(dir, "named-skill", "SKILL.md"))).toBe(true);
    expect(existsSync(join(dir, "named-skill", "examples"))).toBe(false);
  });
});
