import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("@inquirer/prompts", () => ({
  input: async () => "typed-skill",
  select: async () => "basic",
}));

interface Run {
  args: { positional: string[]; options?: Record<string, unknown> };
  detail?: string;
}

describe("the audit record", () => {
  const argv = process.argv;
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "skillsmith-audit-"));
    vi.stubEnv("SKILLSMITH_RUNS_FILE", join(dir, "runs.jsonl"));
    vi.resetModules();
  });

  afterEach(() => {
    process.argv = argv;
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Run the CLI in this process until it prints `done`, then fire its exit hook and read the record. */
  async function run(args: string[], done: string): Promise<Run> {
    let onExit: ((code: number) => void) | undefined;
    const once = process.once.bind(process) as (event: string, fn: () => void) => NodeJS.Process;
    vi.spyOn(process, "once").mockImplementation(((event: string, fn: () => void) => {
      if (event !== "exit") return once(event, fn);
      onExit = fn;
      return process;
    }) as never);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    process.argv = ["node", "skillsmith", ...args];
    await import("../src/index.js");
    await vi.waitFor(() => expect(log.mock.calls.flat().join("\n")).toContain(done), 10_000);
    await new Promise((resolve) => setTimeout(resolve, 10));
    onExit?.(0);
    return JSON.parse(readFileSync(join(dir, "runs.jsonl"), "utf8")) as Run;
  }

  it("tells a dry run from a full publish", async () => {
    const record = await run(["publish", "skills/write-a-skill", "--dry-run"], "Ready to publish");
    expect(record.args.positional).toEqual(["skills/write-a-skill"]);
    expect(record.args.options).toEqual({ dryRun: true, tag: "latest" });
  }, 30_000);

  it("names the skill when its name was typed at the prompt", async () => {
    const record = await run(["init", "--dir", dir], "skillsmith publish");
    expect(record.detail).toBe(`created ${join(dir, "typed-skill")}`);
  }, 30_000);
});
