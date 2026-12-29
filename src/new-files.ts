import { lstat, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Write the files of a new skill, all or none: one that is already there may hold somebody's work, so nothing is replaced. */
export async function writeNewFiles(dir: string, files: Record<string, string>): Promise<void> {
  for (const file of Object.keys(files)) {
    const path = join(dir, file);
    const state = await lstat(path).then(() => "taken", (e: NodeJS.ErrnoException) => e.code);
    if (state === "taken") throw new Error(`${path} is already there, so nothing was written. Move it away first, or choose another folder.`);
    // ENOTDIR: a plain file stands where a folder must go. The write would stop halfway and leave some files behind
    if (state !== "ENOENT") throw new Error(`${state}: ${path} cannot be made, so nothing was written.`);
  }
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), content, { encoding: "utf-8", flag: "wx" }); // wx: fails on a file that appeared since
  }
}
