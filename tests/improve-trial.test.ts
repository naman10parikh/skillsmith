/** The improvement loop tries the in-range updates on a CI runner. pnpm and npx are stand-ins, so nothing is installed. */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/improve.mjs", import.meta.url));

const NPX = `#!/usr/bin/env node
const out = process.argv.find((a) => a.startsWith("--outputFile=")).slice("--outputFile=".length);
require("fs").writeFileSync(out, JSON.stringify({ numPassedTests: 1, numFailedTests: 0, testResults: [] }));
`;

// As pnpm does after a frozen install: wanted is the lockfile's version, so it equals current.
const PNPM = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "outdated") {
  const latest = args.includes("--compatible") ? "4.23.15" : "5.0.0";
  console.log(JSON.stringify({ tsx: { current: "4.22.3", wanted: "4.22.3", latest, isDeprecated: false } }));
  process.exit(1);
}
`;

describe("improve.mjs trial", () => {
  it("tries an in-range update on CI and names the real command", () => {
    const root = mkdtempSync(join(tmpdir(), "skillsmith-improve-"));
    for (const d of ["scripts", "eval", "bin"]) mkdirSync(join(root, d));
    copyFileSync(SCRIPT, join(root, "scripts", "improve.mjs"));
    writeFileSync(join(root, "eval", "baseline.json"), JSON.stringify({ evals_passed: 1 }));
    writeFileSync(join(root, "bin", "npx"), NPX, { mode: 0o755 });
    writeFileSync(join(root, "bin", "pnpm"), PNPM, { mode: 0o755 });

    const res = spawnSync(process.execPath, [join(root, "scripts", "improve.mjs")], {
      encoding: "utf8",
      env: { ...process.env, CI: "true", PATH: `${join(root, "bin")}:${process.env.PATH}` },
    });

    expect(res.status).toBe(0);
    const report = JSON.parse(readFileSync(join(root, "logs", "improve", "latest.json"), "utf8"));
    expect(report.trial).toEqual({ tried: ["tsx@4.23.15"], ok: true });
    expect(res.stdout).toContain("run `pnpm update` in a pull request");
  });
});
