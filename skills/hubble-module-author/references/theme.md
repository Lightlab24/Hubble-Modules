# Hubble's look on a page a module draws

A page a module draws itself must look like part of Hubble, and must keep looking like it
when Hubble's look changes. Hubble hands every module page its colours, text sizes,
control sizes and corners by name. Use the names. Never copy a value out of Hubble, and
never write a second copy of Hubble's colour list into a module.

Hubble serves the stylesheet from `module-theme-v1` on. Link it before the page's own:

```html
<link rel="stylesheet" href="/api/module-controls/theme-v1.css" />
<link rel="stylesheet" href="./app.css" />
```

The page's frame may load it: it is served from the same place as the control bundles.

Give every name a fallback, `var(--hubble-sheet, #111)`, and the page still draws on a
Hubble that does not serve the stylesheet yet. A page written that way needs no entry in
`requires`. A page that cannot work without the names declares `module-theme-v1` there.

## The names

| Name                                             | Use it for                                        |
| ------------------------------------------------ | ------------------------------------------------- |
| `--hubble-sheet`                                 | The page and the sheet behind the rows            |
| `--hubble-bar`                                   | Header, toolbar and footer strips                 |
| `--hubble-raised`                                | Menus, floating lists, pills, raised panels       |
| `--hubble-hover`, `--hubble-selected`            | A row or button under the pointer, and the chosen |
| `--hubble-line-soft`, `--hubble-line`            | Lines between strips                              |
| `--hubble-line-strong`                           | A control's own border                            |
| `--hubble-sheet-header`, `--hubble-sheet-line`   | A sheet's heading row and grid lines              |
| `--hubble-text`, `--hubble-text-strong`          | Body text, and headings or values that must stand |
| `--hubble-text-secondary`                        | Labels and quiet text                             |
| `--hubble-text-disabled`                         | Text that cannot be used                          |
| `--hubble-focus`                                 | The keyboard focus outline                        |
| `--hubble-on`, `--hubble-ring`                   | A true mark, and the ring of a false one          |
| `--hubble-font`                                  | Every piece of text                               |
| `--hubble-text-size`, `--hubble-text-size-small` | Body text (13 px) and labels (12 px)              |
| `--hubble-control-text-size`                     | Text inside toolbar controls (11 px)              |
| `--hubble-control-height`                        | Toolbar buttons, filters, sheet tools (26 px)     |
| `--hubble-control-height-row`                    | Header actions and tabs (30 px)                   |
| `--hubble-control-height-field`                  | Settings boxes and the main button (34 px)        |
| `--hubble-radius-control`                        | Every control's corner                            |
| `--hubble-radius-surface`                        | Panels and dialogs                                |
| `--hubble-radius-menu-item`                      | A row inside a list or menu                       |
| `--hubble-shadow-floating`                       | Anything that floats over the page                |

`--hubble-sidebar` is Hubble's own sidebar colour. A module page sits beside it and has no
use for it, other than a strip that should match the sidebar exactly.

Status colours are not in this list. Keep a module's own red, amber and green.

## What the stylesheet does without being asked

- **Dropdowns.** Every `<select>` on the page opens Hubble's list, never the system's.
  Do not build a list of your own for a plain choice, and do not hide a `<select>` behind
  one. In a sheet cell, declare the column's `choices` and the shared sheet opens the same
  list.
- **Focus.** Buttons, boxes and anything with `tabindex` get Hubble's focus outline.
- **Highlighting.** A drag, a double-click or Select All never highlights the page's labels,
  buttons and cells: only typing fields select by themselves. This is what stops a drag that
  starts on a blank part of the page, or runs off a slider or a grid, from painting the whole
  page blue.

## Text a person copies out

With highlighting off, the only read-only text that can still be selected is an error
message in an element with `role="alert"`, which a person copies to ask for help. Everything
else waits for the page to say so. Say so for every value a person may want to paste somewhere
else: a serial number, a device ID, an address, a version, a path, a message a device sent
back. Give that element `user-select: text`, or the class `hubble-copyable`:

```html
<td class="hubble-copyable">CY-RCP-46-197</td>
```

```css
#error,
.device-serial {
  user-select: text;
}
```

- Mark the value, not the box around it. A whole panel that can be highlighted brings the
  blue sweep back inside that panel.
- Leave labels, headings, buttons, tabs and status words unmarked.
- Do not mark the cells of a sheet that uses the shared spreadsheet controls. A person copies
  those with the sheet's own selection and Copy.
- A value inside a button or a row that acts on a click cannot be both pressed and
  highlighted. Show it again somewhere that does nothing on a click, or leave it unmarked.

Both the class and the property do nothing on a Hubble that does not turn highlighting off,
where everything can still be highlighted, so a page that marks its values needs no entry in
`requires`. A page that wants all of its text highlighted as before sets
`user-select: text` on its own root element.

The rules for these have no weight of their own where they can, so a page's own rule for
the same thing still wins. Remove the page's rule if Hubble's is what you want.

### Write a value only when it changed

A highlight lasts only while its text is left alone. Writing text into an element replaces
that text even when it is the same text, and the highlight on it is gone. A page that draws
itself again on every update from its device, which can be every second, never lets a
person finish copying. Write a value only when it differs from what is drawn:

```js
const setText = (node, value) => {
  if (node.textContent !== value) node.textContent = value;
};
```

- Compare before every write the page repeats. That is each `textContent`, and above all
  each `innerHTML` and `replaceChildren`, which make everything inside the element again.
- Keep the elements of a list or a panel and change only the ones that differ. Making the
  whole panel again because one value moved drops a highlight on every other value in it.
- A value that really changed loses its highlight. That is right: what was highlighted is no
  longer what is shown.

Check it against a device or simulator that keeps sending: highlight a value with the
mouse, wait five seconds, and copy it.

## Checking it

Change a value in a local copy of the stylesheet and reload the page. Every surface that
should follow it follows it. A surface that stays is still using a copied value.
