import assert from "node:assert/strict";
import test from "node:test";
import { moduleRequest, runServiceTool } from "../src/service-client.mjs";

test("requires an explicit target instead of silently choosing Hubble2 or production", async () => {
  await assert.rejects(
    moduleRequest({ operation: "describe" }),
    /explicit Hubble service origin/,
  );
  await assert.rejects(
    runServiceTool(["describe"]),
    /explicit Hubble service origin/,
  );
});

test("rejects a credential-bearing or non-origin target before opening a session", async () => {
  for (const url of [
    "http://user:secret@127.0.0.1:42838",
    "http://127.0.0.1:42838/path",
  ])
    await assert.rejects(
      moduleRequest({ operation: "describe" }, { url }),
      /without credentials or a path/,
    );
  await assert.rejects(
    moduleRequest({ operation: "describe" }, { url: "file:///tmp/service" }),
    /must start with http:\/\/ or https:\/\//,
  );
});

test("says what is wrong with an address instead of failing bare", async () => {
  await assert.rejects(
    moduleRequest({ operation: "describe" }, { url: "127.0.0.1:42838" }),
    /is not a web address\. Give the Hubble service origin, such as http:/,
  );
  // Port 9 is refused by Node before anything is sent.
  await assert.rejects(
    moduleRequest({ operation: "describe" }, { url: "http://127.0.0.1:9" }),
    /Could not reach Hubble at http:\/\/127\.0\.0\.1:9 \(.+\)\. Check that Hubble is running/,
  );
  await assert.rejects(
    runServiceTool(["--url"]),
    /--url needs a value after it/,
  );
});

test("help lists every operation, including the ones the old usage left out", async () => {
  for (const args of [[], ["help"], ["--url", "http://127.0.0.1:42838", "--help"]]) {
    const result = await runServiceTool(args);
    assert.equal(result.status, "help");
    for (const operation of ["describe", "import", "link", "reload", "cleanup", "host-open-folder", "request"])
      assert.match(result.text, new RegExp(`\\b${operation}\\b`));
  }
  await assert.rejects(
    runServiceTool(["--url", "http://127.0.0.1:42838", "frobnicate"]),
    /Hubble service client/,
  );
});
