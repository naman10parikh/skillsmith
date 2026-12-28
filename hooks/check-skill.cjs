#!/usr/bin/env node
/**
 * check-skill: a PostToolUse hook for Edit, Write and MultiEdit.
 *
 * After an agent writes or edits a SKILL.md, it runs the checks that decide whether another agent can
 * find and follow the skill: frontmatter with name and description, a title, a trigger section, a
 * steps section, no absolute paths from someone's machine, and a size limit. The rules are the error
 * checks of `skillsmith test`, so the hook and the CLI agree (eval/golden.eval.ts checks that). It
 * never blocks and never edits the file. It is self-contained, so it runs from a plugin checkout
 * without a build.
 *
 * Input: the hook JSON on stdin. Output: {} or an additionalContext note.
 * Test: echo '{"tool_name":"Write","tool_input":{"file_path":"skills/write-a-skill/SKILL.md"}}' | node hooks/check-skill.cjs
 */
const fs = require("fs");
const path = require("path");

function problems(content) {
  const found = [];
  const fm = /^---\r?\n([\s\S]*?)^---/my.exec(content); // y: only at the very start
  // as YAML reads it: the value follows a space or is indented below; empty quotes, null, ~ and a comment are no value
  if (!fm || !/^name:(?:[ \t]*(?:#.*)?\r?\n)*[ \t]+(?!(?:""|''|~|null)?[ \t]*(?:#.*)?\r?$)\S/m.test(fm[1]) || !/^description:(?:[ \t]*(?:#.*)?\r?\n)*[ \t]+(?!(?:""|''|~|null)?[ \t]*(?:#.*)?\r?$)\S/m.test(fm[1])) {
    found.push("frontmatter with name and description (agents use them to find the skill)");
  }
  // a "#" line in the frontmatter or inside a fenced code block (it may open on a list line) is not a heading
  const prose = content.slice(fm ? fm[0].length : 0).replace(/^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(`{3,}|~{3,})[^`\n]*\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*\r?$|(?![\s\S]))/gm, "(code block)");
  // the words sit on the heading's own line, so an empty heading never borrows the next line
  if (!/^ {0,3}#[^\S\r\n]+\S/m.test(prose)) found.push("a title (an H1 heading)");
  if (!/^ {0,3}##+[^\S\r\n]*(When|Trigger)/im.test(prose)) found.push("a trigger section (## When to Use)");
  if (!/^ {0,3}##+[^\S\r\n]*(Steps|How|Process|Action)/im.test(prose)) found.push("a steps section (## Steps)");
  // a web address, or a relative path (./tmp/x, app/[id]/home/x, runs/<name>/tmp/x), is not a path from one machine
  const localText = content.replace(/https?:\/\/[^\s)\]"'`<>,|]+|(?<![\w@./~$-])[\w@.][\w@.-]*\/(?:(?:[\w@.$*-]|\[+[^\s[\]/]+\]+|\([^\s()/]+\)|\{[^\s{}/]+\}|<[^\s<>/]+>)+\/)*/g, "");
  if (/\/(Users|home|var|tmp)\/[a-zA-Z]/.test(localText)) found.push("no absolute paths from one machine (use relative paths)");
  const words = content.match(/\S+/g)?.length ?? 0;
  if (words > 3000) found.push(`a size under 3,000 words (it has ${words}; aim for 2,000)`);
  return found;
}

let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  let note = "";
  try {
    const { tool_input: input } = JSON.parse(raw || "{}");
    const given = String(input?.file_path ?? "");
    if (path.basename(given) === "SKILL.md") {
      const file = path.resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd(), given);
      if (fs.existsSync(file)) {
        const missing = problems(fs.readFileSync(file, "utf8"));
        if (missing.length) {
          note = `skillsmith: ${given} needs ${missing.join("; ")}. Fix these before moving on, then run \`skillsmith test ${path.dirname(given)} --strict\` for the full check.`;
        }
      }
    }
  } catch {
    note = ""; // a hook must never break the agent's turn
  }
  process.stdout.write(
    note ? JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: note } }) + "\n" : "{}\n",
  );
});
