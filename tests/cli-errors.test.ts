import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

describe("a command that throws", () => {
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "skillsmith-errors-"));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("prints a short error, exits 1 and is logged as a failure", () => {
    const file = join(dir, "a-file");
    const runs = join(dir, "runs.jsonl");
    writeFileSync(file, "");

    const r = spawnSync(
      process.execPath,
      ["--import", "tsx", "src/index.ts", "init", "my-skill", "--dir", file],
      { cwd: ROOT, encoding: "utf8", env: { ...process.env, SKILLSMITH_RUNS_FILE: runs } },
    );

    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^error: \w+: /m);
    expect(r.stderr).not.toMatch(/^\s+at /m);
    expect((JSON.parse(readFileSync(runs, "utf8")) as { ok: boolean }).ok).toBe(false);
  }, 30_000);
});
