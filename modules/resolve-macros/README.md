# Resolve

Resolve is a Hubble workspace module for building named, ordered DaVinci Resolve macros and assigning them to buttons. It runs on the Mac hosting the Hubble service. Resolve Remote Batch can be installed alongside it.

## Install and bind a button

1. On the service Mac, open DaVinci Resolve Studio. Under **Preferences → System → General**, set **External scripting using** to **Local**. Open the project and timeline you want to control.
2. To update an enabled copy, unzip the release and run **Install-Resolve.command** on the service Mac with your workspace active. For a first installation, choose **Add module → Import a module file** in Hubble, select **lightlab-resolve-1.2.15.hubble-module**, then enable **Resolve** for your workspace.
3. Open **Resolve** in Hubble. The lamp at the top right shows the project, timeline and playhead clip, and updates by itself.
4. Press **+** beside **Macros**, type a name, and choose **Add step**. Every edit is saved as you make it; **Saved** beside the name says so.
5. In the Button Matrix, add a **Resolve** action column and choose the macro in a button's row. A binding stores the macro's permanent ID, so it follows renames.
6. Press the button, or **Run** on the page.

From 1.2.15 the module requires Hubble 2.4.0-beta.14 or newer, with the page kit (`module-page-kit-v1`); an older Hubble refuses 1.2.15 and keeps the version before. It needs Resolve Studio 21.1 or later at its standard macOS location.

Hubble draws every general piece of the page: the header and its status, the view tabs, buttons and
their busy spinner, fields, the search box, the macro and album lists, the stills table, tags,
check circles, menus, the Details popover, toasts and the empty, loading and failed states. The
page's stylesheet places them. The page draws only the handle and the line used to drag a step,
which Hubble has no piece for. A pan on the macro list, the stills or the editor stops at its end
instead of carrying on into HubDash round the page: Hubble holds every pan at the root of a page
that fills the window, and the lists hold one in the way they scroll.

`RESOLVE_RENDERER_ASSETS=<Hubble's renderer assets> RESOLVE_PREVIEW_PORT=<free port> node tools/preview.mjs`
opens the built page outside Hubble on a made-up project. It contacts neither Resolve nor the helper.
It tells the page it fills the window, as HubDash does; add `?layout=sections` to see it as a section.

## The page

- **Macros** on the left: search, add, and a dot showing how each macro's last run went. **⋯** beside the name has Rename, Duplicate and Remove.
- **Steps** open in place, and any number can be open at once; each macro remembers which of its steps were open. **⋯** has Expand all steps and Collapse all steps. Drag a step by its grip (or press ⌥↑ / ⌥↓ on its row) to reorder; the row has Duplicate and Remove, and a removed step can be put back with **Undo** (or ⌘Z) while Hubble's message shows. A step that is missing something says what, in amber, and the macro won't run until it is filled in.
- The bottom line is the last run. A run that stops marks the step it stopped at with the reason. **Details** lists what was done; a paused run has **Continue** and **Cancel run** there and in the bottom line.
- **Stills** lists the project's Gallery and PowerGrade albums and their stills.

## Steps

| Step | What it does |
| --- | --- |
| Switch node | Turns a named node **On**, **Off** or **Toggle**. |
| Apply LUT to node | Puts a LUT on a named node. |
| Replace graph from still | Replaces a whole node layer with a still's grade. |
| Assign clips to group | Moves the playhead clip, the selected clips, clips by name or a video track into a color group. |
| Change settings | Changes resolution, color science, timeline and output color space, and any other project or timeline setting, in one step. |

### Node layer

Pick the **Node** by name; the list shows every labelled node on every layer the playhead clip passes through. **Node layer** starts on **Auto**: each time the macro runs, Hubble finds the one layer that holds that node — Group pre-clip, any layer of the clip's node stack, Group post-clip or Timeline — so the same button works on a clip where the node sits on a different layer. Under it the page says where the node is right now.

Choose a layer yourself to override Auto. A run on Auto stops, and says so, when the name is on more than one layer or on none. Clip layers are shown by the names Resolve's Color page gives them (for example **Clip · IDT**), or as **Clip · Layer 2** when the Color page isn't showing. **Replace graph from still** has no Auto, because there is no node to look for.

**Add node with LUT** and **Copy still to one node** are no longer in Add step. Each has to work Resolve's Color page on screen, since Resolve's API cannot add or label a node, or copy one node out of a still. Every step Add step offers now runs through the API alone. A macro saved with either step still opens, edits and runs.

### Change settings

Choose what the step changes: the **Active timeline**, a **Named timeline** or the **Project**. Resolution, Color science, Timeline color space and Output color space are always listed and start on **Don't change**. **Add setting** brings in any other setting (color management, tone and gamut mapping, HDR, ACES); **×** takes it out again. **Read from Resolve** fills every row with what Resolve has now. **Back to project settings** makes the step return a timeline to the project's settings.

Resolve only takes some settings under some color science: tone mapping and working luminance need DaVinci YRGB Color Managed, the ACES settings need ACES, and under ACES the timeline and output color space are not used. The step goes by its own Color science row, or by what Resolve has when that row is on Don't change. **Add setting** offers only what Resolve will take and says how many it left out; a row already in the step that Resolve won't take is marked, the step shows why in amber, and a run stops before changing anything. Which color science takes which setting was measured on Resolve 21.1.1 and is listed as `modes` in `helpers/catalog.json`.

Settings are written in this order: resolution, color science, added settings in the order listed, then color spaces. Macros saved with the four older steps (Change resolution, Set color space and gamma, Change color setting, Use project settings on timeline) keep running and open as Change settings.

### Resolve Button Matrix column

The **Macro** list offers only the macros saved on the Resolve page. A row with no macro chosen is not flagged, and pressing it runs nothing.

A key whose macro has **Switch node** steps shows the node as Resolve has it, as **On** or **Off**. It is On while the node is in the state its step sets: on for **On** and **Toggle** steps, off for **Off** steps. So a Toggle key is On while its node is on and Off while it is off, and of a pair of On and Off keys for one node, the one whose state is in force is On. With several Switch node steps the key is On only when every node is in its step's state, and when two steps switch the same node the last one decides. Other steps in the macro don't count. The cell keeps the macro's name.

On lights the key's background green and Off lights it red, so an Off key never looks like one with nothing to show. To change either look, open the key's **Feedback** cell in the Button Matrix: On and Off are listed together under **Node**, and each can be given another colour or part, made to blink, or switched off. A key Hubble can't read lights neither, and stays dark. Only rows with a macro have On and Off, so putting a look on every key changes just those. Clip layer keys keep their own look.

A press shows its new state on the key at once, before Resolve has answered, and on every other key that shows the same node. Resolve's own readback then confirms it, or corrects it when the node had been switched by hand since it was last read. If the run fails or is refused, the keys go back to what was last read and the press reports the failure. Hubble reads the nodes every 1.5 seconds while such a key is in the Button Matrix, and straight after every press, finding each node the way a run does; the reading changes nothing in Resolve. The key shows unavailable while Resolve, its project or timeline, or the node can't be read, for example when no layer of the playhead clip has the node, or while a run of that macro is paused. A macro with no Switch node step lights after a run that completed, as before.

Resolve 21.2 and later report the node as it is, including a switch made by hand in Resolve. Resolve 21.1.x can switch a node but not read it, so there the key shows the state Hubble last switched the node to, and is unavailable until Hubble has switched it once. A switch made by hand in 21.1.x doesn't show, and the next Toggle press still goes by what Hubble set.

Before 1.2.10 the list also offered **Clip - IDT** and **Clip - ADJ**, which show that clip layer on Resolve's Color page. A button saved with one of them still does that and lights while the layer is showing. It needs Accessibility allowed for Hubble on the service Mac and the Color page's Nodes panel open.

## Run behavior

- Resolve 21.2 supplies the node’s actual enabled state, including manual changes. On 21.1.x the module follows Node Switch’s convention. The first toggle requests Off and future presses invert the last successfully requested state. An explicit On or Off, or **Apply LUT to node** with Node on, synchronizes that history. History is scoped to the actual graph and labelled node.
- An active timeline override first enables its **custom settings**. Project defaults affect timelines that inherit them. Resolve’s active color mode determines which settings it accepts. Use separate ordered steps for prerequisites such as custom RCM or separate gamut and gamma. The module reads settings back and attempts to restore a partially accepted settings step.
- Group graph edits affect all clips in that color group. The Timeline graph applies across that timeline. Named group and Timeline API actions can run with the playhead over a gap. Clip actions require a video clip.
- Only **Replace graph from still** calls Resolve’s graph replacement API. The single-node operation uses the source node and the destination shown in the editor. Resolve’s Node tab in the floating graph can restrict copied attributes. Use the Clip tab for the normal full-node drag, or select the desired attributes in Node mode.
- **Try visible Color page, then guide me** uses macOS Accessibility and Screen Recording on the service Mac. Use an English Color page with the Gallery on the left and Node Editor on the right. Keep the source still visible, with its label shown, and keep the destination node visible. The macro verifies the graph-level selector and the destination label and number. A named group must belong to the current clip for the visible gesture. Clip stacks with multiple layers use guided editing for these two operations.
- **Pause for my Color page edit** lets you make the specific gesture in Resolve. When automatic targeting cannot identify a control, the macro gives the exact manual edit in Hubble. For an added node, **Continue** verifies its label before assigning the LUT. For a single-node copy, you confirm that you made the edit. Closing the editor or pressing the assigned button again retains the checkpoint. **Cancel run**, in the bottom line beside Continue and in Details, drops it in one press.
- A macro stops at the first failed step. An interrupted run stays available for inspection. A visible drag records that the gesture was sent. Resolve does not expose a complete per-node grade checksum for verifying every grading attribute.

## Build from source

In this repository, with Node 22.22.2 and pnpm 11.0.8:

```sh
pnpm install --frozen-lockfile
pnpm build
node scripts/modules.mjs package resolve-macros
```

That builds the module, runs its tests and writes `artifacts/lightlab-resolve-<version>.hubble-module`. The helper's own tests run against a stand-in for Resolve with `pnpm --filter @hubble-module/lightlab-resolve test:resolve` (Python 3).

To rebuild the native helper after editing its Swift source, run `sh tools/build-native.sh` on macOS with Xcode installed, then rebuild the module. The Node and Python helper dependencies used at run time are bundled by Hubble and Resolve respectively.

On Resolve 21.1.x a toggle follows the Node Switch convention described under Run behavior. Blackmagic ships its API reference and typed signatures in the Resolve **Developer/Scripting** folder. The versioned Graph reference describes node-state reads, LUT paths, and the graph replacement behavior. [Resolve 21.2 Graph reference](https://wheheohu.github.io/bmd_doc/ResolveAPI/resolve_api/Graph)
