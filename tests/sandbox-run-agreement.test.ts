/** The sandbox check script gives the verdict `skillsmith test` gives. The sandbox is a stand-in that runs the script with the local sh. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sandboxRunCommand } from "../src/commands/sandbox-run.js";

const dir = mkdtempSync(join(tmpdir(), "skillsmith-sandbox-"));
const uploaded = join(dir, "uploaded.md");

vi.mock("e2b", () => ({
  Sandbox: {
    create: async () => ({
      sandboxId: "local",
      files: { write: async (_path: string, content: string) => writeFileSync(uploaded, content) },
      commands: {
        run: async (script: string) => ({
          stdout: execFileSync("sh", ["-c", script.replace("/home/user/skill/SKILL.md", uploaded)], { encoding: "utf8" }),
        }),
      },
      kill: async () => undefined,
    }),
  },
}));

async function failedChecks(content: string): Promise<string[]> {
  writeFileSync(join(dir, "SKILL.md"), content);
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  await sandboxRunCommand(dir, { template: "base", json: true });
  const out = JSON.parse(String(log.mock.calls[0]?.[0])) as { checks: { name: string; passed: boolean }[] };
  log.mockRestore();
  expect(out.checks).toHaveLength(6);
  return out.checks.filter((c) => !c.passed).map((c) => c.name);
}

describe("sandbox-run check script", () => {
  beforeEach(() => {
    vi.stubEnv("E2B_API_KEY", "not-a-real-key");
    vi.stubEnv("SKILLSMITH_RUNS_FILE", join(dir, "runs.jsonl"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    process.exitCode = undefined;
  });

  it("accepts a description on the next line", async () => {
    const skill = "---\nname: demo\ndescription:\n  Demo skill. Use when testing.\n---\n\n# Demo\n\n## When to Use\n\nNow.\n\n## Steps\n\n1. Go.\n";
    expect(await failedChecks(skill)).toEqual([]);
  });

  it("accepts level 3 trigger and steps headings", async () => {
    const skill = "---\nname: demo\ndescription: Demo skill.\n---\n\n# Demo\n\n### When to Use\n\nNow.\n\n### Steps\n\n1. Go.\n";
    expect(await failedChecks(skill)).toEqual([]);
  });

  it("fails the frontmatter of the odd files that skillsmith test fails: a byte order mark, old Mac line ends, no closing line", async () => {
    const skill = "---\nname: demo\ndescription: Demo skill.\n---\n\n# Demo\n\n## When to Use\n\nNow.\n\n## Steps\n\n1. Go.\n";
    const odd = { mark: String.fromCharCode(0xfeff) + skill, mac: skill.replaceAll("\n", "\r"), open: skill.replace(".\n---\n", ".\n") };
    for (const [name, text] of Object.entries(odd)) expect(await failedChecks(text), name).toContain("frontmatter");
  });

  it("still fails an empty name and an empty description", async () => {
    const body = "\n# Demo\n\n## When to Use\n\nNow.\n\n## Steps\n\n1. Go.\n";
    expect(await failedChecks(`---\nname:\ndescription: Demo skill.\n---\n${body}`)).toEqual(["frontmatter"]);
    expect(await failedChecks(`---\nname: demo\ndescription:\n---\n${body}`)).toEqual(["frontmatter"]);
  });
});
