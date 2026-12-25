import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getBasicTemplate } from "../src/templates/index.js";
import { sandboxRunCommand } from "../src/commands/sandbox-run.js";

const state = vi.hoisted(() => ({ file: "" }));

// No sandbox boots: the uploaded text goes to a scratch file and the check script runs on it locally.
vi.mock("e2b", () => ({
  Sandbox: {
    create: async () => ({
      sandboxId: "local",
      files: { write: async (_path: string, content: string) => writeFileSync(state.file, content) },
      commands: {
        run: async (script: string) =>
          spawnSync("sh", ["-c", script.replace("/home/user/skill/SKILL.md", `'${state.file}'`)], { encoding: "utf8" }),
      },
      kill: async () => undefined,
    }),
  },
}));

describe("sandbox-run", () => {
  let dir = "";
  let before: typeof process.exitCode;

  beforeEach(() => {
    before = process.exitCode;
    dir = mkdtempSync(join(tmpdir(), "skillsmith-sandbox-"));
    state.file = join(dir, "uploaded.md");
    vi.stubEnv("E2B_API_KEY", "not-a-key");
    vi.stubEnv("SKILLSMITH_RUNS_FILE", join(dir, "runs.jsonl"));
  });

  afterEach(() => {
    process.exitCode = before;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it("passes a valid skill with Windows line endings", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    writeFileSync(join(dir, "SKILL.md"), getBasicTemplate("demo")["SKILL.md"].replace(/\n/g, "\r\n"));
    await sandboxRunCommand(dir, { template: "base", json: true });
    const verdict = JSON.parse(String(log.mock.calls[0][0])) as {
      passed: boolean;
      checks: { name: string; passed: boolean }[];
    };
    expect(verdict.checks).toHaveLength(6);
    expect(verdict.checks.filter((c) => !c.passed)).toEqual([]);
    expect(verdict.passed).toBe(true);
  });
});
