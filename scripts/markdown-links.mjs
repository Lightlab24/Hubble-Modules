import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

/** Every Markdown file under a folder, skipping installed packages and build output. */
export async function markdownUnder(directory) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await markdownUnder(file)));
    else if (entry.name.endsWith(".md")) found.push(file);
  }
  return found;
}

/** Relative links in a Markdown file whose target does not exist. */
export async function brokenLinks(file) {
  const broken = [];
  const text = (await readFile(file, "utf8")).replace(/```[\s\S]*?```/gu, "");
  for (const [, href] of text.matchAll(/\]\(([^)\s]+)\)/gu)) {
    if (/^(?:[a-z][a-z0-9+.-]*:|#)/iu.test(href)) continue;
    const target = path.resolve(path.dirname(file), href.split("#")[0]);
    if (!(await stat(target).catch(() => null))) broken.push(href);
  }
  return broken;
}
