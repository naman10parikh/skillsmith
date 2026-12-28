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
  expect(r.stdout.trim().split("\n").map((l) => JSON.parse(l).id).sort()).toEqual([1, 2, null]); // null: the first line is no request
}, 30_000);

it("answers what is no request with one error, refuses what does not exist, stays silent on a notification, and goes on", () => {
  const call = (id: number, params?: object) => ({ jsonrpc: "2.0", id, method: "tools/call", params });
  const init = (id: number, args: object) => call(id, { name: "skillsmith_init", arguments: { dir: "/no-such-folder/x", ...args } });
  const lines = [
    null, 12, [], call(1), call(2, { name: "toString" }), { jsonrpc: "2.0", id: 3, method: "toString" },
    { jsonrpc: "2.0", method: "notifications/cancelled" }, { jsonrpc: "2.0", id: 4, method: "notifications/cancelled" },
    init(5, {}), init(6, { name: "my-skill", template: "Advanced" }), { jsonrpc: "2.0", id: 7, method: "ping" }, { jsonrpc: "2.0", id: 8, method: "tools/list" },
  ].map((l) => JSON.stringify(l));
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/mcp/server.ts"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
    input: ['{"jsonrpc":"2.0","id":9,"method":"tools/li', ...lines].join("\n"),
  });
  const answers = r.stdout.trim().split("\n").map((l) => JSON.parse(l) as { id: number | null; error?: { code: number; message: string } });
  expect(answers.filter((a) => a.id === null).map((a) => a.error?.code)).toEqual([-32700, -32600, -32600, -32600]);
  const named = answers.filter((a) => a.id !== null).sort((a, b) => Number(a.id) - Number(b.id));
  expect(named.map((a) => [a.id, a.error ? "error" : "result"])).toEqual([...[1, 2, 3, 4, 5, 6].map((id) => [id, "error"]), [7, "result"], [8, "result"]]);
  expect(named[0].error).toEqual({ code: -32602, message: 'tools/call needs params with the "name" of a tool, and "arguments" as an object.' });
  expect(named[4].error?.message).toContain("name must be kebab-case");
  expect(named[5].error?.message).toContain("basic, advanced, mcp");
}, 30_000);

it("sends a long answer whole when the input closes right after the request", () => {
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/mcp/server.ts"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
    input: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "y".repeat(200_000) }),
  });
  expect(JSON.parse(r.stdout).id).toBe(1);
}, 30_000);

it("never answers under another id: a number too large to repeat exactly is refused", () => {
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/mcp/server.ts"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
    input: ["9007199254740993", "9007199254740991", '"9007199254740993"'].map((id) => `{"jsonrpc":"2.0","id":${id},"method":"ping"}`).join("\n"),
  });
  const answers = r.stdout.trim().split("\n").map((l) => JSON.parse(l) as { id: unknown; error?: { code: number } });
  expect(answers.map((a) => [a.id, a.error?.code])).toEqual([[null, -32600], [9007199254740991, undefined], ["9007199254740993", undefined]]);
}, 30_000);
