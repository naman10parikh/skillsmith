import { lstat, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Write the files of a new skill, all or none: one that is already there may hold somebody's work, so nothing is replaced. */
export async function writeNewFiles(dir: string, files: Record<string, string>): Promise<void> {
  for (const file of Object.keys(files)) {
    const taken = await lstat(join(dir, file)).then(() => true).catch(() => false);
    if (taken) throw new Error(`${join(dir, file)} is already there, so nothing was written. Move it away first, or choose another folder.`);
  }
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), content, { encoding: "utf-8", flag: "wx" }); // wx: fails on a file that appeared since
  }
}
