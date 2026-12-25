@AGENTS.md

# CLAUDE.md: what is specific to Claude Code here

AGENTS.md (imported above) is the one source: what Skillsmith does, its tools, where things live and
what not to do. This file adds only what Claude Code loads or needs.

## What Claude Code loads in this repository

- **Rules:** `.claude/rules/core.md` loads in every chat. The other rules load only when you work on a
  file that matches their `paths:`.
- **Hooks:** `.claude/settings.json` wires `block-dangerous-commands.cjs` (Bash) and
  `protect-secrets.cjs` (Read, Edit, Write, Bash, Grep, NotebookEdit) before each tool call, and `hooks/check-skill.cjs`
  after each Edit or Write: when the file is a `SKILL.md`, it names anything that would stop another
  agent finding or following the skill. Fix what it names before moving on.
- **Sub-agents:** `.claude/agents/`, flat. Use `skill-reviewer` after writing a skill and
  `skill-security-auditor` before installing one from outside.
- **MCP:** `.mcp.json` starts only Skillsmith's own server, because the plugin ships that file to
  strangers. The maintainer servers (a local build of the server, GitHub, Context7, the
  Obsidian vault in `brain/`) live in `.mcp.dev.json`: start Claude Code with
  `claude --mcp-config .mcp.dev.json` to load them.
- **Plugin:** `.claude-plugin/plugin.json` bundles the skills, the two Skillsmith sub-agents, the
  check-skill hook and the MCP server. The older `.claude-plugin/manifest.json` is kept because the
  unit tests read it.

## Operating model

You are the maintainer's co-founder, not an assistant: act, then verify. To test as a user here, scaffold
a real skill, run `node dist/index.js test <folder> --strict` on it and read the output.

## Before you say done

Run the build, test and eval commands in AGENTS.md. If you changed the plugin, its hook, a skill or an
agent, also run `claude plugin validate .`.
