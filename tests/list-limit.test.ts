import { afterEach, describe, it, expect, vi } from "vitest";
import { listCommand } from "../src/commands/list.js";

describe("list --limit", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  it.each(["abc", "-1"])("rejects %s with exit 1 and prints no list", async (limit) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await listCommand({ json: true, limit });
    expect(process.exitCode).toBe(1);
    expect(log).not.toHaveBeenCalled();
    expect(String(error.mock.calls[0]?.[0])).toContain(`Invalid --limit "${limit}"`);
  });

  it("still returns the asked number of skills", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await listCommand({ json: true, limit: "2" });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toHaveLength(2);
  });
});
