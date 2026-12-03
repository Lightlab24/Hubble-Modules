import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { brokenLinks, markdownUnder } from "../scripts/markdown-links.mjs";

const root = path.resolve(import.meta.dirname, "..");

test("every relative link in the guides, skill and examples leads somewhere", async () => {
  const files = [
    path.join(root, "README.md"),
    path.join(root, "CONTRIBUTING.md"),
    ...(await markdownUnder(path.join(root, "docs"))),
    ...(await markdownUnder(path.join(root, "skills"))),
    ...(await markdownUnder(path.join(root, "examples"))),
    ...(await markdownUnder(path.join(root, "templates"))),
    ...(await markdownUnder(path.join(root, ".github"))),
  ];
  const broken = {};
  for (const file of files) {
    const links = await brokenLinks(file);
    if (links.length > 0) broken[path.relative(root, file)] = links;
  }
  assert.deepEqual(broken, {});
});
