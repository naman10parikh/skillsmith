import { afterEach, describe, it, expect, vi } from "vitest";
import { homedir } from "node:os";
import { join } from "node:path";
import { runsFilePath } from "../src/observability/runs.js";

describe("runsFilePath", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses the default run log when SKILLSMITH_RUNS_FILE is empty", () => {
    vi.stubEnv("SKILLSMITH_RUNS_FILE", "");
    expect(runsFilePath()).toBe(join(homedir(), ".skillsmith", "runs.jsonl"));
  });
});
