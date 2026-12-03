import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { ModuleIdSchema } from "@hubble/module-sdk";
import { readModuleProject } from "@hubble/module-sdk/project";

export { readModuleProject };
export async function exists(file) {
  try {
    await lstat(file);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
async function isEmptyDirectory(directory) {
  try {
    return (await readdir(directory)).length === 0;
  } catch {
    return false;
  }
}
export async function projectMetadata(directory) {
  const root = await realpath(directory);
  const file = path.join(root, "package.json");
  let pkg = null;
  if (await exists(file)) {
    try {
      pkg = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      throw new Error(
        `package.json in "${directory}" is not valid JSON: ${error.message}`,
      );
    }
  }
  return { root, pkg };
}
export async function createProject(
  directory,
  id,
  templates = path.join(import.meta.dirname, "templates"),
) {
  ModuleIdSchema.parse(id);
  const root = path.resolve(directory);
  // An empty folder someone already made is fine. Anything else is left alone.
  if (!((await exists(root)) && (await isEmptyDirectory(root))))
    await mkdir(root, { recursive: false });
  for (const name of await readdir(path.join(templates, "typescript"))) {
    await cp(path.join(templates, "typescript", name), path.join(root, name), {
      recursive: true,
      force: false,
      errorOnExist: true,
    });
  }
  // A packed starter cannot hold a file named .gitignore, so it travels without the dot.
  if (await exists(path.join(root, "gitignore")))
    await rename(path.join(root, "gitignore"), path.join(root, ".gitignore"));
  const file = path.join(root, "package.json");
  const pkg = JSON.parse(await readFile(file, "utf8"));
  pkg.name = `@hubble-module/${id}`;
  pkg.hubble.id = id;
  // The name operators see. "my-device" starts as "My Device"; change it in package.json.
  pkg.hubble.name = id
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
  await writeFile(file, JSON.stringify(pkg, null, 2) + "\n");
  return { status: "created", directory: root, moduleId: id, next: "build" };
}
