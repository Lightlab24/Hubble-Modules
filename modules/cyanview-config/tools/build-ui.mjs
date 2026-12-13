// Writes src/ui-controller.js, the one script the page loads: src/ui-core.js with each of its parts put in where the
// core names it (/*#include ui-<part>.js*/). The parts share the core's one scope, so they are joined, not imported.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
export async function buildUi() {
  const core = await readFile(path.join(root, 'src/ui-core.js'), 'utf8');
  const names = [...core.matchAll(/\/\*#include (ui-[a-z-]+\.js)\*\//g)].map(match => match[1]);
  const parts = new Map(await Promise.all(names.map(async name => [name, await readFile(path.join(root, 'src', name), 'utf8')])));
  await writeFile(path.join(root, 'src/ui-controller.js'), core.replace(/\/\*#include (ui-[a-z-]+\.js)\*\//g, (_, name) => parts.get(name)));
}
