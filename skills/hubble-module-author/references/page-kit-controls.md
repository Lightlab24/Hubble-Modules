# Page kit: fields, search, check boxes, radios and button states

Part of [the page kit](page-kit.md). Hubble draws each of these from a mark on your own markup.
You write the markup, the words and where it goes. You write no CSS for how it looks, and no
copy of it for a Hubble that lacks it: a page that uses these requires the page kit.

Give anything a person can focus a `data-hubble-key` that stays the same across your redraws, so
the keyboard and the caret return to it.

## Fields

`data-hubble-field` on an `<input>`, a `<select>` or a `<textarea>`.

```html
<label data-hubble-field-row>
  <span data-hubble-field-label>Address</span>
  <input data-hubble-field data-hubble-key="address" type="text" />
  <span data-hubble-field-hint>The device's control address</span>
  <span data-hubble-field-error hidden
    >Enter all four parts of the address</span
  >
</label>
```

- **A select** shows its choice on one line, cut with an ellipsis when the box is narrower,
  with its chevron in the box; its open list wraps a long choice. Hubble puts a face in it to
  draw this (a `<button data-hubble-field-face>` first, holding `<selectedcontent>`), so write
  only its options, never a `<button>` of your own in it, and no `white-space` of your own. Give
  it the width it needs.
- **Alone in a strip** a field is the height of a button. **In a field row** it is taller, with
  its name above it, a hint and the reason it is not valid below.
- **`data-layout="row"` on the row** makes a settings row: the name and the hint at the left, one
  control (a check box, a switch, a short field) at the right.
- Hubble names the control by the row's label and joins the hint and the reason to it, so a
  screen reader says "Address", then the hint. Write `aria-label` or `aria-describedby` yourself
  only when the row's own words are wrong for it; Hubble then leaves yours alone.
- A field outside a row needs `aria-label`.

| State           | You write                                           | The operator sees                                             |
| --------------- | --------------------------------------------------- | ------------------------------------------------------------- |
| Not valid       | `aria-invalid="true"` and show the row's error text | The failure colour round the box, the typed value, the reason |
| Changed, unsent | `data-changed` on the field, inside a field box     | The Not sent tag at the trailing edge of the box              |
| Read-only       | `readonly`                                          | Quieter text; it can still be selected and copied             |
| Cannot be used  | `disabled`, and say why beside it or in a tip       | Dimmed text                                                   |

The field box is a wrapper for the Not sent tag, since a field cannot hold one itself:

```html
<span data-hubble-field-box>
  <input
    data-hubble-field
    data-changed
    data-hubble-key="gain"
    type="text"
    aria-label="Gain"
  />
</span>
```

Rules:

- Never clear or rewrite what a person typed because it is not valid. Mark it, say what is wrong
  in the error text ("Enter all four parts of the address", not "Invalid"), and leave the value.
- Show the change at once and send in the background. Remove `data-changed` when the device has
  it.
- A width is yours: set `width` on the field or on what holds it. Height, padding, edge, corner,
  colours and text are Hubble's.

## Search

`data-hubble-field="search"` on the element that holds the input. Write only the input inside it.

```html
<label data-hubble-field="search">
  <input
    type="text"
    placeholder="Search devices"
    aria-label="Search devices"
    data-hubble-key="search"
  />
</label>
```

- Hubble draws the glass and adds the clear button. The button keeps its place while nothing is
  typed, so the field never changes size.
- Listen for `input` on the input, and filter on every one. Clearing reaches you as an `input`
  event with an empty value.
- **Escape clears what is typed. A second Escape leaves the field.** The first does not close a
  dialog or a panel round the field; the second reaches your page as usual.
- If you set the input's value from code, dispatch an `input` event on it so the clear button
  follows.
- When a search finds nothing, say so in the region with the words searched for and a "Clear
  search" link.

Do not put a button, an icon or a spinner of your own inside the search field.

## Check box

`data-hubble-check` on `<input type="checkbox">`. Every check box in Hubble is the same circle: an
empty ring when off, green with a tick when on, green with a dash when mixed.

```html
<label
  ><input type="checkbox" data-hubble-check data-hubble-key="lock-3" />
  Lock</label
>
```

- **Mixed** (some of a group are on): set the input's `indeterminate` property to `true` from
  code. There is no attribute for it.
- Space toggles it. A check box with no visible words beside it needs `aria-label`.
- A disabled check box needs its reason beside it or in a tip.
- A check box without the mark fails validation. So does a square box drawn by hand. An on/off
  setting that takes effect at once is a switch, not a check box.

## Radio and choice card

A choice of one among a few: `data-hubble-radio` on each `<input type="radio">` of a group
that shares a `name`. Hubble draws the check box's circle: the ring, and when chosen the green
fill with a white dot. Put the group in an element with `role="radiogroup"` and a name.

```html
<td>
  <input
    type="radio"
    name="iris-new"
    value="amber"
    data-hubble-radio
    aria-label="New Iris keys get Amber"
    checked
  />
</td>
```

When each choice needs a sentence, make each one a card: `data-hubble-choice` on the `<label>`
round the radio, with `data-hubble-choice-title` and `data-hubble-choice-text` inside, after the
radio (together in one element, as below, or straight in the label), and the cards in a
`data-hubble-choices` element. A press anywhere on a card chooses it; the chosen card has the
selected fill. Hubble names the radio by the title and describes it by the sentence, so a screen
reader says the title on each arrow key and the sentence after it; write `aria-label` or
`aria-describedby` yourself only when those words are wrong for it.

```html
<div data-hubble-choices role="radiogroup" aria-labelledby="start-title">
  <label data-hubble-choice>
    <input type="radio" name="start" value="copy" data-hubble-radio checked />
    <span>
      <span data-hubble-choice-title>Copy the open project</span>
      <span data-hubble-choice-text
        >Every camera and its settings, under a new name.</span
      >
    </span>
  </label>
</div>
```

- The keys are the browser's own for a radio group, so write none: Tab reaches the chosen one,
  Up, Down, Left and Right choose the next or the one before, passing a disabled one, and the
  group is one Tab stop. Listen for `change`.
- A disabled choice: `disabled` on its radio. Its card's words take the disabled ink; say why in
  its sentence or a tip.
- Two choices that turn one thing on or off are a switch; several that can each be on are check
  boxes. Five or more choices are a select.
- A radio without the mark fails validation (`kit-own-radio`), and so does a ring drawn by hand.
  In markup built from strings, write the mark before `type`: the check cannot see a mark that
  comes after a quoted piece of code.

## Button states

These go on a button Hubble already draws (`data-hubble-button`).

| State or part | You write                                                    | The operator sees                                        |
| ------------- | ------------------------------------------------------------ | -------------------------------------------------------- |
| Held on       | `aria-pressed="true"` or `"false"`                           | A filled button while on. The label does not change      |
| Open          | `aria-expanded="true"` while what it opened is showing       | The pressed fill for as long as it is open               |
| Picker        | `data-hubble-button="picker"`, the current value as its text | The value in an edged pill, with a chevron Hubble draws  |
| Count         | `data-hubble-count="2"` on the button                        | The number after the words, lighter                      |
| Badge         | `<span data-hubble-badge data-tone="…">2</span>` inside      | A small tag inside the button                            |
| Icon only     | `data-icon-only="true"` and `aria-label`                     | A round button. Without `aria-label` it fails validation |
| Busy          | `aria-busy="true"`, with `data-busy-verb` set beforehand     | The same button with a spinner and the verb              |

```html
<button
  type="button"
  data-hubble-button="quiet"
  data-hubble-key="freeze"
  aria-pressed="false"
>
  Freeze first lane
</button>
<button
  type="button"
  data-hubble-button="picker"
  data-hubble-key="mode"
  aria-haspopup="menu"
  aria-expanded="false"
>
  Mode A
</button>
<button type="button" data-hubble-button="quiet" data-hubble-key="not-sent">
  Not sent <span data-hubble-badge data-tone="not-sent">2</span>
</button>
```

- A held-on button keeps one label for both states ("Freeze first lane", never "Freeze" then
  "Unfreeze"). Use a quiet button for it.
- A badge's tones are `not-sent`, `healthy`, `attention`, `failure` and `simulated`; with no tone
  it is neutral. A count is a plain number; a badge is a number that means something is waiting
  or wrong. Use one or the other.
- Draw no chevron in a picker and no spinner in a button: Hubble draws both.

### Busy: a spinner and a verb

Write the verb on the button from the start, and set `aria-busy` while the work runs.

```html
<button
  type="button"
  data-hubble-button="main"
  data-hubble-key="send"
  data-hubble-count="2"
  data-busy-verb="Sending"
>
  Send all
</button>
```

```js
button.setAttribute("aria-busy", "true");
button.disabled = true;
try {
  await send();
} finally {
  button.removeAttribute("aria-busy");
  button.disabled = false;
}
```

- While busy the button keeps its colours, shows a spinner and reads "Sending 2". It is never
  greyed, even though it is disabled.
- Hubble holds the button at the wider of its two faces from the moment it is drawn, so nothing
  beside it moves when it goes busy or comes back. That is why the verb is written beforehand.
- A button with an icon alone (`data-icon-only="true"`) has no room for its verb. Busy, Hubble
  draws the spinner where the icon is and keeps the button's 26px; the verb is not drawn, and its
  name stays your `aria-label` (`aria-busy` tells a screen reader it is working). Give it a verb
  anyway, so it reads as the others do, and say what is happening beside it where that helps,
  as a note in its cell.
- The verb says what is happening to the operator's thing: "Sending", "Adding", "Taking",
  "Refreshing". Never "Loading", "Working" or "Please wait".
- Do not change the button's text yourself while it is busy, and do not swap the button for
  another element.

## Link

`data-hubble-link` on an `<a>` or a `<button type="button">`: underlined words inside a sentence,
a notice or a strip, for going somewhere or for a small action such as "Clear search".

```html
<a data-hubble-link data-hubble-key="open-log" href="#log">Open Status Log</a>
```

An action that changes a device is a button, not a link.

## Sort heading

`data-hubble-sort="ascending"`, `"descending"` or `"none"` on a button inside a column heading
(its child, or inside an element of yours that lays the heading out). In a sheet Hubble draws, its
words take the column headings' text size.

```html
<th scope="col">
  <button type="button" data-hubble-sort="none" data-hubble-key="sort-name">
    Name
  </button>
</th>
```

- Hubble draws the arrow and says the order to a screen reader on the column heading. The arrow's
  place is kept while a column is not sorted, so a heading never changes width.
- You sort your own rows. On a press (a `click`, which Enter and Space also send), change the
  mark on that heading and set the others to `none`.
- Do not write `aria-sort`, and do not draw an arrow.

## What not to write

- No CSS for the look of any of these: no colours, edges, corners, heights, padding, text sizes,
  transitions or animations on a marked element. Hubble's look wins over it, and the validator
  fails it.
- No fallback copy for an older Hubble.
- No square check box, no `Loading` on a busy button, no spinner of your own in a button, no
  second clear button in a search field.
- If one element truly has to depart, it carries the declared exception described in
  [the page kit](page-kit.md), with its reason, and nothing else on the page changes.
