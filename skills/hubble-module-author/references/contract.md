# Contract and compatibility

Use the public SDK types (`@hubble/module-sdk` or `sdk/dist/index.d.ts` in the kit). The validator is
authoritative for the supported API schema. Unsupported lifecycle
features belong in a host implementation change, not guessed manifest fields.

- The manifest declares an independent exact module version and configuration
  version. Host package version and module version are separate.
- Standard field types are text, number, boolean, and choice. Dynamic-choice
  identifiers call the instance `choices(provider)` hook and return bounded ID/label pairs.
- In the updated Hubble2 API 1 kit, actions, feedback definitions, and static or
  dynamic choice entries may add `group: 'Transport'`. The host renders labeled
  sections in first-seen order, preserving order within each group. Omit `group`
  for an ungrouped entry. Labels are trimmed, nonempty plain text of at most 160
  characters; nested groups are unsupported. Group labels are presentation only:
  never encode them in IDs, saved field values, feedback keys, or execution logic.
  Regrouping needs no configuration migration. Use a matching updated host/kit;
  older Hubble2 validators reject this optional metadata. Declare the corresponding
  minimum host/features; never put incompatible manifests in the legacy catalog.
- Actions declare their stable ID, fields, timeout, and completion criterion:
  local change, transport submission, response, or observed state confirmation.
  `completionAlternatives` explicitly lists other possible evidence when one saved
  command can perform different operations. CCC, for example, returns local
  persistence, RCP response, or confirmed camera state. Never label an unconfirmed
  camera result as state-confirmed.
- `legacy: true` is reserved for compatibility actions whose original field
  validation is retained in a built-in adapter. Keep those IDs unchanged. New
  actions use descriptor fields and omit `legacy`; they appear in the generic
  Module action editor, including on existing built-in device connections.
- Hubble owns gestures: `press`, `rotate-left`, `rotate-right`, `long-press-1s`,
  `long-press-2s`, and `long-press-3s`. Do not add timing/gesture interpretation
  inside a device driver.
- Each connection instance owns its sockets, timers, subscriptions, and state.
  `start` must not send Take, Record, or another unsolicited control action.
  `dispose` must clean up partial starts and tolerate repeated calls.
- Pass cancellation to the actual transport and waits. Do not retry uncertain
  commands after timeout or reconnect. A timeout means lack of completion evidence,
  not proof that the device did nothing.
- Return exactly one success/failure. A socket write, HTTP response, RCP
  acknowledgment, and observed camera state are different evidence. Log only what
  the code observes, labeling attempts and waits as such. Never infer an unseen
  downstream hop. Keep secrets and raw sensitive payloads out of logs.
- Publish `unavailable` for unknown/stale feedback. Do not turn a disconnected
  device's unknown state into confirmed `inactive`.
- Module code owns UI composition, custom frontends, calculations and device
  behavior. Hubble renders shared controls and persists the user's data. The
  existing page API supplies declarative sections; the required custom frontend
  model uses an isolated container and public scoped bridge, not injection into
  Hubble's privileged renderer. See [the extension model](extension-model.md) for
  current gaps. Do not confuse the current API's limits with the intended ownership
  boundary or claim an unsupported frontend capability is already available.

For edits, capture representative saved settings and action fields before making
changes. Test non-default values, all supported actions, cancellation, failed
startup cleanup, instance independence, and reconnect without control replay.
The supplied simulator is a starting example, not a full conformance certification.

For router work, preserve manual/Automatic Take, dimensions and levels, grouped
selection, locks/salvos where supported, feedback from external changes, and
protocol-specific acknowledgment/readback. For CCC, separately record observed
RCP events and camera state. Do not invent a generic feature set to make drivers
look identical.

The host keys device instances by (workspaceId, connectionId), never connectionId
alone. Workspace capabilities use (workspaceId, capabilityId), where built-in IDs
include `ccc` and `system-actions`. They have portable version selections and
separate local source links; do not invent a physical connection to host them.
The candidate [workspace instance contract](workspace-instances.md) extends this
to unknown packages declaring `instanceScope: 'workspace'`, using their stable
module ID as the scope ID. It provides one instance per module per workspace.
The historical `mock` scope is inert test compatibility only. Never package,
activate or bypass the production prohibition on Mock modules.
Each context supplies scope, settings, publishState, publishFeedback, and log.

A module that runs a stand-in device instead of real equipment (a Simulated
setting, as the routers, Cyanview and FS-HDR have) publishes `simulated: true`
in its state `values`. Hubble then shows **Simulated**, in its own colour, where
it would show Ready, so a simulated connection can't pass for real gear. Hosts
before this ignore the value and show Ready. A simulated device sends nothing on
the network, says so on the module's own page, and is never a test bypass: the
Mock prohibition above still holds.
Feedback with parameters includes `fields` matching its declared descriptor;
the action's feedback rule selects the same ID and values. Invalid or stale
feedback cannot assert a confirmed button state. Host reload clears feedback,
drains bounded work, disposes/exits the old worker, and starts a new generation.
The old package is restored if startup or configuration persistence fails.

A module crash/hang affects its connection. Memory, request count, IPC size,
feedback count and diagnostic queues are bounded. Modules still run with the
service user's operating-system permissions. Never describe them as sandboxed.

Built-in integrations can expose optional `call(method, value, execution)` services
and publish bounded JSON observations with `publishEvent(channel, value)`. Declare
`service.<method>` for every service. `requestHost(method, value, signal)` requires
`host.<method>` and an explicitly supported host capability. Hubble owns generic
storage and the signed native access mechanism. Router selection/Take workflows,
CCC camera decisions and application-specific native profiles belong in packages.
The older `ccc-store`, `router-groups` and `livegrade` services still have legacy
identity/scope restrictions in existing hosts; their availability is a compatibility
fact, not the target ownership architecture. Do not add module-specific behavior
behind these names or claim complete extraction while a package depends on it.
Replace a missing shared operation with an explicitly negotiated generic API.

A host call may call back into the same worker; do not hold a global worker lock
across it. Cancellation does not free an outstanding operation until it settles.
Prepare/migration may not request host services. Mutating host services require an
active action or service call. Background probes are observational only. Native
bridge completion and permission errors remain authoritative.

Compatibility declarations describe the module runtime, not author tooling. New
module source declares `host.minimumVersion` and `host.requiredFeatures` as needed.
Keep permission capabilities separate from required features. API 1 does not impose
an automatic upper app-major limit. Test the oldest declared host and a current
host against representative saved settings/actions. Settings migrations are pure
data transformations; they do not migrate saved action fields or feedback rules.
Retain compatibility handlers where those contracts cannot be migrated.

For sidebar tables and Button Matrix UI parity, use the [native workbook contract](native-workbooks.md). It includes the feature map, schema, formulas, persistence and qualification requirements.

## Requiring a feature, or checking for it

There are two ways to use a host feature.

- **Require it.** List it in `host.requiredFeatures`. Hubble then refuses to install the
  module where the feature is missing: an automatic update skips the release, and choosing
  it by hand fails with "Requires host features: …". Use this when the module cannot work
  without the feature, and for anything the manifest declares, because an older Hubble
  rejects a manifest with a key it does not know (a Matrix field's `readOnly`, for one).
- **Check for it at run time.** With `module-host-features-v1` a running module has
  `context.hostFeatures`, the read-only list of every feature this Hubble advertises. Ask
  with `hostSupports(context, "module-matrix-summary-v1")` and use the feature only when it
  answers yes. The module then installs on any Hubble and uses the feature where it exists.

Prefer checking for anything that only adds information to what the module already does,
such as a lane's state or a mark on a cell. `hostSupports` answers no on a Hubble that hands
a module no list at all, so on an older Hubble the module behaves exactly as its previous
version did. Do not require `module-host-features-v1` itself for this: its absence is the
answer. Never publish a field an older Hubble does not know without one of the two, because
it refuses the whole feedback, not only the new field.

## Features every module starts from

[Host features](host-features.md) lists every feature name, what requiring it gives a
module and the Hubble release that first had it. These are the ones the rest of the
contract rests on:

- `module-settings-v1` is the declared settings every module has, shown and saved in
  Module Connections. With `module-settings-choices-v1` a setting takes its choices from
  the module's `choiceProvider`.
- `module-presentation-v1` makes Hubble's action lists show the manifest's own action
  labels and groups.
- `module-fields-v2` adds conditional fields, multi-choice, objects, arrays, whole-number
  limits and validation messages. A manifest that uses one without requiring the feature
  is rejected when it is inspected.
- `module-saved-actions-v1` is needed to declare `savedActionVersion` with a pure
  `migrateSavedActions`, which upgrades operators' saved actions and feedback when a
  release changes their fields. A failed migration leaves the saved data as it was.
- Host services come in two generations. `host-services-v1` is the first, where a
  service is called by name through `requestHost`. `host-service-registry-v1` is the
  typed, versioned registry, called with `context.services.request(service, version,
request)` and granted per scope. A new module uses the registry. Each reference that
  needs a service names the feature and the capability to declare.

## Save a device-issued pairing key

On Hubble 2.5.0-beta.3 and later, require `module-save-secret-v1`. Hubble draws **Pair**
in Module Connections for a saved, enabled connection. The module owns the handshake.
Name one top-level, optional, always visible secret text setting with an empty default.
Leave out shortcuts, timecode and minimum lengths above zero, so the operator can forget it.

```ts
host: {
  minimumVersion: "2.5.0-beta.3",
  requiredFeatures: ["module-settings-v1", "module-save-secret-v1"],
},
settings: [
  { id: "pairingKey", label: "Pairing key", type: "text", secret: true, required: false, default: "" },
],
pairing: { setting: "pairingKey" },
```

Implement the optional hook on the instance returned by `createInstance(context)`.

```ts
async pair({ signal }) {
  const reply = await device.requestPairing(signal)
  return reply.clientKey
}
```

- Only a press in Module Connections starts the hook. A page, ordinary action, peer,
  startup or reconnect has no way to save a key. Offer `openConnections()` on a page.
- Honor cancellation. Return a single nonblank line up to 16,384 characters within
  90 seconds. Throw on refusal. Keep the key and raw handshake out of logging, state,
  events, pages, documents, clipboard and local files. Never include them in errors.
- Hubble validates and saves the result after the hook completes. Only a successful
  save shows the new pairing. Read `context.settings.pairingKey` on the next start.
  Never automatically pair when it is absent. **Pair again** replaces the saved key
  on success. **Forget pairing** clears the saved value locally. A device may still
  need a separate revocation step.
- A key is a normal workspace secret setting. Full configuration exports contain it
  in plain text. Keep exports private.

## Feedback editor ownership

Module descriptors own their Matrix forms and feedback rules through
[the Matrix API](matrix.md). Hubble owns generic rendering and animation.
Tally Feedback declares each row's active/off colours, feedback enablement and
glow; Follow, Unfollow and Toggle are immediate choices. Preserve old source
strings through the module's codec and compatibility declarations. Do not move
row preferences to column-wide defaults without a product decision. The module
owns protocol interpretation, following state and peer actions. No Tally UI
change using these APIs requires rebuilding the host.
