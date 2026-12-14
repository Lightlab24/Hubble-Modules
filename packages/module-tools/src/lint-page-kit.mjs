// The page kit's checks (module-page-kit-v1): what a module page may not write once Hubble
// draws its pieces. Reads text only, runs nothing.
//
// A finding has a level. "error" fails validate, pack and submit; "warning" is printed;
// "info" is the list a reviewer reads, such as every declared exception.
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import {
  PAGE_KIT_CHILD_PIECES,
  PAGE_KIT_EARLIER_MARKS,
  PAGE_KIT_EXCEPTION,
  PAGE_KIT_FEATURE,
  PAGE_KIT_GROUP_CHECKS,
  PAGE_KIT_MARK_PLACEMENT,
  PAGE_KIT_MARKS,
  PAGE_KIT_MOUNTS,
  PAGE_KIT_PLACEMENT,
} from "./page-kit-data.mjs";

const GUIDE = "skills/hubble-module-author/references/page-kit.md";
const THEME_LINK = "/api/module-controls/theme-v1.css";
const KIT_ENTRY = "@hubble/module-sdk/page-kit";

const exists = (file) =>
  stat(file).then(
    () => true,
    () => false,
  );

async function sourceFiles(directory) {
  if (!(await exists(directory))) return [];
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await sourceFiles(file)));
    else if (/\.(?:[cm]?[jt]sx?|css|html)$/u.test(entry.name)) found.push(file);
  }
  return found.sort();
}

/**
 * A relative import in a page's code: `import x from "./a.js"`, `import "./b.css"`,
 * `export * from "../c.js"` and `import("./d.js")`. Packages by name (`@hubble/module-sdk`) are
 * not followed: the SDK is Hubble's, and a package of the author's is checked on its own.
 */
const RELATIVE_IMPORT =
  /(?:\bimport\s*(?:[^"'`;()]*?\bfrom\s*)?|\bexport\s+[^"'`;]*?\bfrom\s*|\bimport\s*\(\s*)(["'])(\.{1,2}\/[^"'\n]+)\1/gu;
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|css|html)$/u;

/** The file an import names, as a bundler finds it: `./a.js` may be `./a.ts` or `./a.tsx`. */
async function resolveImport(from, specifier) {
  const base = path.resolve(path.dirname(from), specifier);
  const script = /\.(?:[cm]?js|jsx)$/u;
  const candidates = [
    base,
    ...(script.test(base) ? [base.replace(script, ".ts"), base.replace(script, ".tsx")] : []),
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.mjs`,
    path.join(base, "index.ts"),
    path.join(base, "index.js"),
  ];
  for (const file of candidates)
    if (SOURCE_FILE.test(file) && (await stat(file).then((info) => info.isFile(), () => false)))
      return file;
  return null;
}

/**
 * The files a page's frontend entries import from outside the project's src/ and ui/, followed
 * through every relative import: a shared package the page is built from (the routers' page and
 * its CSS in packages/router-runtime) ships in the page as much as the module's own files.
 */
async function importedFromOutside(root, entries) {
  const inside = (file) =>
    ["src", "ui"].some((folder) => !path.relative(path.join(root, folder), file).startsWith(".."));
  const seen = new Set(entries);
  const queue = [...entries];
  const outside = [];
  while (queue.length) {
    const file = queue.shift();
    const text = await readFile(file, "utf8").catch(() => null);
    if (text === null) continue;
    for (const match of blankComments(text).matchAll(RELATIVE_IMPORT)) {
      const target = await resolveImport(file, match[2]);
      if (target === null || seen.has(target) || target.split(path.sep).includes("node_modules")) continue;
      seen.add(target);
      queue.push(target);
      if (!inside(target)) outside.push(target);
    }
  }
  return outside.sort();
}

/** The same text with every comment blanked, so offsets and line numbers hold. */
const blankComments = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//gu, (comment) => comment.replace(/[^\n]/gu, " "));

const lineOf = (text, offset) => text.slice(0, offset).split("\n").length;

/** Runs `visit` for each character outside quotes, with the bracket depth. */
function scan(text, visit) {
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    const character = text[at];
    if (character === '"' || character === "'") {
      at += 1;
      while (at < text.length && text[at] !== character)
        at += text[at] === "\\" ? 2 : 1;
      continue;
    }
    if (character === ")" || character === "]") depth -= 1;
    visit(character, at, depth);
    if (character === "(" || character === "[") depth += 1;
  }
}

function splitTop(text, separator) {
  const cuts = [];
  scan(text, (character, at, depth) => {
    if (character === separator && depth === 0) cuts.push(at);
  });
  const parts = [];
  let start = 0;
  for (const cut of [...cuts, text.length]) {
    parts.push(text.slice(start, cut).trim());
    start = cut + 1;
  }
  return parts.filter(Boolean);
}

/**
 * Every style rule of a stylesheet, through `@media` and `@supports`, and its `@keyframes`:
 * `{ prelude, body, offset }`, where `offset` is where the rule starts in `css`.
 */
export function cssRules(css) {
  const rules = [];
  const walk = (from, to) => {
    let depth = 0;
    let start = from;
    let open = from;
    for (let at = from; at < to; at += 1) {
      const character = css[at];
      if (character === '"' || character === "'") {
        at += 1;
        while (at < to && css[at] !== character) at += css[at] === "\\" ? 2 : 1;
      } else if (character === "{") {
        if (depth === 0) open = at;
        depth += 1;
      } else if (character === "}") {
        depth -= 1;
        if (depth === 0) {
          const raw = css.slice(start, open);
          const prelude = raw.trim().replace(/\s+/gu, " ");
          const offset = start + (raw.length - raw.trimStart().length);
          if (/^@(?:media|supports|container|layer|scope)\b/u.test(prelude))
            walk(open + 1, at);
          else rules.push({ prelude, body: css.slice(open + 1, at), offset });
          start = at + 1;
        }
      } else if (character === ";" && depth === 0) start = at + 1;
    }
  };
  walk(0, css.length);
  return rules;
}

const declarationsOf = (body) =>
  splitTop(body, ";").flatMap((text) => {
    const colon = text.indexOf(":");
    return colon <= 0
      ? []
      : [
          {
            property: text.slice(0, colon).trim().toLowerCase(),
            value: text.slice(colon + 1).trim(),
          },
        ];
  });

/** The last compound of a selector: the element the rule draws. */
function subjectOf(selector) {
  let start = 0;
  scan(selector, (character, at, depth) => {
    if (depth === 0 && /[\s>+~]/u.test(character)) start = at + 1;
  });
  return selector.slice(start);
}

const marksIn = (text, marks) =>
  Array.from(text.matchAll(/data-hubble-[a-z0-9]+(?:-[a-z0-9]+)*/gu), (match) => match[0]).filter(
    (mark) => marks.has(mark),
  );

const ANIMATION_WORDS = new Set(
  "none infinite normal reverse alternate alternate-reverse forwards backwards both running paused ease ease-in ease-out ease-in-out linear step-start step-end initial inherit unset revert".split(
    " ",
  ),
);
const animationNames = (value) =>
  value
    .replace(/[\w-]+\([^()]*(?:\([^()]*\)[^()]*)*\)/gu, " ")
    .split(/[\s,]+/u)
    .filter((word) => /^-?[a-z_][\w-]*$/iu.test(word) && !ANIMATION_WORDS.has(word.toLowerCase()));

/** The stylesheets in a source file: the file itself, or each `<style>` of an HTML page. */
function stylesheetsOf(file, text) {
  if (file.endsWith(".css")) return [{ css: blankComments(text), offset: 0 }];
  if (!file.endsWith(".html")) return [];
  return Array.from(text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/giu), (match) => ({
    css: blankComments(match[1]),
    offset: match.index + match[0].indexOf(match[1]),
  }));
}

const FOCUSABLE = /^(?:button|a|input|select|textarea|summary)$/iu;

/**
 * A class of Hubble's own, named by a page: `.hubble-spreadsheet-workbook-tools`. No contract
 * publishes these names, so a rename or a restyle in Hubble changes or breaks the page without
 * notice. `hubble-copyable` is the one a page is told to use.
 */
const HUBBLE_CLASS = /\.(hubble-(?!copyable(?![\w-]))[a-z0-9]+(?:-[a-z0-9]+)*)/gu;
/**
 * The same in attribute form, which picks Hubble's elements by its class names without naming
 * one: `[class^="hubble-"]`, `[class*="hubble-"]`, `[class~="hubble-menu"]`.
 */
const HUBBLE_CLASS_ATTRIBUTE = /\[\s*class\s*[\^*~|$]?=\s*(["']?)(hubble-[\w-]*)\1\s*(?:[is]\s*)?\]/gu;
/** A string in code that selects one of Hubble's classes: `".hubble-spreadsheet-cell-editor"`. */
const HUBBLE_CLASS_IN_CODE =
  /(["'`])(?:(?!\1)[^\n])*?\.(hubble-(?!copyable(?![\w-]))[a-z0-9]+(?:-[a-z0-9]+)*)|classList\.(?:add|remove|toggle|contains|replace)\(\s*["'`](hubble-(?!copyable(?![\w-]))[a-z0-9-]+)|getElementsByClassName\(\s*["'`](hubble-(?!copyable(?![\w-]))[a-z0-9-]+)/gu;
/** A gesture, pointer, wheel, mouse, touch or key event made in code, for a dispatchEvent. */
const SYNTHETIC_INPUT =
  /\bnew\s+(Keyboard|Pointer|Mouse|Wheel|Touch)Event\s*\(|(["'`])(gesture(?:start|change|end))\2/u;
/** A failed state written hidden, in markup: `<div data-hubble-state="failed" hidden>`. */
const HIDDEN_FAILED_STATE =
  /<[a-z][\w-]*\b(?=[^<>]*\bdata-hubble-state\s*=\s*\{?\s*["']failed["'])(?=[^<>]*\shidden\b(?!-))[^<>]*>/giu;

/**
 * The elements a rule draws that are Hubble's though they carry no mark: `td`, `th` and `tr`
 * under `[data-hubble-table]`. Named as "td under data-hubble-table".
 */
function childPieces(selector, subject) {
  const tag = /^[a-z][a-z0-9]*/iu.exec(subject)?.[0].toLowerCase();
  if (!tag) return [];
  const before = selector.slice(0, selector.length - subject.length);
  return Object.entries(PAGE_KIT_CHILD_PIECES).flatMap(([mark, tags]) =>
    tags.includes(tag) && new RegExp(`\\[${mark}(?![\\w-])`, "u").test(before)
      ? [`${tag} under ${mark}`]
      : [],
  );
}

/** The text a group's check reads: comments blanked, so a note about a mistake is not one. */
const checkedText = (file, text) =>
  file.endsWith(".html")
    ? text.replace(/<!--[\s\S]*?-->/gu, (comment) => comment.replace(/[^\n]/gu, " "))
    : blankComments(text);

/** The tag a match stands in: from the `<` before it to the `>` after it. */
const tagAt = (text, offset) => {
  const start = text.lastIndexOf("<", offset);
  const end = text.indexOf(">", offset);
  return start < 0 ? "" : text.slice(start, end < 0 ? text.length : end + 1);
};

/**
 * The names a text gives SHEET_ATTRIBUTES: its own, any `const X = SHEET_ATTRIBUTES`, and an
 * import's `SHEET_ATTRIBUTES as X`.
 */
const sheetNames = (text) => [
  "SHEET_ATTRIBUTES",
  ...[...text.matchAll(/\b([A-Za-z_$][\w$]*)\s*=\s*SHEET_ATTRIBUTES\b/gu)].map((match) => match[1]),
  ...[...text.matchAll(/\bSHEET_ATTRIBUTES\s+as\s+([A-Za-z_$][\w$]*)/gu)].map((match) => match[1]),
];

/**
 * Matches of a group's check that are the kit's own markup, not the mistake the check names.
 * Hubble's manifests own the patterns (sync-page-kit.mjs writes them), so what they must let
 * through is written here. Each gets the text the check read and where it matched.
 */
const PRESCRIBED = {
  // page-kit-strips.md writes a page's failed state as
  // `<div data-hubble-state="failed" role="alert">`: that alert is the kit's own.
  "kit-own-alert": (text, offset) =>
    /\bdata-hubble-state\s*=\s*\{?\s*["']failed["']/u.test(tagAt(text, offset)),
  // A grid whose own tag is marked through the SDK's names (`SHEET_ATTRIBUTES.sheet`, or an
  // alias of them, spread into a JSX tag) has no literal data-hubble-sheet on it.
  "kit-sheet-not-marked": (text, offset) => {
    // The match is the tag's start; an arrow function in a JSX attribute does not end the tag.
    const tag = /^<(?:=>|[^>])*>?/u.exec(text.slice(offset))?.[0] ?? "";
    return sheetNames(text).some((name) =>
      new RegExp(`(?<![\\w$])${name.replace(/\$/gu, "\\$")}\\s*(?:\\.\\s*sheet\\b|\\[\\s*["']sheet["']\\s*\\])`, "u").test(tag),
    );
  },
};

/** A name a script gives an element: `table`, `this.grid`, `view.sheet`. */
const ELEMENT_NAME = String.raw`[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*`;

/** The text of a call's next argument from `at` (just after a comma), to its depth's `,` or `)`. */
function argumentAt(text, at) {
  let depth = 0;
  for (let index = at; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' || character === "'" || character === "`") {
      const quote = character;
      index += 1;
      while (index < text.length && text[index] !== quote) index += text[index] === "\\" ? 2 : 1;
      continue;
    }
    if ("([{".includes(character)) depth += 1;
    else if (")]}".includes(character)) {
      if (depth === 0) return text.slice(at, index);
      depth -= 1;
    } else if (character === "," && depth === 0) return text.slice(at, index);
  }
  return text.slice(at);
}

/**
 * The text from `at` to the end of the statement or block that starts there: a `{ … }` block to
 * its closing brace, anything else to the first `;` or line end at its own depth.
 */
function statementAt(text, at) {
  let start = at;
  while (start < text.length && /\s/u.test(text[start])) start += 1;
  const block = text[start] === "{";
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' || character === "'" || character === "`") {
      const quote = character;
      index += 1;
      while (index < text.length && text[index] !== quote) index += text[index] === "\\" ? 2 : 1;
      continue;
    }
    if ("([{".includes(character)) depth += 1;
    else if (")]}".includes(character)) {
      depth -= 1;
      if (block && depth === 0) return text.slice(start, index + 1);
      if (depth < 0) return text.slice(start, index);
    } else if (!block && depth === 0 && (character === ";" || character === "\n")) return text.slice(start, index);
  }
  return text.slice(start);
}

/** A name a script gives an element, as a pattern: `table`, `this . grid`. */
const namePattern = (element) =>
  element.split(/\s*\.\s*/u).map((part) => part.replace(/\$/gu, "\\$")).join("\\s*\\.\\s*");

/**
 * Tables and grids a script makes or names without writing a tag: `document.createElement("table")`,
 * and `element.setAttribute("role", "grid")` (or `element.role = "grid"`). Each must carry a
 * sheet, table or own mark on that element, set in the same file: `setAttribute` or
 * `toggleAttribute` with the mark (or the SDK's name for it, `SHEET_ATTRIBUTES.sheet` and its
 * aliases, an import's `as` name too, `PAGE_KIT_EXCEPTION_ATTRIBUTE`), `dataset.hubbleSheet` /
 * `hubbleTable` / `hubbleOwn`, the mark in a `createElement` call's props, or a call of a
 * function in the same file that sets the mark on its first parameter. A grid the script found
 * rather than made is marked where it was found: by a selector that names the mark
 * (`querySelector("[data-hubble-sheet]")`), or by an id whose tag in the project's markup
 * carries it (`markedIds`). The group check reads tags only, so a table made this way and never
 * marked passed it. Returns the offset of each one left unmarked.
 */
function unmarkedMadeGrids(text, markedIds = new Set()) {
  const names = sheetNames(text);
  const sheetName = names.map((name) => `${name.replace(/\$/gu, "\\$")}\\s*(?:\\.\\s*sheet\\b|\\[\\s*["']sheet["']\\s*\\])`);
  const markName = [
    String.raw`["'\x60]data-hubble-(?:sheet|table|own)["'\x60]`,
    ...sheetName,
    String.raw`PAGE_KIT_EXCEPTION_ATTRIBUTE\b`,
  ].join("|");
  const markedIn = (props) =>
    new RegExp(`(?:${markName})|\\bdata-hubble-(?:sheet|table|own)(?![\\w-])|["']?hubble(?:Sheet|Table|Own)["']?\\s*:`, "u").test(props);
  // A mark set on a name within a text.
  const markedOn = (element, within) => {
    const name = namePattern(element);
    return new RegExp(
      `(?<![\\w$.])${name}\\s*\\.\\s*(?:(?:setAttribute|toggleAttribute)\\s*\\(\\s*(?:${markName})` +
        `|dataset\\s*(?:\\.\\s*hubble(?:Sheet|Table|Own)\\b|\\[\\s*["'\x60]hubble(?:Sheet|Table|Own)["'\x60]\\s*\\]))` +
        `|Object\\.assign\\(\\s*${name}\\s*\\.\\s*dataset\\s*,\\s*\\{[^}]*\\bhubble(?:Sheet|Table|Own)\\b`,
      "u",
    ).test(within);
  };
  // Functions in the file that set the mark on their first parameter:
  // `function mark(element) { … }`, `const mark = (element) => …`, `const mark = function (element) { … }`.
  const helpers = [];
  const definitions =
    /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(\s*([A-Za-z_$][\w$]*)[^)]*\)\s*(?::[^{;]+)?|\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*(?:async\s+)?(?:function\b[\w$\s]*\(\s*([A-Za-z_$][\w$]*)[^)]*\)\s*(?::[^{;]+)?|\(\s*([A-Za-z_$][\w$]*)[^)]*\)\s*(?::[^=;]+?)?=>|([A-Za-z_$][\w$]*)\s*=>)/gu;
  for (const match of text.matchAll(definitions)) {
    const name = match[1] ?? match[3];
    const parameter = match[2] ?? match[4] ?? match[5] ?? match[6];
    if (name && parameter && markedOn(parameter, statementAt(text, match.index + match[0].length)))
      helpers.push(name.replace(/\$/gu, "\\$"));
  }
  // Where a name is marked: a mark set on it anywhere in the file, or a helper called with it.
  const marked = (element) =>
    markedOn(element, text) ||
    (helpers.length > 0 &&
      new RegExp(`(?<![\\w$.])(?:${helpers.join("|")})\\s*\\(\\s*${namePattern(element)}\\s*[,)]`, "u").test(text));
  // Where a name is found marked: assigned from a selector that names the mark, or from an id
  // whose tag carries it.
  const foundMarked = (element) => {
    const assigned = new RegExp(`(?:^|[^\\w$.])${namePattern(element)}\\s*(?::[^=;\\n]+?)?(?<![=!<>])=(?![=>])`, "gu");
    for (const match of text.matchAll(assigned)) {
      const value = statementAt(text, match.index + match[0].length);
      if (
        new RegExp(
          `\\b(?:querySelector|closest)\\s*\\(\\s*(["'\x60])(?:(?!\\1)[^])*?(?:\\bdata-hubble-(?:sheet|table|own)(?![\\w-])|\\$\\{\\s*(?:${sheetName.join("|")})\\s*\\})`,
          "u",
        ).test(value)
      )
        return true;
      const id =
        /\bgetElementById\s*\(\s*(["'`])([^"'`]+)\1\s*\)/u.exec(value)?.[2] ??
        /\bquerySelector\s*\(\s*(["'`])#([\w-]+)\1\s*\)/u.exec(value)?.[2];
      if (id && markedIds.has(id)) return true;
    }
    return false;
  };
  const found = new Map();
  const made = /\bcreateElement\s*\(\s*(["'`])table\1\s*([,)])/giu;
  for (const match of text.matchAll(made)) {
    if (match[2] === "," && markedIn(argumentAt(text, match.index + match[0].length))) continue;
    // The name it is given: `const table = …`, `this.grid = …`, `table: HTMLTableElement = …`.
    const before = text.slice(Math.max(0, match.index - 240), match.index);
    const call = /(?:[\w$]+\s*\.\s*)*$/u.exec(before)?.[0] ?? "";
    const named = new RegExp(`(?:^|[^\\w$.])(${ELEMENT_NAME})\\s*(?::[^=;\\n]+?)?(?<![=!<>])=\\s*(?:\\(\\s*)?$`, "u").exec(
      before.slice(0, before.length - call.length),
    );
    if (named && marked(named[1])) continue;
    found.set(match.index, true);
  }
  const role = new RegExp(
    `(?:^|[^\\w$.])(${ELEMENT_NAME})\\s*(?:\\.\\s*setAttribute\\s*\\(\\s*(["'\x60])role\\2\\s*,\\s*(["'\x60])grid\\3\\s*\\)|\\.\\s*role\\s*=\\s*(["'\x60])grid\\4)`,
    "gu",
  );
  for (const match of text.matchAll(role)) {
    if (marked(match[1]) || foundMarked(match[1])) continue;
    found.set(match.index + match[0].indexOf(match[1]), true);
  }
  return [...found.keys()].sort((a, b) => a - b);
}

/**
 * Checks a project's page sources against the page kit. `manifest` is the built manifest, or
 * null when the project has not been built: the kit then counts as not required.
 *
 * On a page that does not require the kit, a kit-only mark or mount is the one error
 * (`kit-not-required`) and everything else is a warning: an older page keeps passing, and is
 * told what Hubble now draws over it.
 */
export async function pageKitFindings(root, pkg, manifest) {
  const frontend = Object.keys(pkg?.hubble?.frontend ?? {});
  const pages = (pkg?.hubble?.assets ?? []).filter((file) => /\.html$/iu.test(file));
  if (frontend.length === 0 && pages.length === 0) return [];
  const required = (manifest?.host?.requiredFeatures ?? []).includes(PAGE_KIT_FEATURE);
  const marks = new Set(PAGE_KIT_MARKS);
  const earlier = new Set(PAGE_KIT_EARLIER_MARKS);
  const relative = (file) => path.relative(root, file).split(path.sep).join("/");
  const findings = [];
  const add = (code, level, file, line, message) => {
    findings.push({
      code,
      level,
      file,
      ...(line ? { line } : {}),
      message: `${file}${line ? `:${line}` : ""} ${message} See ${GUIDE}.`,
    });
  };

  const entries = (
    await Promise.all(
      Object.values(pkg?.hubble?.frontend ?? {}).map(async (entry) => {
        const file = path.resolve(root, String(entry));
        return (await stat(file).then((info) => info.isFile(), () => false)) ? [file] : [];
      }),
    )
  ).flat();
  const files = [
    ...(await sourceFiles(path.join(root, "src"))),
    ...(await sourceFiles(path.join(root, "ui"))),
    ...(await importedFromOutside(root, entries)),
  ];
  const sources = [];
  for (const file of files) sources.push({ file, name: relative(file), text: await readFile(file, "utf8") });
  // The ids whose tag in the page's markup carries a sheet, table or own mark: a script that
  // finds such an element by its id and gives it role="grid" has marked it there.
  const markedIds = new Set();
  for (const { file, text } of sources) {
    if (!/\.(?:html|[cm]?[jt]sx)$/u.test(file)) continue;
    for (const [tag] of checkedText(file, text).matchAll(/<[A-Za-z][^<>]*>/gu)) {
      const id = /\sid\s*=\s*\{?\s*(["'])([^"']+)\1/u.exec(tag)?.[2];
      if (id && /\bdata-hubble-(?:sheet|table|own)(?![\w-])/u.test(tag)) markedIds.add(id);
    }
  }

  let usesKit = false;
  let attaches = false;
  const kitOnly = [];
  const keyframes = [];
  const ownAnimations = new Set();

  for (const { file, name, text } of sources) {
    const isCss = file.endsWith(".css");
    const isMarkup = /\.(?:html|[cm]?[jt]sx)$/u.test(file);

    // --- Stylesheets ---------------------------------------------------------------------
    for (const { css, offset } of stylesheetsOf(file, text)) {
      const at = (index) => lineOf(text, offset + index);
      for (const match of css.matchAll(/!important/giu))
        add(
          "kit-important",
          "error",
          name,
          at(match.index),
          "writes !important. Hubble's look wins over it, and it makes your own rules fight each other: remove it.",
        );
      for (const match of css.matchAll(/@layer\b/giu))
        add(
          "kit-layer",
          "error",
          name,
          at(match.index),
          "declares a cascade layer. A page's layers can come to sit under Hubble's: write plain rules.",
        );
      for (const match of css.matchAll(/var\(\s*--hubble-[a-z0-9-]+\s*,/giu))
        add(
          "kit-fallback",
          "warning",
          name,
          at(match.index),
          "gives a Hubble name a fallback. A page that requires the page kit always has the name: write var(--hubble-name).",
        );
      for (const rule of cssRules(css)) {
        const frames = /^@keyframes\s+([\w-]+)$/u.exec(rule.prelude)?.[1];
        if (frames !== undefined) {
          keyframes.push({ name, line: at(rule.offset), frames });
          continue;
        }
        if (rule.prelude.startsWith("@")) continue;
        // A rule that reaches into Hubble's own elements by a class no contract names.
        const named = [
          ...new Set([
            ...Array.from(rule.prelude.matchAll(HUBBLE_CLASS), (match) => `.${match[1]}`),
            ...Array.from(rule.prelude.matchAll(HUBBLE_CLASS_ATTRIBUTE), (match) => match[0].replace(/\s+/gu, " ").replace(/\[ | \]/gu, (edge) => edge.trim())),
          ]),
        ];
        // An error since owner decision 37 (December 13, 2026): no module needs one any more.
        if (named.length)
          add(
            "kit-hubble-class",
            "error",
            name,
            at(rule.offset),
            `selects ${named.join(", ")}, by a class of Hubble's own that no contract names. A rename or a restyle in Hubble changes or breaks this rule without notice: use a mark or a name Hubble publishes, or ask for one.`,
          );
        const selectors = splitTop(rule.prelude, ",");
        const declarations = declarationsOf(rule.body);
        const excepted = selectors.every((selector) =>
          selector.includes(`[${PAGE_KIT_EXCEPTION}`),
        );
        // Look written for a kit piece: Hubble's wins, so the rule does nothing.
        const drawn = selectors.flatMap((selector) => {
          const subject = subjectOf(selector);
          if (subject.includes(`[${PAGE_KIT_EXCEPTION}`)) return [];
          return [
            ...marksIn(subject, marks).filter((mark) => mark !== PAGE_KIT_EXCEPTION),
            ...childPieces(selector, subject),
          ];
        });
        // A property is the page's where it is placement for every piece, or where every piece the
        // rule draws gives it to the page (the overflow and heights of a sheet's scroller).
        const look = declarations
          .map(({ property }) => property)
          .filter(
            (property) =>
              !property.startsWith("--") &&
              !PAGE_KIT_PLACEMENT.test(property) &&
              !drawn.every((piece) => PAGE_KIT_MARK_PLACEMENT[piece]?.includes(property.toLowerCase())),
          );
        if (drawn.length && look.length)
          add(
            "kit-undeclared-override",
            "error",
            name,
            at(rule.offset),
            `sets ${[...new Set(look)].join(", ")} on ${[...new Set(drawn)].join(", ")}, which Hubble draws. Hubble's look wins, so the rule does nothing: delete it, and keep only placement (margin, position, order, flex, grid-area, width). If this one element must look different, put ${PAGE_KIT_EXCEPTION}="<reason>" on it and select it with [${PAGE_KIT_EXCEPTION}].`,
          );
        // Motion of the page's own: only for a declared exception.
        const moving = declarations.filter(({ property, value }) =>
          /^(?:transition|animation)(?:-.+)?$/u.test(property) && !/^(?:none|0s|initial|unset)$/u.test(value),
        );
        if (moving.length && !excepted)
          add(
            "kit-motion",
            "error",
            name,
            at(rule.offset),
            `writes ${[...new Set(moving.map(({ property }) => property))].join(", ")} of its own. Hubble moves its pieces itself. Motion of your own is only for an element with ${PAGE_KIT_EXCEPTION}, with a duration from the motion names.`,
          );
        if (excepted)
          for (const { property, value } of declarations)
            if (/^animation(?:-name)?$/u.test(property))
              for (const used of animationNames(value)) ownAnimations.add(used);
      }
    }
    // Each group's own checks, on the whole text of each file a check names. One finding a
    // check and file: the first place it matches.
    const extension = path.extname(file).slice(1);
    const checked = checkedText(file, text);
    for (const check of PAGE_KIT_GROUP_CHECKS) {
      if (!check.files.split("|").includes(extension)) continue;
      const pattern = new RegExp(check.pattern, "gu");
      // A check about the whole project reads this file, every other one, and this one again,
      // so what it looks for may stand before or after the place it matches.
      const read =
        check.scope === "project"
          ? [
              checked,
              ...sources.filter((other) => other.file !== file).map((other) => other.text),
              checked,
            ].join("\n")
          : checked;
      // The first match in this file that is not the kit's own markup.
      const prescribed = PRESCRIBED[check.code];
      let match;
      while ((match = pattern.exec(read)) && match.index < checked.length) {
        if (!prescribed?.(read, match.index)) break;
        if (match[0] === "") pattern.lastIndex += 1;
      }
      if (match && match.index < checked.length)
        add(
          check.code,
          check.level,
          name,
          lineOf(checked, match.index),
          `${check.message.replace(/\.$/u, "")}.`,
        );
    }
    if (isCss) {
      if (marksIn(text, marks).some((mark) => !earlier.has(mark))) usesKit = true;
      continue;
    }

    // --- Markup and code -----------------------------------------------------------------
    // A table or grid made in code, which the group check (it reads tags) cannot see: asked the
    // same of the element it makes, at the same level, in the files that check reads.
    const notMarked = PAGE_KIT_GROUP_CHECKS.find((check) => check.code === "kit-sheet-not-marked");
    if (notMarked?.files.split("|").includes(extension)) {
      const lines = new Set();
      for (const offset of unmarkedMadeGrids(checked, markedIds)) {
        const line = lineOf(checked, offset);
        if (lines.has(line)) continue;
        lines.add(line);
        add(
          notMarked.code,
          notMarked.level,
          name,
          line,
          `${notMarked.message.replace(/\.$/u, "")}. This one is made in code (createElement("table"), or role="grid" set on it), and no mark is set on it in this file, nor was it found by its mark or by an id whose tag has one: set the mark on that element (setAttribute, or dataset.hubbleSheet).`,
        );
      }
    }
    const code = text;
    const found = marksIn(code, marks);
    if (found.length) usesKit = true;
    for (const mark of found)
      if (!earlier.has(mark)) kitOnly.push({ name, what: mark, line: lineOf(code, code.indexOf(mark)) });
    if (code.includes(KIT_ENTRY))
      kitOnly.push({ name, what: KIT_ENTRY, line: lineOf(code, code.indexOf(KIT_ENTRY)) });
    if (/\battachPage\s*\(/u.test(code)) attaches = true;
    if (PAGE_KIT_MOUNTS.some((mount) => new RegExp(`\\b${mount}\\s*\\(`, "u").test(code))) usesKit = true;

    if (!file.endsWith(".html"))
      for (const match of code.matchAll(/!important/giu))
        add(
          "kit-important",
          "error",
          name,
          lineOf(code, match.index),
          "writes !important from code. Hubble's look wins over it: remove it.",
        );
    for (const match of code.matchAll(/\bstyle\s*=\s*(["'])(?:(?!\1)[^])*?!important(?:(?!\1)[^])*?\1/giu))
      if (file.endsWith(".html"))
        add(
          "kit-important",
          "error",
          name,
          lineOf(code, match.index),
          "writes !important in a style attribute. Hubble's look wins over it: remove it.",
        );
    for (const match of code.matchAll(/setProperty\s*\([^)]*,\s*["']important["']\s*\)/gu))
      add(
        "kit-important",
        "error",
        name,
        lineOf(code, match.index),
        "sets a style as important from code. Hubble's look wins over it: remove the third argument.",
      );
    for (const match of code.matchAll(/\bhubbleDrawsButtons\s*\(/gu))
      add(
        "kit-fallback",
        "warning",
        name,
        lineOf(code, match.index),
        "asks whether Hubble draws buttons. A page that requires the page kit knows it does: remove the check and the fallback it guards.",
      );
    for (const match of code.matchAll(/var\(\s*--hubble-[a-z0-9-]+\s*,/giu))
      add(
        "kit-fallback",
        "warning",
        name,
        lineOf(code, match.index),
        "gives a Hubble name a fallback. A page that requires the page kit always has the name: write var(--hubble-name).",
      );

    // Hubble's own classes, looked up or changed from code.
    if (!file.endsWith(".html")) {
      const seen = new Set();
      for (const match of code.matchAll(HUBBLE_CLASS_IN_CODE)) {
        const used = match[2] ?? match[3] ?? match[4];
        if (seen.has(used)) continue;
        seen.add(used);
        add(
          "kit-hubble-class",
          "error",
          name,
          lineOf(code, match.index),
          `looks for .${used}, a class of Hubble's own that no contract names. A rename in Hubble breaks this without notice: use an SDK call or a mark, or ask for one.`,
        );
      }
    }
    // Input made up in code: Hubble's pieces answer real input, and a made-up gesture, pointer,
    // wheel or key event leans on how Hubble handles it inside.
    if (!file.endsWith(".html") && /\.dispatchEvent\s*\(/u.test(checked)) {
      const made = SYNTHETIC_INPUT.exec(checked);
      if (made)
        add(
          "kit-synthetic-input",
          "warning",
          name,
          lineOf(checked, made.index),
          `dispatches a made-up ${made[1] ? `${made[1]}Event` : `${made[3]} event`}. Hubble's pieces answer real input: a made-up event depends on how Hubble handles it inside and breaks without notice. Use an SDK call, or ask for one.`,
        );
    }
    // A failed state that is in the region while hidden still dims it: Hubble draws a region's
    // content at the stale strength under any failed state it holds.
    if (isMarkup)
      for (const match of code.matchAll(HIDDEN_FAILED_STATE))
        add(
          "kit-failed-hidden",
          "error",
          name,
          lineOf(code, match.index),
          "writes a failed state with hidden. Hubble dims a region's content under any failed state the region holds, hidden or not, so the healthy page is drawn dim. Put the failed state in the page only while there is a failure (from a <template>, or made in code), and take it out when the failure clears.",
        );

    // The declared exception: listed every time, and never without its reason.
    const exception = new RegExp(
      `(\\[)?${PAGE_KIT_EXCEPTION}(?:(\\s*=\\s*)(?:"([^"]*)"|'([^']*)'|(\\{))|["']\\s*,\\s*(?:"([^"]*)"|'([^']*)'))?`,
      "gu",
    );
    for (const match of code.matchAll(exception)) {
      // A selector in code, `[data-hubble-own]`, names the exception and declares none.
      if (match[1]) continue;
      const line = lineOf(code, match.index);
      const computed = match[5] !== undefined;
      const reason = (match[3] ?? match[4] ?? match[6] ?? match[7] ?? "").trim();
      const declared = match[2] !== undefined || match[6] !== undefined || match[7] !== undefined;
      // Bare, it declares an exception only where an attribute can stand: in markup, after a
      // space and before a space or the end of the tag.
      const before = code[match.index - 1] ?? "";
      const after = code[match.index + match[0].length] ?? "";
      if (!declared && !(isMarkup && /\s/u.test(before) && /[\s/>]/u.test(after))) continue;
      if (!computed && !reason)
        add(
          "kit-own-reason",
          "error",
          name,
          line,
          `has ${PAGE_KIT_EXCEPTION} with no reason. Say in words why this element is not Hubble's: ${PAGE_KIT_EXCEPTION}="A still: the picture is the button".`,
        );
      add(
        "kit-own-list",
        "info",
        name,
        line,
        `declares an exception to Hubble's look: ${computed ? "(a reason worked out in code)" : reason ? `"${reason}"` : "(no reason)"}.`,
      );
    }

    // A focusable kit element that a redraw may replace needs a stable identity.
    if (isMarkup)
      for (const match of code.matchAll(/<([a-z][\w-]*)\b([^<>]*)>/giu)) {
        const [, tag, attributes] = match;
        if (!FOCUSABLE.test(tag) && !/\btabindex\s*=/iu.test(attributes)) continue;
        const kit = marksIn(attributes, marks).filter(
          (mark) => mark !== "data-hubble-key" && mark !== PAGE_KIT_EXCEPTION,
        );
        if (kit.length && !/\bdata-hubble-key\b/u.test(attributes))
          add(
            "kit-focus-key",
            "warning",
            name,
            lineOf(code, match.index),
            `has a focusable ${kit[0]} with no data-hubble-key. Without a stable key, focus is lost when the page redraws it: add data-hubble-key="<stable id>".`,
          );
      }
  }

  for (const { name, line, frames } of keyframes)
    if (!ownAnimations.has(frames))
      add(
        "kit-motion",
        "error",
        name,
        line,
        `writes @keyframes ${frames} of its own. Hubble moves its pieces itself. Keyframes of your own are only for an element with ${PAGE_KIT_EXCEPTION}.`,
      );

  // Hubble's stylesheet first, on every page.
  for (const page of pages) {
    const file = path.join(root, page);
    if (!(await exists(file))) continue;
    const html = (await readFile(file, "utf8")).replace(/<!--[\s\S]*?-->/gu, "");
    const theme = html.indexOf(THEME_LINK);
    const own = html.search(/<link\b[^>]*rel\s*=\s*["']?stylesheet|<style\b/iu);
    const first = theme >= 0 ? html.lastIndexOf("<link", theme) : -1;
    if (theme < 0 || (own >= 0 && own < first))
      add(
        "kit-theme-first",
        "error",
        page,
        0,
        `${theme < 0 ? "does not link Hubble's stylesheet" : "links a stylesheet of its own before Hubble's"}. Put <link rel="stylesheet" href="${THEME_LINK}"> before every stylesheet of the page.`,
      );
  }

  if (usesKit && !attaches && sources.some(({ file }) => !file.endsWith(".css")))
    findings.push({
      code: "kit-no-attach",
      level: "warning",
      message: `The page uses Hubble's pieces and never calls attachPage. Call attachPage({ root }) once when the page starts: it keeps focus through a redraw and gives tabs, toolbars and lists their arrow keys. See ${GUIDE}.`,
    });

  if (required) return findings;
  const [first] = kitOnly;
  // An older page that uses nothing of the kit keeps passing, and is told only what no longer
  // works: look it writes for a piece Hubble already draws.
  if (!first)
    return findings
      .filter(({ code }) => code === "kit-undeclared-override")
      .map((finding) => ({ ...finding, level: "warning" }));
  // A page that uses the kit without requiring it: that is the error, and the rest is what
  // requiring it will ask.
  return [
    {
      code: "kit-not-required",
      level: "error",
      file: first.name,
      line: first.line,
      message: `${first.name}:${first.line} uses ${first.what}, which is part of the page kit, and the module does not require it. Add "${PAGE_KIT_FEATURE}" to host.requiredFeatures and set host.minimumVersion to the Hubble that has it. See ${GUIDE}.`,
    },
    ...findings.map((finding) =>
      finding.level === "error" ? { ...finding, level: "warning" } : finding,
    ),
  ];
}

/** The findings that fail a command. */
export const pageKitErrors = (findings) => findings.filter(({ level }) => level === "error");

/** Throws when a finding is an error, with every error in the message. */
export function failOnPageKitErrors(findings, moduleId = "The module") {
  const errors = pageKitErrors(findings);
  if (errors.length === 0) return;
  throw new Error(
    `${moduleId} does not pass the page kit's checks:\n${errors.map((item) => `- [${item.code}] ${item.message}`).join("\n")}`,
  );
}
