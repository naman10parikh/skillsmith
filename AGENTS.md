# AGENTS.md: Skillsmith

> The one set of instructions for every coding agent (Codex, Cursor, OpenCode, Copilot, Claude Code,
> Gemini CLI) and for people. `CLAUDE.md` and `GEMINI.md` import this file. The brain hub is
> [`brain/MOC - skillsmith.md`](./brain/MOC%20-%20skillsmith.md).

## What it does

Skillsmith (`skillsmith`) helps people and agents write Agent Skills: a folder with a `SKILL.md` that
Claude Code, Gemini CLI, Codex and other agents load when its frontmatter `description` matches the
task. It scaffolds a skill from a template, checks it against the rules agents rely on (frontmatter
`name` and `description`, a title, a trigger section, steps, a size limit, no absolute paths from one
machine), and vets an untrusted skill inside an E2B microVM before anyone installs it. It needs no
API key; only `sandbox-run` needs `E2B_API_KEY`.

## Its tools and how to call them

**Command line.** Run `npx -y -p github:naman10parikh/skillsmith skillsmith <command>`. The npm name
`skillsmith` belongs to a different project, so do not `npm i skillsmith`.

| Command | What it does |
| --- | --- |
| `init [name] [-t basic\|advanced\|mcp] [-d dir]` | Scaffold a skill folder. Every template ships frontmatter and passes `test --strict`. |
| `test [path] [--strict] [--json]` | Check a skill folder or `SKILL.md`. Exits 1 on an error (on a warning too with `--strict`), also with `--json`. |
| `sandbox-run [path] [-t template] [--json]` | Run six of the checks (frontmatter, title, trigger, steps, size, paths) on `SKILL.md` inside a fresh E2B microVM, so untrusted text is parsed off the host. It fails above 2,000 words, where `test` only warns up to 3,000. It does not judge intent. Needs `E2B_API_KEY`; each boot is a paid E2B action. |
| `install <name> [-g] [--dir path]` | Write a starter skill from the built-in catalog into `.claude/skills/` (or `~/.claude/skills/` with `-g`). |
| `list [-c category] [--json]` | Show the built-in catalog. |
| `publish [path] [--dry-run]` | Validate a skill for sharing and print how to share it through GitHub. The shared registry is not live yet. |
| `memory-search "<query>" [--json]` | BM25 search over Skillsmith's own knowledge (memory/, brain/, identity/, skills/, docs/, the top docs). Run it from a clone (`node dist/index.js memory-search "<query>"`): the package does not list those folders. |
| `mcp` | Start the MCP server (same as the `skillsmith-mcp` bin). |
| `--help`, `--version` | Help and version. |

`init`, `publish`, `install` and `sandbox-run` append one line per run to `~/.skillsmith/runs.jsonl`
(or to `SKILLSMITH_RUNS_FILE`): the command, its arguments, whether it worked and how long it took.

**MCP server.** `npx -y -p github:naman10parikh/skillsmith skillsmith-mcp` speaks JSON-RPC over stdio.

| Tool | What it does |
| --- | --- |
| `skillsmith_init` | Scaffold a skill (`name`, optional `template` and `dir`). |
| `skillsmith_test` | Check a skill folder or `SKILL.md` on disk (`path`, optional `strict: "true"`). |
| `skillsmith_validate_spec` | Check raw `SKILL.md` text without writing to disk (`content`). |
| `skillsmith_list` | List the built-in catalog (optional `category`). |

**Skills** (in [`skills/`](skills/)): `write-a-skill`, `vet-untrusted-skill` and `audit-skill-library`.

**Sub-agents** (in `.claude/agents/`): `skill-reviewer` (judges whether an agent will find and follow
a skill) and `skill-security-auditor` (hunts an untrusted skill for secrets access, exfiltration,
destructive commands and hidden text), plus two general ones: `performance-analyzer` and
`security-reviewer`. They read and report; the parent edits.

## Where things live

| Path | What lives here |
| --- | --- |
| `src/index.ts`, `src/commands/` | The CLI: one file per command, except `mcp`. `src/commands/test.ts` holds the validator. |
| `src/templates/` | The basic, advanced and mcp scaffolds `init` writes. |
| `src/catalog.ts` | The built-in starter catalog, the one list `list`, `install` and `skillsmith_list` read. |
| `src/mcp/server.ts`, `src/mcp/registry.ts` | The MCP server (its own copy of the validator) and the registry contract (not live). |
| `src/memory/search.ts`, `src/observability/runs.ts` | BM25 memory search and the run log. |
| `hooks/check-skill.cjs`, `hooks/hooks.json` | The plugin hook: after a `SKILL.md` is written, it names anything that would stop an agent using it. |
| `tests/`, `eval/` | Unit tests and 30 golden evals (including CLI, MCP and hook agreement). |
| `identity/`, `memory/`, `brain/` | SOUL, BRAND, HEARTBEAT and MEMORY; long-term memory and append-only LEARNINGS; the Obsidian brain. |
| `skills/`, `.claude/` | Skillsmith's own skills, and the maintainer harness (rules, skills, agents, settings, general hooks). |
| `.claude-plugin/`, `gemini-extension.json`, `.well-known/agent-card.json` | Claude Code plugin, Gemini CLI extension, A2A agent card. |
| `dsip.json`, `scripts/improve.mjs`, `.github/workflows/` | The self-improvement contract, its loop, CI and the daily loop. |

## Build, test, run

```bash
pnpm install      # Node >= 22.19 (e2b asks for it); also builds dist/ (the prepare script)
pnpm test         # unit tests
pnpm eval         # 30 golden evals against the built CLI, MCP server and hook
pnpm improve      # the self-improvement loop; writes logs/improve/latest.md
node dist/index.js test skills/write-a-skill --strict
```

Never claim a `src/` change works until `pnpm build && pnpm test && pnpm eval` are green and you have
run the real command on a real skill. `tests/test-command.test.ts` does not import the
validator: it repeats the rules inline, so it stays green when the validator breaks. `tests/rules.property.test.ts`
imports it and checks that the CLI, the MCP server and the hook agree. `pnpm eval` runs `dist/`, so build first.

Users install straight from GitHub, so what is on `main` is what they get. After a push to `main`, wait for
CI to pass, then run `npx -y -p github:naman10parikh/skillsmith skillsmith --help`. Pushing a `v*` tag makes a
GitHub release.

## Editing rules

- **One verdict everywhere.** The checks live in `src/commands/test.ts`, `src/mcp/server.ts`,
  `hooks/check-skill.cjs` and the script inside `src/commands/sandbox-run.ts`. Change every copy that
  has the check together (the hook and the sandbox script leave out the example, output and empty-section
  warnings) and add a fixture to `eval/golden.eval.ts` that failed before the change. The evals compare
  only the first three. For `sandbox-run`, do a live run with `E2B_API_KEY`, or say plainly that you did
  not. When you add an eval, raise `evals_passed` in `eval/baseline.json` to the count that passed.
- **Templates pass their own test.** Every `init` template must pass `test --strict`; golden cases
  E1 and E2 enforce it.
- **No dead ends for agents.** A generated or installed skill never tells an agent to follow
  instructions from a source nobody controls, and never names a command the CLI does not have.
- **Honest about the registry.** `install` uses a built-in catalog and `publish` uploads nothing until the
  shared registry exists. Do not describe it as live.

## What not to do

- Never install an untrusted skill without a full read of every file in it (the `vet-untrusted-skill` skill).
  A `sandbox-run` pass is not enough: it checks the shape of `SKILL.md`, not what it tells an agent to do.
- Never add a check that agents do not need, or drop one they do.
- Never make `init`, `install` or `skillsmith_init` replace a file: when one they would write is already there,
  they stop and write nothing (`src/new-files.ts`). In `skillsmith_init`, `dir` is the skill folder itself; in `init -d`, it is
  the parent folder.

## Commit grammar

```
feat(skill):    a new or changed capability
feat(employee): an agent-role or persona change
feat(company):  a repository-wide structural change
fix: / docs: / refactor: / test: / chore:  conventional commits
```

Before a push, read [CONTRIBUTING.md](./CONTRIBUTING.md): a person reviews every change before it is merged.

## Memory and brain

- A new durable decision: one line in [memory/MEMORY.md](./memory/MEMORY.md) under the right header.
- Anything worth finding later: link it from the [MOC](./brain/MOC%20-%20skillsmith.md).

## The harness

- `.claude/rules/core.md` holds the rules for every task. Agents that do not load it by themselves should
  read it first. The other files in `.claude/rules/` apply to the paths each one names at its top.
- Smaller models: to load `.claude/rules/steps/`, remove the whole `claudeMdExcludes` setting (three lines, and the comma before it) from `.claude/settings.json`, and keep the file valid JSON.
