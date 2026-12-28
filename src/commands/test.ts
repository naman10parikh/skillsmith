import { readFile, stat, readdir } from "node:fs/promises";
import { join, basename, resolve } from "node:path";
import chalk from "chalk";

interface TestOptions {
  strict: boolean;
  json: boolean;
}

interface TestResult {
  name: string;
  passed: boolean;
  severity: "error" | "warning" | "info";
  message: string;
}

// A fenced code block (it may open on a list line), up to its closing fence or the end of the file: a "#" line in it is not a heading.
const CODE_BLOCK =
  /^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(`{3,}|~{3,})[^`\n]*\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*\r?$|(?![\s\S]))/gm;

// the words sit on the heading's own line, so an empty heading never borrows the next line
const REQUIRED_SECTIONS = [
  { pattern: /^ {0,3}#[^\S\r\n]+\S/m, name: "Title (H1 heading)" },
  { pattern: /^ {0,3}##+[^\S\r\n]*(When|Trigger)/im, name: "Trigger section" },
  {
    pattern: /^ {0,3}##+[^\S\r\n]*(Steps|How|Process|Action)/im,
    name: "Steps/Action section",
  },
];

const RECOMMENDED_SECTIONS = [
  { pattern: /^ {0,3}##+[^\S\r\n]*(Example|Usage)/im, name: "Example/Usage section" },
  { pattern: /^ {0,3}##+[^\S\r\n]*(Output|Result|Format)/im, name: "Output format section" },
];

export async function testCommand(
  path: string,
  options: TestOptions,
): Promise<void> {
  const results: TestResult[] = [];
  const resolvedPath = resolve(process.cwd(), path);

  // Determine if path is a file or directory
  const pathStat = await stat(resolvedPath).catch(() => null);
  if (!pathStat) {
    const message = `Path not found: ${resolvedPath}`;
    console.error(chalk.red(message));
    if (options.json) {
      results.push({ name: "Path exists", passed: false, severity: "error", message });
      printResults(results, options);
      return;
    }
    process.exit(1);
  }

  let skillDir: string;
  let skillMdPath: string;

  if (pathStat.isFile()) {
    skillDir = resolvedPath.substring(0, resolvedPath.lastIndexOf("/"));
    skillMdPath = resolvedPath;
  } else {
    skillDir = resolvedPath;
    skillMdPath = join(resolvedPath, "SKILL.md");
  }

  // 1. Check SKILL.md exists
  const skillMdExists = await stat(skillMdPath)
    .then(() => true)
    .catch(() => false);
  results.push({
    name: "SKILL.md exists",
    passed: skillMdExists,
    severity: "error",
    message: skillMdExists
      ? "Found SKILL.md"
      : "Missing SKILL.md — every skill needs one",
  });

  if (!skillMdExists) {
    printResults(results, options);
    return;
  }

  const content = await readFile(skillMdPath, "utf-8");
  const frontmatter = /^---\r?\n([\s\S]*?)^---/my.exec(content); // y: only at the very start
  // the frontmatter is left out: "#" starts a comment there. The marker keeps a section that holds only code from looking empty
  const prose = content.slice(frontmatter?.[0].length ?? 0).replace(CODE_BLOCK, "(code block)");
  const lines = prose.split("\n");
  const wordCount = content.match(/\S+/g)?.length ?? 0;

  // 2. Check file size (token efficiency)
  results.push({
    name: "Token efficiency",
    passed: wordCount <= 2000,
    severity: wordCount > 3000 ? "error" : "warning",
    message:
      wordCount <= 2000
        ? `${wordCount} words — good token efficiency`
        : `${wordCount} words — consider trimming (target: <2,000)`,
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

  // 3. Check required sections
  for (const section of REQUIRED_SECTIONS) {
    const found = section.pattern.test(prose);
    results.push({
      name: `Has ${section.name}`,
      passed: found,
      severity: "error",
      message: found ? `Found ${section.name}` : `Missing ${section.name}`,
    });
  }

  // 4. Check recommended sections
  for (const section of RECOMMENDED_SECTIONS) {
    const found = section.pattern.test(prose);
    results.push({
      name: `Has ${section.name}`,
      passed: found,
      severity: "warning",
      message: found
        ? `Found ${section.name}`
        : `Consider adding ${section.name}`,
    });
  }

  // 5. Check for empty sections
  const emptyHeadings = lines.filter((line, i) => {
    if (!/^#{1,3}\s/.test(line)) return false;
    const nextLine = lines.slice(i + 1).find((l) => l.trim())?.trim(); // skip blank lines
    if (!nextLine) return true;
    if (!/^#{1,3}\s/.test(nextLine)) return false;
    // a deeper heading is the section's own content; the title still needs a line of text
    const level = line.search(/[^#]/);
    return level === 1 || nextLine.search(/[^#]/) <= level;
  });
  results.push({
    name: "No empty sections",
    passed: emptyHeadings.length === 0,
    severity: "warning",
    message:
      emptyHeadings.length === 0
        ? "All sections have content"
        : `${emptyHeadings.length} empty section(s) found`,
  });

  // 6. Check for knowledge/ directory
  const knowledgeExists = await stat(join(skillDir, "knowledge"))
    .then((s) => s.isDirectory())
    .catch(() => false);
  if (knowledgeExists) {
    const knowledgeFiles = await readdir(join(skillDir, "knowledge"));
    results.push({
      name: "Knowledge files",
      passed: true,
      severity: "info",
      message: `${knowledgeFiles.length} knowledge file(s) found`,
    });
  }

  // 7. Check for no hardcoded paths
  // a web address, or a relative path (./tmp/x, app/[id]/home/x, runs/<name>/tmp/x), is not a path from one machine
  const localText = content.replace(
    /https?:\/\/[^\s)\]"'`<>,|]+|(?<![\w@./~$-])[\w@.][\w@.-]*\/(?:(?:[\w@.$*-]|\[+[^\s[\]/]+\]+|\([^\s()/]+\)|\{[^\s{}/]+\}|<[^\s<>/]+>)+\/)*/g,
    "",
  );
  const hardcodedPaths = /\/(Users|home|var|tmp)\/[a-zA-Z]/g.test(localText);
  results.push({
    name: "No hardcoded paths",
    passed: !hardcodedPaths,
    severity: "error",
    message: hardcodedPaths
      ? "Contains hardcoded absolute paths — use relative paths"
      : "No hardcoded paths found",
  });

  // 8. Check skill name is in filename or title
  const dirName = basename(skillDir);
  const title = lines
    .find((l) => /^ {0,3}#\s+\S/.test(l))
    ?.replace(/^ {0,3}#\s+/, "")
    .trim();
  results.push({
    name: "Consistent naming",
    passed: true,
    severity: "info",
    message: `Directory: ${dirName}, Title: ${title ?? "(none)"}`,
  });

  printResults(results, options);
}

function printResults(results: TestResult[], options: TestOptions): void {
  if (options.json) {
    const errors = results.filter(
      (r) => !r.passed && r.severity === "error",
    ).length;
    const warnings = results.filter(
      (r) => !r.passed && r.severity === "warning",
    ).length;
    const passed = errors === 0 && (!options.strict || warnings === 0);
    console.log(JSON.stringify({ passed, errors, warnings, results }, null, 2));
    if (!passed) process.exitCode = 1; // so a CI step fails, as it does without --json
    return;
  }

  console.log(chalk.bold("\n⚡ Skill Test Results\n"));

  for (const result of results) {
    const icon = result.passed
      ? chalk.green("✓")
      : result.severity === "error"
        ? chalk.red("✗")
        : chalk.yellow("⚠");
    const label = result.passed
      ? chalk.green(result.name)
      : result.severity === "error"
        ? chalk.red(result.name)
        : chalk.yellow(result.name);
    console.log(`  ${icon} ${label} — ${chalk.dim(result.message)}`);
  }

  const errors = results.filter(
    (r) => !r.passed && r.severity === "error",
  ).length;
  const warnings = results.filter(
    (r) => !r.passed && r.severity === "warning",
  ).length;
  const passed = results.filter((r) => r.passed).length;

  console.log("");
  if (errors > 0) {
    console.log(
      chalk.red(
        `  ✗ ${errors} error(s), ${warnings} warning(s), ${passed} passed`,
      ),
    );
    process.exit(1);
  } else if (warnings > 0 && options.strict) {
    console.log(
      chalk.yellow(
        `  ⚠ ${warnings} warning(s) (strict mode), ${passed} passed`,
      ),
    );
    process.exit(1);
  } else {
    console.log(chalk.green(`  ✓ All ${passed} checks passed!`));
    if (warnings > 0) {
      console.log(
        chalk.yellow(`    (${warnings} warning(s) — consider fixing)`),
      );
    }
  }
}
