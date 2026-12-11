# Dialogs and alerts

A module's backend can ask the operator for a value in a HubDash dialog, and can tell
the operator something while HubDash is in the background. Both go through
`context.publishEvent(channel, value)`. Neither needs a page.

`publishEvent` is optional on the context, so call it as `context.publishEvent?.(…)`.

On a page the module draws, a failure, an Undo and a question before a destructive command
are Hubble's toast and confirmation instead:
[Toasts and confirmations](page-kit-toast.md).

## Ask the operator for values

Use this when a button press needs a number the operator types, such as a white balance
in kelvin. Require `module-prompt-v1` and publish a prompt on `MODULE_PROMPT_CHANNEL`
(`host.prompt.v1`):

```ts
import {
  MODULE_PROMPT_CHANNEL,
  type ModulePromptInput,
} from "@hubble/module-sdk";

const prompt: ModulePromptInput = {
  key: "white-balance",
  title: "White Balance",
  description: "Camera 3",
  icon: "thermometer",
  fields: [
    {
      id: "kelvin",
      label: "Kelvin",
      type: "number",
      default: 5600,
      min: 2000,
      max: 15000,
      unit: "K",
    },
  ],
  submitLabel: "Send",
  answer: { actionId: "set-white-balance", fields: { camera: 3 } },
};
context.publishEvent?.(MODULE_PROMPT_CHANNEL, prompt);
```

Hubble brings HubDash to the front with the dialog. On the submit button it runs the
`answer` action with the typed values added to its fields under `prompt`, so the handler
reads `fields.prompt.kelvin`. Check them with `checkModulePromptValues(prompt.fields,
fields.prompt)`, which returns the values or a message in the operator's words.

- One dialog is open per `key` and module. Publishing the same key again brings the same
  dialog forward and keeps what the operator typed.
- Fields are numbers: one to four of them, each with `min` and `max`. `integer` is true
  unless you say otherwise. `optional: true` lets a field stay empty, and an empty one is
  left out of the values. `unit` shows after the field and `hint` beside it.
- `table` adds a small read-only table, up to 6 columns and 64 rows, for context such as
  the cameras the value will go to. `notes` adds up to four lines of text.
- `icon` is `thermometer`, `sliders`, `camera` or `gauge`.
- The dialog closes by itself after `expiresInMs`, two minutes unless set, from five
  seconds to ten minutes.
- Name the dialog and its button in the operator's words, with no trailing "…".

To refresh a dialog that is already open, for example when the list of cameras in its
table changes, require `module-prompt-update-v1` and publish the same prompt with
`update: true`. It keeps what the operator typed and never reopens a dialog that has
closed.

The dialog answers with an action, so the action needs the same care as any other: say
what completed, time out, and send nothing if the values are no longer valid.

## Tell the operator something

Publish on the channel `host.alert.v1` to have Hubble show a macOS notification, bounce
the Dock icon, or both:

```ts
context.publishEvent?.("host.alert.v1", {
  key: `${device.id}:lost`,
  title: "Camera 3 stopped answering",
  body: "No reply for 10 seconds.",
  severity: "critical",
  notification: true,
  dockBounce: false,
});
```

- `severity` is `critical` or `info`. `title` is at most 120 characters and `body` 400.
- `notification` and `dockBounce` say how to alert. They need `host-alert-choices-v1`;
  left out, both are on. A critical bounce repeats until HubDash is clicked, which is too
  much for a device that drops in and out.
- Hubble raises no alerts of its own. The module decides when to alert, and gives the
  operator the switches that turn its alerts on and off.
- Publish when something changes, never on every pass. Hubble drops a repeat of the same
  `key` within ten seconds and more than 30 alerts from one Hubble in a minute. Give
  each device and kind of event its own key.
- Keep passwords, addresses the operator has not chosen to show and device payloads out
  of the title and body.

The Ping module in Hubble-Modules alerts this way, with switches on its page for each
kind of alert.
