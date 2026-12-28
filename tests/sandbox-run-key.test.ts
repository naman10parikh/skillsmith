/** A key that spans two lines (a key file with a note in it) cannot be sent, and the error that says so quotes the key. */
import { afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sandboxRunCommand } from "../src/commands/sandbox-run.js";

// No sandbox boots: this puts the key in a request header, as the SDK does, and fetch refuses it.
vi.mock("e2b", () => ({
  Sandbox: { create: async (_template: string, options: { apiKey: string }) => new Headers({ "X-API-KEY": options.apiKey }) },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

it("keeps the key out of the output and the run log", async () => {
  const dir = mkdtempSync(join(tmpdir(), "skillsmith-key-"));
  writeFileSync(join(dir, "SKILL.md"), "# Demo\n");
  vi.stubEnv("SKILLSMITH_RUNS_FILE", join(dir, "runs.jsonl"));
  vi.stubEnv("E2B_API_KEY", "e2b_not-a-real-key\nmy laptop");
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  await sandboxRunCommand(dir, { template: "base", json: true });
  const said = error.mock.calls.join("\n") + readFileSync(join(dir, "runs.jsonl"), "utf8");
  expect(said).toContain("[E2B_API_KEY]");
  expect(said).not.toContain("e2b_not-a-real-key");
  expect(process.exitCode).toBe(1);
});
