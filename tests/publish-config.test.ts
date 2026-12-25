/** publish shows the version and category the author set in skillsmith.json. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishCommand } from "../src/commands/publish.js";
import { getMcpTemplate } from "../src/templates/index.js";

describe("publish metadata", () => {
  afterEach(() => vi.restoreAllMocks());

  it("reads version and category from skillsmith.json", async () => {
    const dir = mkdtempSync(join(tmpdir(), "skillsmith-publish-"));
    const files = getMcpTemplate("my-server");
    writeFileSync(join(dir, "SKILL.md"), files["SKILL.md"]);
    writeFileSync(join(dir, "skillsmith.json"), JSON.stringify({ ...JSON.parse(files["skillsmith.json"]), version: "2.1.0" }));
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    await publishCommand(dir, { dryRun: true, tag: "latest" });

    const out = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(out).toMatch(/Version:\s+2\.1\.0/);
    expect(out).toMatch(/Category:\s+mcp/);
  });
});
