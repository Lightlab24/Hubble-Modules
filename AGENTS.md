# Hubble Modules agent instructions

Codex and Claude both work from this file.

## Running tests

Several agents often work on the same Mac at once. `node --test` starts nearly one test file per
core, and some files start their own browser, so one uncapped run can take the whole machine.

- **Run only the test files your change affects.** Run a module's whole suite once, before handoff.
- **Always cap `node --test`.** From the module's folder:
  `node --import tsx --test --test-concurrency=4 test/<name>.test.ts`
- **Run one test command at a time.** Wait for it to finish before you start the next. Don't split a
  suite into parts that run together, and don't start a second run in the background. This holds
  even when you are told to make slow commands finish sooner.
- **Don't raise the caps** in `vitest.config.ts`, `package.json` or `hubble-module test` to save time.
- **Stop what you started.** If you cancel a run, check that its test and browser processes ended.

Use Node 22.22.2, the version in `package.json`.
