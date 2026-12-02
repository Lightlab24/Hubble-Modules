# Build a Hubble module: start here

This page is for anyone outside the Hubble team who wants to connect a new device to
Hubble. You don't need Hubble's source code or a Hubble build of your own.

## What you need

- **A Mac with Hubble.** Download the newest release from
  [Hubble-Releases](https://github.com/Lightlab24/Hubble-Releases/releases/latest).
- **Node.js 22 or newer.** Check with `node --version`.
- **The developer kit.** In HubDash open **Module Connections**, choose **Build a
  module** under the list of modules, then **Download developer kit**. That is the kit
  made for the Hubble you are running, and the same pane has the lines below with your
  Hubble's address already in them. On an older Hubble the button is under **Add
  module** > **Build your own module**. The same kits are on the
  [developer kit releases](https://github.com/Lightlab24/Hubble-Modules/releases?q=developer-kit)
  page as `hubble-module-developer-kit-<version>.tar.gz`.
- **Your device's control documentation**, and the device or a simulator of it to test
  against.

## 1. Unpack the kit

```sh
tar -xzf hubble-module-developer-kit-*.tar.gz
cd hubble-module-developer-kit
```

Run the commands below from this folder. Nothing else needs installing.
`node ./module-tool.mjs help` lists every command.

## 2. Create, build and test your module

```sh
node ./module-tool.mjs create ../my-device my-device
node ./module-tool.mjs build ../my-device
node ./module-tool.mjs test ../my-device
node ./module-tool.mjs validate ../my-device
```

`create` makes a working starter module beside the kit folder, so replacing the kit
later leaves your module alone. The module ID is lowercase words joined by hyphens.
The starter has a simulated device in place of a real one. Change it into yours:

| File                  | What it holds                                              |
| --------------------- | ---------------------------------------------------------- |
| `package.json`        | The module's ID, the name operators see, and its version   |
| `src/config.ts`       | Its settings, such as the device's address                 |
| `src/actions.ts`      | The actions operators put on buttons                       |
| `src/feedback.ts`     | The states it reports back, which light buttons            |
| `src/instance.ts`     | How it connects to the device and runs each action         |
| `src/manifest.ts`     | Which Hubble it needs, and what it declares                |
| `test/module.test.ts` | Tests against the simulated device                         |

Build and test again after each change. `validate` also lists warnings: things that
work but should change before you send the module in.

The starter has no page of its own, and most modules need none. When yours does, the
kit's `README.md` says which kind to use, and the `examples/` folder has a working
module for each: a page Hubble draws, a page in Hubble's layout, Button Matrix
feedback, spreadsheets, sliders and more. Copy from them freely.

## 3. Try it in Hubble

```sh
node ./module-tool.mjs load ../my-device --url http://127.0.0.1:42838
```

Use the address HubDash shows. `load` builds the module and puts it in that Hubble:

1. The first time, it lands in Hubble's list. In HubDash, open **Module Connections**,
   choose **Add module**, pick your module, fill in its settings and save. A module
   with no device connection skips this: `load` adds it for you.
2. Use its actions on the Button Matrix.
3. After each change, run `load` again. It reloads the module from your folder.

Load only into a Hubble you mean to. It restarts your module there, so not on a Hubble
that is running a show.

To hand a build to someone else instead, `node ./module-tool.mjs pack ../my-device`
writes `my-device-1.0.0.hubble-module`, which they import from **Add module** >
**Import a module file**. A packed file is never overwritten: raise `version` in
`package.json` before you pack a change.

### Let Claude or Codex do steps 2 to 4

```sh
node ./module-tool.mjs connect claude --url http://127.0.0.1:42838
node ./module-tool.mjs connect codex --url http://127.0.0.1:42838
```

Either gives that tool the kit's connector and the skill that teaches it Hubble's module
rules. Start a new session and ask for something like "Build a Hubble module for my
device", pointing it at your device's documentation. It creates, checks, loads and
reloads the module, and prepares the submission when you ask. `connect` with no name
shows the line to add in Claude Desktop, Cursor and other tools.

## 4. Send it in for testing

The quickest way:

```sh
node ./module-tool.mjs submit ../my-device --open
```

It builds, tests and packs the module, opens the GitHub submission form with what it
knows already filled in, and shows the file in Finder. Drag the file into the form,
finish the two descriptions and press Submit. Nothing is posted before that.

Or pick one of these:

- **Send the file.** Give your `.hubble-module` file to your Hubble contact. They check
  it with `node ./module-tool.mjs inspect <file>`, which doesn't run any of its code,
  then import it as in step 3.
- **Open a submission on GitHub.**
  [Start a Module submission](https://github.com/Lightlab24/Hubble-Modules/issues/new?template=module-submission.yml),
  describe the device and what your module does, and drag in your `.hubble-module` file
  zipped (GitHub only accepts certain file types; whoever tests it unzips it first).
  Add your source repository and exact commit if you have one: an official release
  needs it.
- **Open a pull request** that adds your project as `submissions/<module-id>/`.
  GitHub builds and tests it automatically.

## Before you send it

- `build`, `test` and `validate` all pass, and `validate` lists no warnings you have
  not looked at.
- It holds no passwords, keys, real show files or private device logs.
- It sends nothing to the device when it starts or reconnects, only when an operator
  runs an action.
- Its tests use a simulator. Nothing in them needs real equipment or a login.
- Action, feedback and setting IDs stay the same from one version to the next, because
  operators' saved buttons refer to them.
- It says which license it is under, and keeps the license notices of anything it
  includes.

[CONTRIBUTING.md](https://github.com/Lightlab24/Hubble-Modules/blob/main/CONTRIBUTING.md)
has the full review list, and the
[developer guide](developer-kit.md) covers every feature.

## When something goes wrong

If a kit command fails in a way you cannot fix, or Hubble treats a valid module wrongly,
run this and paste what it prints into a
[Developer kit or API problem](https://github.com/Lightlab24/Hubble-Modules/issues/new?template=developer-kit-problem.yml)
issue:

```sh
node ./module-tool.mjs report ../my-device --url http://127.0.0.1:42838
```

Leave `--url` off when Hubble is not running. If the API has no way to do what your
module needs, open an
[API request](https://github.com/Lightlab24/Hubble-Modules/issues/new?template=api-request.yml)
instead of drawing your own version of a Hubble control.

## What happens next

The Hubble team reviews the exact file you sent and tests it. Being reviewed doesn't
publish it: adding a module to Hubble's official catalog is a separate, signed step that
the Hubble team takes.
