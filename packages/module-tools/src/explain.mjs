// Turns the errors a kit command can hit into a sentence that says what is wrong and what
// to do, instead of a raw validator dump or a system error code.

/** One line per build error: where it is, what it is, and the line of source. */
export function buildFailure(error) {
  if (!Array.isArray(error?.errors) || error.errors.length === 0) return null;
  const lines = error.errors.slice(0, 10).map((item) => {
    const at = item.location
      ? `${item.location.file}:${item.location.line}:${item.location.column}: `
      : "";
    const source = item.location?.lineText?.trim();
    return `${at}${item.text}${source ? `\n    ${source}` : ""}`;
  });
  const more =
    error.errors.length > 10
      ? `\n…and ${error.errors.length - 10} more`
      : "";
  return `The source did not build:\n${lines.join("\n")}${more}`;
}

function issuePath(path) {
  return path
    .map((part, index) =>
      typeof part === "number" ? `[${part}]` : index === 0 ? part : `.${part}`,
    )
    .join("");
}

/** A validator's issues as "where: what" lines. */
export function validationFailure(error, subject = "The manifest") {
  if (error?.name !== "ZodError" || !Array.isArray(error.issues)) return null;
  const lines = error.issues.slice(0, 20).map((issue) => {
    const where = issuePath(issue.path ?? []);
    return `- ${where ? `${where}: ` : ""}${issue.message}`;
  });
  const more =
    error.issues.length > 20
      ? `\n…and ${error.issues.length - 20} more`
      : "";
  return `${subject} is not valid:\n${lines.join("\n")}${more}`;
}

/** The message a person should see for a failed command. */
export function explainFailure(error, command, args = []) {
  const [first, second] = args;
  const built = buildFailure(error);
  if (built) return built;
  if (error?.name === "ZodError") {
    if (command === "create")
      return `"${second}" cannot be a module ID. Use lowercase words joined by hyphens, starting with a letter, such as my-device.`;
    return validationFailure(error);
  }
  if (error?.code === "EEXIST" && command === "create")
    return `"${first}" already exists. create makes a new folder and never writes into one that is there. Choose a name that is not taken.`;
  if (error?.code === "EEXIST" && command === "pack")
    return `"${second ?? error.path}" already exists. A packed file is never overwritten, so builds stay distinguishable. Raise "version" in package.json, build again and pack under the new name, or delete the old file.`;
  if (error?.code === "ENOENT" && command === "pack" && error.syscall === "open")
    return `Cannot write "${second ?? error.path}": its folder does not exist.`;
  if (error?.code === "ENOENT")
    return command === "inspect"
      ? `No file at "${first}".`
      : `No folder at "${first}". Give the module project's folder, the one that holds package.json.`;
  if (error?.code === "ENOTDIR")
    return `"${first}" is a file. Give the module project's folder, the one that holds package.json.`;
  if (
    command === "inspect" &&
    (typeof error?.code === "string" && error.code.startsWith("Z_")
      ? true
      : /header check|unexpected end of file|invalid (?:block|stored|distance|code)/iu.test(
          error?.message ?? "",
        ))
  )
    return `"${first}" is not a .hubble-module file, or it is damaged. Pack it again with: pack <project-folder> <new-name>.hubble-module`;
  if (
    error?.message ===
    "Build this TypeScript module before validation, import or packaging"
  )
    return `"${first}" has not been built yet. Run: build ${first}`;
  if (
    error?.message ===
    "Expected a TypeScript project with src/index.ts or a legacy runtime manifest"
  )
    return `"${first}" is not a module project: it has no package.json with src/index.ts. Make one with: create <new-folder> <module-id>`;
  return error?.message || String(error);
}
