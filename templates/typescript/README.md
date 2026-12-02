# Your module

This is a working Hubble module with a simulated device in place of a real one. Change
it into yours.

## Build and try it

Run the developer kit's tool on this folder. Nothing needs installing.

```sh
node <kit>/module-tool.mjs build .
node <kit>/module-tool.mjs test .
node <kit>/module-tool.mjs validate .
node <kit>/module-tool.mjs pack .
```

`pack` writes `<module-id>-<version>.hubble-module`. Import it in HubDash from
**Module Connections** > **Add module** > **Import a module file**, then add the module
from the list. A packed file is never overwritten: raise `version` in `package.json`
before you build and pack a change, so you can tell the builds apart.

For quicker turnaround, link this folder on the module's **Advanced** tab in Module
Connections and press **Reload module** after each build.

## What to change

| File                  | What it holds                                              |
| --------------------- | ---------------------------------------------------------- |
| `package.json`        | The module's ID, the name operators see, and its version   |
| `src/config.ts`       | Its settings, such as the device's address                 |
| `src/actions.ts`      | The actions operators put on buttons                       |
| `src/feedback.ts`     | The states it reports back, which light buttons            |
| `src/instance.ts`     | How it connects to the device and runs each action         |
| `src/manifest.ts`     | Which Hubble it needs, and what it declares                |
| `test/module.test.ts` | Tests against the simulated device                         |

Edit `src/`, never the generated `dist/`. Keep protocol framing and transport in files
of their own when you replace the simulator. `build` runs your source; `validate`,
`pack` and `inspect` only read what was built.

## Rules that keep operators' buttons working

- Keep action, feedback, setting and field IDs, and what they mean, from one version to
  the next. `migrateConfig` migrates settings only.
- Send nothing to the device when the module starts or reconnects. Act when an
  operator runs an action.
- Test against a simulator. No test may need real equipment, a login or the network.

The kit's `README.md` says what to read for a page, Button Matrix columns and
everything else, and its `examples/` folder has a working module for each.

## Editor types

`npm install` here is optional. It gives an editor the SDK's types and lets
`npm run typecheck` run. The kit's own commands do not use what it installs.
