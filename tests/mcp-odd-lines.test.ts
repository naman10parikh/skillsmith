/** One request, one answer under its own id, whatever characters its text holds. */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("answers a request whose text holds a line separator, as it is, and goes on", () => {
  const name = ["one", "two"].join(String.fromCharCode(0x2028, 0x2029));
  const lines = [{ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name } }, { jsonrpc: "2.0", id: 2, method: "tools/list" }];
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/mcp/server.ts"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
    input: ["null", ...lines.map((l) => JSON.stringify(l))].join("\n"),
  });
  expect(r.stdout.trim().split("\n").map((l) => JSON.parse(l).id).sort()).toEqual([1, 2]);
}, 30_000);
