#!/usr/bin/env node
/**
 * skillsmith MCP server
 *
 * Exposes the skillsmith CLI as MCP tools so Claude Code and other MCP
 * clients can scaffold, validate, list, and install skills without leaving
 * the chat interface.
 *
 * Run:
 *   npx -y -p github:naman10parikh/skillsmith skillsmith-mcp   (straight from GitHub)
 *   node dist/mcp/server.js     (from repo root after `pnpm build`)
 *   pnpm mcp:dev                (dev mode via tsx)
 *
 * Add to .mcp.json:
 *   {
 *     "mcpServers": {
 *       "skillsmith": {
 *         "command": "npx",
 *         "args": ["-y", "-p", "github:naman10parikh/skillsmith", "skillsmith-mcp"]
 *       }
 *     }
 *   }
 */

import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { getBasicTemplate, getAdvancedTemplate, getMcpTemplate } from "../templates/index.js";
import { CATALOG } from "../catalog.js";
import { writeNewFiles } from "../new-files.js";

// ---------------------------------------------------------------------------
// Minimal MCP SDK types (JSON-RPC 2.0 over stdio)
// We inline the protocol shapes so there's no extra dependency.
// ---------------------------------------------------------------------------

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: unknown;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

interface McpTool {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required?: string[];
  };
}

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------

const TOOLS: McpTool[] = [
  {
    name: "skillsmith_init",
    description:
      "Scaffold a new Claude Code skill in the given directory. Never replaces a file that is already there. Returns the generated file names.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Skill name in kebab-case (e.g. my-skill)" },
        template: {
          type: "string",
          description: "Template: basic | advanced | mcp",
          enum: ["basic", "advanced", "mcp"],
        },
        dir: {
          type: "string",
          description: "Output directory (absolute or relative to cwd). Defaults to <cwd>/<name>.",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "skillsmith_test",
    description:
      "Validate a skill directory against the Claude Code skill spec. Returns a list of checks.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Absolute path to the skill directory or SKILL.md" },
        strict: {
          type: "string",
          description: "Set to 'true' to fail on warnings too",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "skillsmith_list",
    description: "List available skills in the built-in catalog.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "Filter by category (optional)" },
      },
    },
  },
  {
    name: "skillsmith_validate_spec",
    description:
      "Check a raw SKILL.md string for spec compliance without writing to disk. Useful for previewing before saving.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "Raw SKILL.md content as a string" },
      },
      required: ["content"],
    },
  },
];

// ---------------------------------------------------------------------------
// Tool implementations
// ---------------------------------------------------------------------------

async function toolInit(params: {
  name: string;
  template?: string;
  dir?: string;
}): Promise<{ files: string[]; outputDir: string }> {
  const { name, dir } = params;
  const template = params.template || "basic";

  // The type first: test() reads a missing name as the word "undefined", which is kebab-case.
  if (typeof name !== "string" || !/^[a-z][a-z0-9-]*$/.test(name)) {
    throw new Error("name must be kebab-case (e.g. my-skill)");
  }
  if (!["basic", "advanced", "mcp"].includes(template)) {
    throw new Error(`Unknown template "${template}". Use one of: basic, advanced, mcp.`);
  }

  // An empty dir means "not given": it must never scaffold over the working folder itself.
  const outputDir = resolve(dir || join(process.cwd(), name));
  const files =
    template === "advanced"
      ? getAdvancedTemplate(name)
      : template === "mcp"
        ? getMcpTemplate(name)
        : getBasicTemplate(name);

  await writeNewFiles(outputDir, files);
  return { files: Object.keys(files), outputDir };
}

interface CheckResult {
  name: string;
  passed: boolean;
  severity: "error" | "warning" | "info";
  message: string;
}

// A fenced code block (it may open on a list line), up to its closing fence or the end of the file: a "#" line in it is not a heading.
const CODE_BLOCK =
  /^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(`{3,}|~{3,})[^`\n]*\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*\r?$|(?![\s\S]))/gm;

function validateContent(content: string): CheckResult[] {
  const results: CheckResult[] = [];
  const frontmatter = /^---\r?\n([\s\S]*?)^---/my.exec(content); // y: only at the very start
  // the frontmatter is left out: "#" starts a comment there. The marker keeps a section that holds only code from looking empty
  const prose = content.slice(frontmatter?.[0].length ?? 0).replace(CODE_BLOCK, "(code block)");
  const lines = prose.split("\n");
  const wordCount = content.match(/\S+/g)?.length ?? 0;

  results.push({
    name: "Token efficiency",
    passed: wordCount <= 2000,
    severity: wordCount > 3000 ? "error" : "warning",
    message: wordCount <= 2000 ? `${wordCount} words` : `${wordCount} words — target <2,000`,
  });

  // Agent Skills readers (Claude Code, Gemini CLI, Codex) find a skill by its frontmatter name and description.
  const hasFrontmatter =
    !!frontmatter &&
    // as YAML reads it: the value follows a space or is indented below; empty quotes, null, ~ and a comment are no value
    /^name:(?:[ \t]*(?:#.*)?\r?\n)*[ \t]+(?!(?:""|''|~|null)?[ \t]*(?:#.*)?\r?$)\S/m.test(frontmatter[1]) &&
    /^description:(?:[ \t]*(?:#.*)?\r?\n)*[ \t]+(?!(?:""|''|~|null)?[ \t]*(?:#.*)?\r?$)\S/m.test(frontmatter[1]);
  results.push({
    name: "Has frontmatter (name, description)",
    passed: hasFrontmatter,
    severity: "error",
    message: hasFrontmatter
      ? "Found name and description"
      : "Missing YAML frontmatter with name and description: agents use them to find the skill",
  });

  // the words sit on the heading's own line, so an empty heading never borrows the next line
  for (const { pattern, name: sName } of [
    { pattern: /^ {0,3}#[^\S\r\n]+\S/m, name: "Title (H1 heading)" },
    { pattern: /^ {0,3}##+[^\S\r\n]*(When|Trigger)/im, name: "Trigger section" },
    { pattern: /^ {0,3}##+[^\S\r\n]*(Steps|How|Process|Action)/im, name: "Steps/Action section" },
  ]) {
    const found = pattern.test(prose);
    results.push({ name: `Has ${sName}`, passed: found, severity: "error", message: found ? `Found` : `Missing` });
  }

  for (const { pattern, name: sName } of [
    { pattern: /^ {0,3}##+[^\S\r\n]*(Example|Usage)/im, name: "Example/Usage section" },
    { pattern: /^ {0,3}##+[^\S\r\n]*(Output|Result|Format)/im, name: "Output format section" },
  ]) {
    const found = pattern.test(prose);
    results.push({ name: `Has ${sName}`, passed: found, severity: "warning", message: found ? `Found` : `Consider adding` });
  }

  const emptyHeadings = lines.filter((line, i) => {
    if (!/^#{1,3}\s/.test(line)) return false;
    const next = lines.slice(i + 1).find((l) => l.trim())?.trim(); // skip blank lines
    if (!next) return true;
    if (!/^#{1,3}\s/.test(next)) return false;
    // a deeper heading is the section's own content; the title still needs a line of text
    const level = line.search(/[^#]/);
    return level === 1 || next.search(/[^#]/) <= level;
  });
  results.push({
    name: "No empty sections",
    passed: emptyHeadings.length === 0,
    severity: "warning",
    message: emptyHeadings.length === 0 ? "All sections have content" : `${emptyHeadings.length} empty section(s)`,
  });

  // a web address, or a relative path (./tmp/x, app/[id]/home/x, runs/<name>/tmp/x), is not a path from one machine
  const localText = content.replace(/https?:\/\/[^\s)\]"'`<>,|]+|(?<![\w@./~$-])[\w@.][\w@.-]*\/(?:(?:[\w@.$*-]|\[+[^\s[\]/]+\]+|\([^\s()/]+\)|\{[^\s{}/]+\}|<[^\s<>/]+>)+\/)*/g, "");
  const hardcodedPaths = /\/(Users|home|var|tmp)\/[a-zA-Z]/g.test(localText);
  results.push({
    name: "No hardcoded paths",
    passed: !hardcodedPaths,
    severity: "error",
    message: hardcodedPaths ? "Contains hardcoded absolute paths" : "No hardcoded paths",
  });

  return results;
}

async function toolTest(params: { path: string; strict?: string }) {
  const { path: rawPath, strict } = params;
  // An empty path would read the server's own folder, and an unknown strict would drop the warnings without a word.
  if (typeof rawPath !== "string" || rawPath === "") throw new Error("path must be the skill folder or its SKILL.md");
  if (Array.isArray(strict) || !["true", "false", ""].includes(String(strict ?? ""))) throw new Error('strict must be "true" or "false"');
  const resolvedPath = resolve(rawPath);

  const pathStat = await stat(resolvedPath).catch(() => null);
  if (!pathStat) throw new Error(`Path not found: ${resolvedPath}`);

  const skillMdPath = pathStat.isFile() ? resolvedPath : join(resolvedPath, "SKILL.md");
  const skillMdExists = await stat(skillMdPath).then(() => true).catch(() => false);

  if (!skillMdExists) {
    return { passed: false, errors: 1, warnings: 0, results: [{ name: "SKILL.md exists", passed: false, severity: "error", message: "Missing SKILL.md" }] };
  }

  const content = await readFile(skillMdPath, "utf-8");
  const results = validateContent(content);
  const errors = results.filter((r) => !r.passed && r.severity === "error").length;
  const warnings = results.filter((r) => !r.passed && r.severity === "warning").length;
  const isStrict = String(strict) === "true"; // some clients send the boolean: never drop strict silently
  const passed = errors === 0 && (!isStrict || warnings === 0);

  return { passed, errors, warnings, results };
}

// The built-in catalog lives in src/catalog.ts, shared with `list` and `install`.

function toolList(params: { category?: string }) {
  const { category } = params;
  const skills = category
    ? CATALOG.filter((s) => s.category === category)
    : CATALOG;
  return { skills, totalCount: skills.length };
}

function toolValidateSpec(params: { content: string }) {
  const results = validateContent(params.content);
  const errors = results.filter((r) => !r.passed && r.severity === "error").length;
  const warnings = results.filter((r) => !r.passed && r.severity === "warning").length;
  return { passed: errors === 0, errors, warnings, results };
}

// ---------------------------------------------------------------------------
// MCP protocol handler (JSON-RPC 2.0 over stdio)
// ---------------------------------------------------------------------------

async function handleRequest(req: JsonRpcRequest): Promise<JsonRpcResponse> {
  const respond = (result: unknown): JsonRpcResponse => ({
    jsonrpc: "2.0",
    id: req.id,
    result,
  });
  const error = (code: number, message: string, data?: unknown): JsonRpcResponse => ({
    jsonrpc: "2.0",
    id: req.id,
    error: { code, message, data },
  });

  try {
    if (req.method === "initialize") {
      return respond({
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "skillsmith", version: "1.0.0" },
      });
    }

    if (req.method === "tools/list") {
      return respond({ tools: TOOLS });
    }

    if (req.method === "tools/call") {
      const { name, arguments: given } = (req.params ?? {}) as { name?: unknown; arguments?: unknown };
      const args = given ?? {};
      if (typeof name !== "string" || typeof args !== "object" || Array.isArray(args)) {
        return error(-32602, 'tools/call needs params with the "name" of a tool, and "arguments" as an object.');
      }
      let result: unknown;

      switch (name) {
        case "skillsmith_init":
          result = await toolInit(args as Parameters<typeof toolInit>[0]);
          break;
        case "skillsmith_test":
          result = await toolTest(args as Parameters<typeof toolTest>[0]);
          break;
        case "skillsmith_list":
          result = toolList(args as Parameters<typeof toolList>[0]);
          break;
        case "skillsmith_validate_spec":
          result = toolValidateSpec(args as Parameters<typeof toolValidateSpec>[0]);
          break;
        default:
          return error(-32601, `Unknown tool: ${name}`);
      }

      return respond({
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      });
    }

    // the MCP spec: a ping gets an empty result
    if (req.method === "ping") {
      return respond({});
    }

    return error(-32601, `Unknown method: ${req.method}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return error(-32603, msg);
  }
}

// ---------------------------------------------------------------------------
// stdio transport
// ---------------------------------------------------------------------------

async function main() {
  process.stdout.write(""); // keep stdout open

  // Requests still being answered when stdin closes (a piped client) must get their reply first.
  const pending = new Set<Promise<void>>();
  const send = (response: JsonRpcResponse): void => {
    process.stdout.write(JSON.stringify(response) + "\n");
  };
  const onLine = (line: string): void => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const work = (async () => {
      // JSON-RPC 2.0: a line that is no request gets an error too, or its sender waits for ever
      let req: JsonRpcRequest | null;
      try {
        req = JSON.parse(trimmed) as JsonRpcRequest | null;
      } catch {
        return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      }
      if (typeof req?.method !== "string") {
        return send({ jsonrpc: "2.0", id: req?.id ?? null, error: { code: -32600, message: "Invalid Request" } });
      }
      // JSON.parse rounds such an id, and an answer under another id could reach the wrong request
      if (Number.isInteger(req.id) && !Number.isSafeInteger(req.id)) {
        return send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request: the id is too large a number. Send it as text." } });
      }
      const response = await handleRequest(req);
      // Only send responses for requests (id present), not notifications
      if (req.id !== undefined) send(response);
    })();
    pending.add(work);
    void work.finally(() => pending.delete(work));
  };

  // Not node:readline: it also ends a line at U+2028 and U+2029, which JSON allows inside a text.
  let rest = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop() ?? "";
    lines.forEach(onLine);
  });
  process.stdin.on("end", () => {
    onLine(rest);
    // Leave only once the last answer is sent: process.exit alone cuts one above 64 KB short.
    void Promise.allSettled([...pending]).then(() => process.stdout.write("", () => process.exit(0)));
  });
}

main().catch((e) => {
  process.stderr.write(`skillsmith-mcp fatal: ${e}\n`);
  process.exit(1);
});
