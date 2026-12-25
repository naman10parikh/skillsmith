import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ARGS = ["--import", "tsx", "src/index.ts", "mcp"];

// The real CLI runs from a scratch copy of src/, where a stand-in replaces the server it starts.
describe("skillsmith mcp", () => {
  let dir = "";
  const server = (code: string) => writeFileSync(join(dir, "src/mcp/server.js"), code);

  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "skillsmith-mcp-")));
    cpSync(join(ROOT, "src"), join(dir, "src"), { recursive: true });
    symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
    writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("exits with a failure when its server is killed by a signal", () => {
    server('process.kill(process.pid, "SIGKILL");\n');
    expect(spawnSync(process.execPath, ARGS, { cwd: dir }).status).toBe(137);
  }, 30_000);

  it("stops its server on SIGTERM while stdin stays open", async () => {
    server("console.log(process.pid);\nsetInterval(() => {}, 1000);\n");
    const cli = spawn(process.execPath, ARGS, { cwd: dir, stdio: ["pipe", "pipe", "inherit"] });
    const [data] = (await once(cli.stdout, "data")) as [Buffer];
    const pid = Number(data.toString().trim());
    expect(pid).toBeGreaterThan(0);

    const exited = once(cli, "exit");
    cli.kill("SIGTERM");
    await exited;

    let alive = true;
    try {
      process.kill(pid, 0);
      process.kill(pid, "SIGKILL"); // do not leave it behind when this test fails
    } catch {
      alive = false;
    }
    expect(alive).toBe(false);
  }, 30_000);
});
