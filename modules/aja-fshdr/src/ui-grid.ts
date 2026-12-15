import {
  mountSpreadsheetControls, mountSpreadsheetColumnGroup, mountSpreadsheetColumnEditor, mountSpreadsheetSearch,
  createSpreadsheetContextMenu, mountSpreadsheetReorder, mountSpreadsheetResize, keepSpreadsheetRoom,
  mountSpreadsheetLaneHeading, spreadsheetLaneCell, SPREADSHEET_LANE_ATTRIBUTES, SHEET_ATTRIBUTES, type SpreadsheetLaneHeading,
  type SpreadsheetAddress, type SpreadsheetCell, type SpreadsheetControls, type SpreadsheetColumn, type SpreadsheetColumnGroup,
  type SpreadsheetEdit, type SpreadsheetReorderItem, type SpreadsheetColumnGroupControls, type SpreadsheetColumnEditorItem,
} from '@hubble/module-sdk/spreadsheet-controls';
import { mountSlider, type SliderControls, type SliderState } from '@hubble/module-sdk/slider-controls';
import { CONTROL_ATTRIBUTES } from '@hubble/module-sdk/page-kit';
import { activeKind, activeSheetId, anotherUnitEdits, blankLabel, blankName, clearedFrom, clone, fieldById, followFrom, groupById, groupsOf, isBlank, isFlipped, isSimulated, labelFieldIds, masterChange, masterShows, masterRowId, masterSelection, modeLabel, modes, nameField, plannedMode, scopeOf, valueOf, viewChange, visibleFields, withNoColumns, withSectionVisibility, withShownWhenCollapsed, type CellEdit, type Field, type SheetKind, type View } from './model.js';
import { choicesOf, clearedName, clearPending, displayValue, hostOf, isLive, labelFieldOf, labelTitle, masterRows, normalize, rowObservation, rowsFor, shownLabel, shownName, stagedFields, unitObservation, unitTitle, waitingLabel, type Row } from './rows.js';
import { DraftStore } from './draft-store.js';
import type { Observed } from './backend.js';
import type { Limits } from './device.js';
import { sheetZoom } from './sheet-zoom.js';

export interface GridOptions {
  kind: SheetKind; table: HTMLTableElement; viewport: HTMLElement; columnEditor: HTMLElement; store: DraftStore;
  /** The header slot for Hubble's search field: Find, Rows or Columns. */
  search?: HTMLElement;
  observed: () => Observed; onSelect: (address: SpreadsheetAddress | undefined) => void;
  /** The empty slot in the toolbar where Hubble draws this grid's zoom control. */
  zoomControl: HTMLElement;
  onRefresh: (unitId: string) => void; onRemove: (unitId: string) => void; onError: (message: string) => void;
  onEdited?: (edits: CellEdit[]) => void;
  /** Slider values while a drag or a held − / + is still going. `final` is the release, which is also staged as usual. */
  onLive?: (writes: LiveWrite[], final: boolean) => boolean;
}
export interface LiveWrite { rowId: string; fieldId: string; value: string }
interface Meta { id: string; label: string; width: number; fill: 'series' | 'copy'; resizable: boolean }
/** Hubble's slider in one cell. `drag` is where the thumb is while the pointer is down; `last` is kept for while the cell is being taken down. */
interface SliderCell { address: SpreadsheetAddress; slot: HTMLElement; controls?: SliderControls; drag?: number; last: SliderState; gone?: boolean; steps?: HTMLButtonElement[]; sentLive?: boolean; range?: SliderRange }
type SliderRange = Limits & { min: number; max: number; step: number };
const channelMeta: Meta[] = [
  { id: 'row-unit', label: 'FS-HDR', width: 130, fill: 'copy', resizable: true }, { id: 'row-label', label: 'Input label', width: 110, fill: 'copy', resizable: true }, { id: 'row-signal', label: 'Input signal', width: 124, fill: 'copy', resizable: true },
];
const metaByKind: Record<SheetKind, Meta[]> = {
  setup: [
    { id: 'unit-name', label: 'FS-HDR name', width: 160, fill: 'series', resizable: true }, { id: 'unit-host', label: 'Host / IP', width: 140, fill: 'series', resizable: true },
    { id: 'unit-simulated', label: 'Simulated', width: 104, fill: 'copy', resizable: false }, { id: 'connection-status', label: 'Connection', width: 110, fill: 'copy', resizable: false }, { id: 'unit-mode', label: 'Mode', width: 126, fill: 'copy', resizable: false }, { id: 'unit-allow', label: 'Allow sends', width: 112, fill: 'copy', resizable: false },
  ],
  // The Master selection's ticks: a column of every settings sheet with channels in rows (see `meta` in createGrid).
  channels: [{ id: 'master-tick', label: 'Master', width: 72, fill: 'copy', resizable: false }, ...channelMeta],
};
const connectionLabels: Record<string, string> = { live: 'Live', connecting: 'Connecting', offline: 'Offline', duplicate: 'Duplicate address', disabled: 'Switched off', unset: '' };
// The operating mode a unit that isn't live is planned in. A live unit's own mode can't be changed from here.
const modeChoices = async (query: string, signal: AbortSignal) => { signal.throwIfAborted(); const words = query.toLowerCase().split(/\s+/); return modes.filter(mode => words.every(word => mode.label.toLowerCase().includes(word))).map(mode => ({ value: mode.value, label: mode.label, group: 'Mode' })); };
const modeValue = (typed: string) => modes.find(mode => mode.value === typed || mode.label.toLowerCase() === typed.trim().toLowerCase())?.value;
const addressKey = (a: SpreadsheetAddress) => a.rowId + '/' + a.columnId;
const plural = (count: number, word: string) => count + ' ' + word + (count === 1 ? '' : 's');
/** Hubble's slider in a cell: its track and thumb, which a press moves (the page kit's K3 mark). */
const SLIDER = '[' + CONTROL_ATTRIBUTES.slider + ']';
const LANE = SPREADSHEET_LANE_ATTRIBUTES, SHEET = SHEET_ATTRIBUTES, identityLaneId = 'lane-identity', laneGap = 12, numberWidth = 34;
// Hubble draws the sheet from its marks. Where a cell stays while the sheet scrolls is the page's to say: how far from the
// left a frozen cell stays, and how far from the top a pinned one does.
const freeze = (cell: HTMLElement, left: number, edge = false) => { cell.setAttribute(SHEET.frozen, edge ? 'edge' : ''); cell.style.setProperty('--hubble-frozen-left', left + 'px'); };
const unfreeze = (cell: HTMLElement) => { cell.removeAttribute(SHEET.frozen); cell.style.removeProperty('--hubble-frozen-left'); };
const pin = (cell: HTMLElement, top: number) => { cell.setAttribute(SHEET.pinned, ''); cell.style.setProperty('--hubble-sheet-pinned-top', top + 'px'); };
const unpin = (cell: HTMLElement) => { cell.removeAttribute(SHEET.pinned); cell.style.removeProperty('--hubble-sheet-pinned-top'); };
const settingLabelsId = 'setting-labels', defaultLabelWidth = 240, defaultChannelWidth = 170;
/** A height the operator saved, or none: Hubble's own. */
const ownHeight = (saved: number | undefined) => saved === undefined ? '' : saved + 'px';

// Every address the grid keeps or hands out is {rowId: unit or channel, columnId: setting}.
// Only the shared controls and the cell attributes see the flipped positions.
export async function createGrid(options: GridOptions) {
  const { table, viewport, store, kind } = options, scope = scopeOf(kind), allMeta = metaByKind[kind], groups = groupsOf(scope);
  // The columns that name each row. The Master selection's ticks are among them while the sheet shows its Master row, which
  // is always with channels in rows and never with channels in columns: render() says so before it lays the sheet out.
  let meta = allMeta.filter(m => m.id !== 'master-tick'), masterShown = false;
  const masterRow: Row = { id: masterRowId, channel: null, kind: 'master' };
  const tracks = table.createTHead().parentElement!.querySelector('colgroup')!;
  const head = table.tHead!, groupRow = head.insertRow(), fieldRow = head.insertRow(), body = table.createTBody();
  const cells = new Map<string, HTMLTableCellElement>(), rowNodes = new Map<string, HTMLTableRowElement>(), fieldHeaders = new Map<string, HTMLTableCellElement>(), trackMap = new Map<string, HTMLTableColElement>();
  const groupHeaders = new Map<string, HTMLTableCellElement>(), groupControls = new Map<string, SpreadsheetColumnGroupControls>(), providerCache = new Map<string, { signature: string; provider: (query: string, signal: AbortSignal) => Promise<{ value: string; label: string; group?: string }[]> }>();
  const placeholders = new Map<string, { track: HTMLTableColElement; header: HTMLTableCellElement; cells: Map<string, HTMLTableCellElement> }>();
  const labelTrack = document.createElement('col'), channelTracks = new Map<string, HTMLTableColElement>(), labelHeads = new Map<string, HTMLTableCellElement>();
  const numberRow = document.createElement('tr'), numberCorner = document.createElement('th'), numberHeads = new Map<string, HTMLTableCellElement>();
  numberCorner.scope = 'col'; numberCorner.className = 'setting-label'; numberCorner.setAttribute(SHEET.corner, ''); numberCorner.setAttribute('aria-label', 'Setting names');
  const identityRows = new Map<string, HTMLTableRowElement>(), settingRows = new Map<string, HTMLTableRowElement>();
  const sectionRows = new Map<string, { row: HTMLTableRowElement; filler: HTMLTableCellElement }>();
  const controlsToDispose: { dispose(): void; refresh?(): void }[] = [];
  // Hubble draws the sheet, its lanes and each cell's state from the marks written here: the module requires the page kit (manifest.ts).
  // What lanes add to the table: a header over the columns that name each row, a footer row, a gap of bare sheet before the settings, and a heading over each unit's rows.
  const identityHead = document.createElement('th'), identitySlot = document.createElement('div'); identityHead.scope = 'colgroup'; identityHead.append(identitySlot);
  const foot = table.createTFoot(), footRow = foot.insertRow(), footCorner = document.createElement('td'); footCorner.setAttribute(SHEET.rowNumber, ''); freeze(footCorner, 0); foot.hidden = true;
  const footCells = new Map<string, { cell: HTMLTableCellElement; slot: HTMLElement }>();
  const footOf = (id: string) => { let made = footCells.get(id); if (!made) { const cell = document.createElement('td'), slot = document.createElement('div'); cell.append(slot); footCells.set(id, made = { cell, slot }); } return made; };
  // Each section is a lane of its own, with a gap of bare sheet before it (owner, December 14, 2026).
  const gapTracks = new Map<string, HTMLTableColElement>(), gapCells = new Map<string, HTMLElement>();
  const gapTrack = (id: string) => { let col = gapTracks.get(id); if (!col) { col = document.createElement('col'); col.style.width = laneGap + 'px'; gapTracks.set(id, col); } return col; };
  const gapCell = (key: string, tag: 'td' | 'th' = 'td') => { let cell = gapCells.get(key); if (!cell) { cell = document.createElement(tag); cell.setAttribute(LANE.gap, ''); cell.setAttribute('aria-hidden', 'true'); gapCells.set(key, cell); } return cell; };
  interface UnitHeading { row: HTMLTableRowElement; cell: HTMLTableCellElement; unit: NonNullable<Row['unit']>; controls?: { refresh(): void; dispose(): void }; gone?: boolean }
  const unitHeadings = new Map<string, UnitHeading>();
  const sliders = new Map<string, SliderCell>();
  let active: SpreadsheetAddress | undefined, controls: SpreadsheetControls, disposed = false, shownLayout = '', wasShowing = false;
  let typed: { address: SpreadsheetAddress; expected: string; shown: string } | undefined;
  /** The text size the sheet was last given: the open tab's own, or none for Hubble's. The toolbar draws every tab's sheet at it. */
  let sized: number | undefined = store.shown.view.textSize;
  let resize: Awaited<ReturnType<typeof mountSpreadsheetResize>> | undefined;
  let reorder: Awaited<ReturnType<typeof mountSpreadsheetReorder>> | undefined;
  let zoomRatio = 1, rows: Row[] = [], rowById = new Map<string, Row>();
  /** Hubble's pan and zoom, kept under the open tab's name. Mounted once the grid is first shown. */
  let zoom: ReturnType<typeof sheetZoom> | undefined;
  let searchControls: { refresh(): void } | undefined, searchRefresh: ReturnType<typeof setTimeout> | undefined;
  // The grid changed under a live search: look again shortly, once, rather than on every redraw. Forty units' cells
  // take tens of milliseconds to read, and a Send all redraws many times.
  const refreshSearchSoon = () => { if (searchControls && searchRefresh === undefined) searchRefresh = setTimeout(() => { searchRefresh = undefined; if (!disposed) searchControls?.refresh(); }, 120); };
  // Each kind of tab keeps its own grid. Only the one whose tab is open draws or answers.
  const showing = () => activeKind(store.shown) === kind;
  // The layout this grid drew last. While another kind of tab is open, the plan's `view` belongs to that tab.
  let lastView: View | undefined;
  const view = (): View => showing() ? (lastView = store.shown.view) : lastView ?? store.shown.view;
  const flipped = () => kind === 'channels' && isFlipped(store.shown);
  /** Lanes are for channels in rows. With channels in columns the sheet keeps its sections down the side. */
  const laned = () => !flipped();
  const position = <T extends SpreadsheetAddress>(address: T): T => flipped() ? { ...address, rowId: address.columnId, columnId: address.rowId } : address;
  const settingLabel = (id: string) => fieldById.get(id)?.label ?? meta.find(m => m.id === id)?.label;
  const orderedGroups = () => [...view().order, ...groups.map(g => g.id).filter(id => !view().order.includes(id))];
  const fieldsOfGroup = (id: string) => { const group = groupById.get(id)!; return [...(view().fields[id] ?? []), ...group.fields.map(f => f.id).filter(f => !view().fields[id]?.includes(f))].map(fieldId => fieldById.get(fieldId)!); };
  // The search in the header. Columns draws only the settings it matches, until it is cleared, looking inside collapsed
  // sections too; sections and settings that are switched off aren't read from the units, so they stay off. Rows draws only
  // the channels with a match, and always the Master row. Neither is ever saved.
  let searchIds: ReadonlySet<string> | null = null, searchRows: ReadonlySet<string> | null = null;
  const shownFields = () => searchIds ? visibleFields({ ...view(), expanded: Object.fromEntries(groups.map(g => [g.id, true])) }, scope).filter(f => searchIds!.has(f.id)) : visibleFields(view(), scope);
  /** Sections on screen: not hidden, and while searching, holding a match. */
  const shownGroups = () => { const list = shownFields(); return orderedGroups().filter(id => !view().hiddenGroups?.includes(id) && (!searchIds || list.some(f => f.group === id))); };
  const observed = () => options.observed();
  const seen = (row: Row) => rowObservation(observed(), row.unit, row.id);
  const live = (row: Row) => !!row.unit && row.kind !== 'placeholder' && isLive(observed(), row.unit);
  const staged = (row: Row, fieldId: string) => valueOf(store.shown, row.id, fieldId);
  // An input label cleared here stays blank, whatever the unit calls that channel (owner decision 28).
  const shown = (row: Row, fieldId: string) => staged(row, fieldId) || (isBlank(store.shown, row.id, fieldId) ? '' : seen(row)?.values[fieldId] || '');
  /** What to call a row's unit where it has to be named: with its name blank, its place in Setup. */
  const unitCalled = (unit: NonNullable<Row['unit']>) => unitTitle(store.shown, observed(), unit);
  /** The rows on screen: every row, or while Rows is searching, the Master row and the channels with a match. */
  const shownRows = () => searchRows ? rows.filter(row => row.kind === 'master' || searchRows!.has(row.id)) : rows;
  /** Each channel's number, which it keeps while Rows hides others. */
  const rowNumbers = () => { let number = 0; return new Map(rows.filter(row => row.kind !== 'master').map(row => [row.id, ++number])); };
  /**
   * Every settings sheet has a Master row, always, across all its lanes (owner, December 14, 2026: a switch in each lane's
   * header to turn one on was not wanted, and switching one on pushed every row down). With channels in columns there is none.
   */
  const mastered = () => kind === 'channels' && masterShows(store.shown) && showing();
  /** Whether the Master row edits a setting: any setting of the sheet. */
  const masterEdits = (field: Field | undefined): field is Field => !!field && field.scope === scope && mastered();
  const ticked = () => new Set(masterSelection(store.shown));
  const editedRows = () => masterRows(store.shown, observed());
  const tickable = () => rows.filter(row => row.kind === 'channel');

  /** What a cell shows, for the search. Ticks aren't searched. */
  function searchText(rowId: string, id: string): string {
    const row = rowById.get(rowId), address = { rowId, columnId: id }, field = row && cellValue(address);
    if (!row || !field || field.kind === 'boolean') return '';
    const invalid = store.invalid.get(addressKey(address));
    if (invalid) return invalid.edit.value;
    if (field.mixed) return 'Mixed';
    if (id === 'unit-mode' && !field.readOnly) return modeLabel(field.value);
    const definition = fieldById.get(id);
    if (!definition) return field.value ?? '';
    const from = row.kind === 'master' ? seen(editedRows().find(target => !fieldCell(target, definition).readOnly) ?? row) : seen(row);
    return displayValue(observed(), from, definition, field.value ?? '');
  }
  function fieldCell(row: Row, field: Field): SpreadsheetCell {
    // A unit that isn't live takes presets: the cell shows what is staged, with the choices and ranges the unit will offer.
    // They wait in Pending sends until the unit connects and Send is pressed.
    const current = seen(row);
    if (!current || (!live(row) && !current.planned)) return { value: '', readOnly: true };
    if (current.locked[field.id]) return { value: live(row) ? current.values[field.id] ?? '' : staged(row, field.id), readOnly: true };
    // An input label cleared here shows nothing (decision 38).
    const value = shown(row, field.id), base: SpreadsheetCell = value === '' && isBlank(store.shown, row.id, field.id) ? { value, blank: true } : { value }, choices = choicesOf(observed(), current, field.id);
    if (field.kind !== 'choice' || !choices.length) return base;
    const key = row.id + '/' + field.id, signature = String(current?.choices[field.id]);
    if (providerCache.get(key)?.signature !== signature) providerCache.set(key, { signature, provider: async (query, signal) => {
      signal.throwIfAborted(); const words = query.toLowerCase().split(/\s+/);
      return choices.filter(c => words.every(w => c.label.toLowerCase().includes(w))).map(c => ({ ...c, group: field.label }));
    } });
    return { ...base, choices: providerCache.get(key)!.provider };
  }
  /** The Master row shows what the ticked channels share. Where they differ it is blank and the cell reads Mixed. */
  function masterCell(field: Field): SpreadsheetCell {
    const editable = editedRows().map(row => ({ row, cell: fieldCell(row, field) })).filter(item => !item.cell.readOnly);
    if (!editable.length) return { value: '', readOnly: true };
    const values = new Set(editable.map(item => item.cell.value)), first = editable[0]!.cell;
    return values.size === 1 ? first : { ...first, value: '', mixed: true };
  }
  function cellValue(address: SpreadsheetAddress): SpreadsheetCell | null {
    const row = rowById.get(address.rowId); if (!row) return null;
    const field = fieldById.get(address.columnId), id = address.columnId;
    if (row.kind === 'master') {
      if (id === 'master-tick') return { value: String(tickable().length > 0 && tickable().every(item => ticked().has(item.id))).toUpperCase(), kind: 'boolean', readOnly: !tickable().length };
      if (id === 'row-unit') return { value: 'Master', readOnly: true };
      if (id === 'row-label') return { value: editedRows().length + ' of ' + tickable().length, readOnly: true };
      return masterEdits(field) ? masterCell(field) : { value: '', readOnly: true };
    }
    const unit = row.unit!, about = unitObservation(observed(), unit);
    // A name cleared here shows nothing, not Hubble's dash (decision 38); so does a channel's, and the unit's beside it.
    const blank = (value: string, cleared: boolean): SpreadsheetCell => value === '' && cleared ? { value, blank: true } : { value };
    if (id === 'unit-name') return blank(shownName(observed(), unit), blankName(unit));
    if (id === 'unit-host' || id === 'unit-allow') return id === 'unit-allow' ? { value: unit.values[id] === 'TRUE' ? 'TRUE' : 'FALSE', kind: 'boolean' } : { value: unit.values[id] ?? '' };
    if (id === 'unit-simulated') return { value: isSimulated(unit) ? 'TRUE' : 'FALSE', kind: 'boolean' };
    if (id === 'connection-status') return { value: about?.simulated && about.state === 'live' ? 'Simulated' : connectionLabels[about?.state ?? 'connecting'] ?? '', readOnly: true };
    if (id === 'unit-mode') return isLive(observed(), unit) && !isSimulated(unit) ? { value: about?.mode ?? '', readOnly: true } : { value: plannedMode(unit), choices: modeChoices };
    if (id === 'master-tick') return row.kind === 'channel' ? { value: String(ticked().has(row.id)).toUpperCase(), kind: 'boolean' } : { value: 'FALSE', kind: 'boolean', readOnly: true };
    // With channels in columns no line runs over a unit's channels, so the FS-HDR row is what says which unit a column is: a blank
    // name shows its place in Setup there ("FS-HDR 2"), never saved. With channels in rows the line over the rows says it.
    if (id === 'row-unit') return { ...(flipped() ? { value: unitCalled(unit) } : blank(shownName(observed(), unit), blankName(unit))), readOnly: true };
    if (id === 'row-label') return { ...(row.channel === null ? { value: '' } : blank(shownLabel(observed(), unit, row.channel), blankLabel(unit, labelFieldOf(row.channel)))), readOnly: true };
    if (id === 'row-signal') return { value: live(row) ? about?.simulated ? 'Simulated' : seen(row)?.signal ?? '' : waitingLabel(observed(), unit), readOnly: true };
    return field && field.scope === scope ? fieldCell(row, field) : null;
  }
  const unitState = (unit: NonNullable<Row['unit']>) => unitObservation(observed(), unit)?.state ?? (isSimulated(unit) || hostOf(unit) ? 'connecting' : 'unset');
  /** A value of the page's that its unit does not have yet. */
  function waitingValue(row: Row, fieldId: string) { const current = seen(row), value = staged(row, fieldId); return (live(row) || !!current?.planned) && !!value && value !== current?.values[fieldId]; }
  /**
   * The cell with its state, for Hubble to draw: not sent, waiting for a unit, the last known value of a unit that is not
   * answering, a number the unit refused, and what a unit reports about itself.
   */
  function stated(address: SpreadsheetAddress): SpreadsheetCell | null {
    const cell = cellValue(address), row = rowById.get(address.rowId);
    if (!cell || !row) return cell;
    const id = address.columnId, invalid = store.invalid.get(addressKey(address));
    // A refused value stays as typed, marked, with the reason, until it is corrected.
    if (invalid) return { ...cell, value: invalid.edit.value, invalid: invalid.message };
    if (id === 'row-label' || (id === 'row-unit' && row.kind === 'master')) return { ...cell, identifies: true };
    const definition = id === 'unit-name' ? nameField : fieldById.get(id);
    if (row.kind === 'master') return masterEdits(definition) && editedRows().some(target => waitingValue(target, definition.id)) ? { ...cell, notSent: true } : cell;
    const unit = row.unit; if (!unit) return cell;
    const state = unitState(unit), name = unitCalled(unit);
    if (id === 'row-signal' || id === 'connection-status') {
      if (!cell.value) return cell;
      const simulated = state === 'live' && !!unitObservation(observed(), unit)?.simulated;
      return { ...cell, status: { tone: simulated ? 'simulated' : state === 'live' ? 'healthy' : state === 'connecting' || state === 'duplicate' ? 'attention' : 'off', text: cell.value } };
    }
    if (!definition) return cell;
    // A setting the unit has locked says why, in the unit's words.
    const locked = cell.readOnly && id !== 'unit-name' && (live(row) || seen(row)?.planned) ? seen(row)?.locked[definition.id] : undefined;
    if (locked) return { ...cell, disabledReason: locked };
    // A name cleared while its unit is not live waits for the unit as a staged setting does (decision 43, clearPending).
    const waiting = waitingValue(row, definition.id) || (row.kind === 'unit' && clearPending(observed(), unit, id)), failure = waiting ? seen(row)?.errors[definition.id] : undefined;
    const away = state === 'offline' ? ' is offline' : state === 'connecting' ? ' is connecting' : state === 'disabled' ? ' is switched off' : '';
    return {
      ...cell,
      ...(seen(row)?.sending.includes(definition.id) ? { sending: true } : waiting ? { notSent: live(row) ? true as const : { waitingFor: name } } : {}),
      ...(failure ? { attention: failure } : {}),
      ...(away && id !== 'unit-name' ? { stale: { reason: name + away } } : {}),
    };
  }
  /** The unit's range for a setting. The Master row takes it from the first ticked channel that can take the setting, as its value does. */
  function limitsOf(row: Row, field: Field): Limits | undefined {
    const from = row.kind === 'master' ? editedRows().find(target => !fieldCell(target, field).readOnly) : row;
    return from && seen(from)?.limits[field.id];
  }
  /**
   * A slider needs a number to show and a range from the unit. A blank, Mixed or offline cell stays text, except while its slider
   * is being dragged or held: on a Master row the channels disagree for a moment as values land, and the slider must not
   * vanish under the pointer, which lost the release.
   */
  function sliderRange(address: SpreadsheetAddress): SliderRange | undefined {
    const row = rowById.get(address.rowId), field = fieldById.get(address.columnId);
    if (!row || !field?.slider || field.scope !== scope) return undefined;
    const held = sliders.get(addressKey(address)), range = currentRange(row, field, address);
    if (range && held) held.range = range;
    return range ?? (held?.drag !== undefined ? held.range : undefined);
  }
  function currentRange(row: Row, field: Field, address: SpreadsheetAddress): SliderRange | undefined {
    const cell = cellValue(address), limits = limitsOf(row, field);
    if (!cell || cell.mixed || !cell.value || !Number.isFinite(Number(cell.value)) || !limits) return undefined;
    const { min, max, step } = limits;
    return min !== undefined && max !== undefined && step !== undefined && min < max && step > 0 ? { ...limits, min, max, step } : undefined;
  }
  function sliderState(slider: SliderCell): SliderState {
    const { address } = slider, row = rowById.get(address.rowId), field = fieldById.get(address.columnId), range = sliderRange(address);
    if (!row || !field || !range) return slider.drag === undefined ? slider.last : slider.last = { ...slider.last, value: slider.drag };
    const cell = cellValue(address)!, current = row.kind === 'master' ? undefined : seen(row), reported = current?.values[field.id] ?? '';
    const waiting = (target: Row) => { const value = staged(target, field.id); return !!value && value !== seen(target)?.values[field.id]; };
    const pending = row.kind === 'master' ? editedRows().some(waiting) : waiting(row);
    // While a value waits to be sent, the number's tooltip says what the unit still has.
    return slider.last = {
      value: slider.drag ?? Number(cell.value), min: range.min, max: range.max, step: range.step, unit: range.units ? ' ' + range.units : undefined,
      disabled: !!cell.readOnly, pending: current?.sending.includes(field.id) ?? false,
      confirmedValue: pending && reported && Number.isFinite(Number(reported)) ? Number(reported) : undefined,
      error: pending ? current?.errors[field.id] ?? null : null,
    };
  }
  function dropSlider(key: string) {
    const slider = sliders.get(key); if (!slider) return;
    sliders.delete(key); slider.gone = true; slider.controls?.dispose(); slider.slot.remove();
  }
  function showSlider(cell: HTMLTableCellElement, address: SpreadsheetAddress) {
    const key = addressKey(address), existing = sliders.get(key);
    if (existing?.slot.parentElement === cell) { existing.controls?.refresh(); refreshSteps(existing); return; }
    if (existing) dropSlider(key);
    const slot = document.createElement('div'), track = document.createElement('div'), slider: SliderCell = { address, slot, last: { value: 0, min: 0, max: 1, step: 1 } };
    slot.className = 'cell-slider'; track.className = 'cell-slider-track'; slider.last = sliderState(slider); sliders.set(key, slider);
    const row = rowById.get(address.rowId), label = (settingLabel(address.columnId) ?? 'Setting') + (row ? ' for ' + rowName(row) : '');
    // One step down or up per press, the unit's own step. Held, it keeps going and speeds up, and sends as it goes like a drag.
    const steps = ([-1, 1] as const).map(direction => {
      const node = document.createElement('button');
      // Hubble's round button. Nothing inside the grid is a Tab stop: the keyboard changes the value by typing it.
      node.type = 'button'; node.className = 'slider-step'; node.dataset.hubbleButton = 'quiet'; node.dataset.iconOnly = 'true'; node.dataset.hubbleKey = 'step:' + key + ':' + (direction < 0 ? 'down' : 'up'); node.tabIndex = -1; node.textContent = direction < 0 ? '−' : '+';
      node.setAttribute('aria-label', (direction < 0 ? 'Decrease ' : 'Increase ') + label); node.dataset.hubbleTip = (direction < 0 ? 'Down' : 'Up') + ' one step. Hold to keep going, Shift for ten steps.';
      node.addEventListener('pointerdown', event => {
        if (event.button !== 0 || node.disabled) return;
        event.preventDefault(); event.stopPropagation();
        controls.select(position(address));
        holdStep(slider, node, direction * (event.shiftKey ? 10 : 1), event.pointerId);
      });
      return node;
    });
    slider.steps = steps;
    slot.append(steps[0]!, track, steps[1]!); cell.replaceChildren(slot); refreshSteps(slider);
    // A slider only moves once its cell is the active one. The first press on another cell's slider or − / + just selects that cell.
    slot.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !(event.target as Element).closest(SLIDER + ', .slider-step')) return;
      if (active && addressKey(active) === key) return;
      event.preventDefault(); event.stopPropagation();
      controls.select(position(address));
    }, { capture: true });
    // The sheet takes the pointer for a range selection on any press in a cell, so a press on the track is kept for the slider. It still selects the cell.
    slot.addEventListener('pointerdown', event => {
      if (!(event.target as Element).closest(SLIDER)) return;
      event.stopPropagation();
      if (event.button === 0) controls.select(position(address), undefined, { focus: false });
    });
    // The slider takes keyboard focus on a press. Afterwards the arrow keys move around the sheet again, and typing edits the number.
    const giveBack = () => { if (!slider.gone && slot.contains(document.activeElement)) controls.select(position(address)); };
    slot.addEventListener('pointerup', giveBack); slot.addEventListener('lostpointercapture', giveBack);
    void mountSlider({
      root: track, layout: 'cell', label,
      getState: () => sliderState(slider),
      // With Auto send on, the value goes to the unit as the thumb moves.
      onValueChange(value) { slider.drag = value; refreshSteps(slider); sendLive(slider, value, false); },
      // One release stages one value, the same as typing it. With Auto send on, it goes to the unit.
      onValueCommit(value) { release(slider, value); },
      onError: error => options.onError(error.message),
    }).then(mounted => { if (slider.gone) mounted.dispose(); else slider.controls = mounted; }, (error: unknown) => { if (!slider.gone) options.onError(error instanceof Error ? error.message : 'The slider could not be shown.'); });
  }
  /** What a slider value means for each unit: the row itself, or every ticked channel for the Master row. Only live rows take it. */
  function liveWrites(address: SpreadsheetAddress, value: number): LiveWrite[] {
    const row = rowById.get(address.rowId), field = fieldById.get(address.columnId);
    if (!row || !field) return [];
    const targets = row.kind === 'master' ? editedRows().filter(target => !fieldCell(target, field).readOnly) : [row];
    return targets.filter(live).flatMap(target => { const checked = normalize(seen(target), field, String(value)); return 'error' in checked || !checked.value ? [] : [{ rowId: target.id, fieldId: field.id, value: checked.value }]; });
  }
  function sendLive(slider: SliderCell, value: number, final: boolean) { const writes = liveWrites(slider.address, value); if (writes.length && options.onLive?.(writes, final)) slider.sentLive = true; }
  /**
   * The release stages its value and, with Auto send on, sends it through each row's Send queue. After a live drag the unit
   * usually has it already, but it is still sent that way, so a Send left over from an earlier step can't land after it.
   */
  function release(slider: SliderCell, value: number) {
    slider.drag = undefined;
    sendLive(slider, value, true);
    const sent = !!slider.sentLive; slider.sentLive = false;
    submit([{ ...slider.address, value: String(value) }], undefined, sent);
  }
  /** The value one or more steps from where the thumb is now, kept on the unit's grid and inside its range. */
  function stepFrom(slider: SliderCell, steps: number): number | undefined {
    const range = sliderRange(slider.address); if (!range) return undefined;
    const from = slider.drag ?? sliderState(slider).value, count = Math.round((from - range.min) / range.step) + steps;
    return Math.min(range.max, Math.max(range.min, Number((range.min + count * range.step).toFixed(10))));
  }
  function refreshSteps(slider: SliderCell) {
    const state = sliderState(slider), range = sliderRange(slider.address), value = slider.drag ?? state.value;
    const [down, up] = slider.steps ?? [];
    // A step button that is off says why, in place of what a press would do.
    const off = !range || !!state.disabled, step = ' one step. Hold to keep going, Shift for ten steps.', set = (node: HTMLButtonElement, disabled: boolean, tip: string) => { node.disabled = disabled; if (node.dataset.hubbleTip !== tip) node.dataset.hubbleTip = tip; };
    if (down) set(down, off || value <= state.min, off ? 'This setting can’t be changed now' : value <= state.min ? 'At the lowest value' : 'Down' + step);
    if (up) set(up, off || value >= state.max, off ? 'This setting can’t be changed now' : value >= state.max ? 'At the highest value' : 'Up' + step);
  }
  /** A press steps once. Held, it repeats after a moment, faster the longer it is held, until the pointer lets go. */
  function holdStep(slider: SliderCell, node: HTMLButtonElement, steps: number, pointerId: number) {
    let timer: ReturnType<typeof setTimeout> | undefined, repeats = 0, moved = false;
    // After about two seconds held it moves five steps at a time, so a long way doesn't take a long time.
    const move = () => {
      const next = stepFrom(slider, repeats < 40 ? steps : steps * 5); if (next === undefined || next === (slider.drag ?? sliderState(slider).value)) return false;
      slider.drag = next; moved = true; slider.controls?.refresh(); refreshSteps(slider);
      return true;
    };
    const tick = () => {
      if (slider.gone || !move()) return;
      sendLive(slider, slider.drag!, false); repeats++;
      timer = setTimeout(tick, repeats < 6 ? 120 : repeats < 20 ? 50 : 35);
    };
    const stop = () => {
      clearTimeout(timer);
      node.removeEventListener('pointerup', stop); node.removeEventListener('pointercancel', stop); node.removeEventListener('lostpointercapture', stop);
      if (moved && !slider.gone && slider.drag !== undefined) release(slider, slider.drag);
      else slider.drag = undefined;
      if (!slider.gone) { slider.controls?.refresh(); refreshSteps(slider); }
    };
    try { node.setPointerCapture(pointerId); } catch { /* The pointer has already gone. */ }
    node.addEventListener('pointerup', stop); node.addEventListener('pointercancel', stop); node.addEventListener('lostpointercapture', stop);
    if (!move()) { stop(); return; }
    timer = setTimeout(tick, 400);
  }
  // In a tab's own window the layout changes that tab where it is, without opening it in the page's other windows.
  function layout(next: View) { store.submit(viewChange(store.shown, next, store.sheet !== null)); }
  function groupDescriptor(id: string): SpreadsheetColumnGroup {
    const group = groupById.get(id)!;
    // Every section stands apart as a lane of its own. Its footer counts what it holds and what waits.
    // A section whose every column is hidden shows none, open or not: Hubble draws it as its header alone (module-spreadsheet-empty-lanes-v1).
    const empty = !shownFields().some(f => f.group === id);
    return { id, label: group.label, columns: fieldsOfGroup(id).map(f => ({ id: f.id, label: f.label, fill: 'copy' })), expanded: !!view().expanded[id], collapsedColumnIds: view().collapsed[id] ?? group.collapsed, ...(laned() ? { separate: true, ...(empty ? { empty } : {}), footer: waitingFooter(id) } : {}) };
  }
  /** The lane over the columns that name each row. It has nothing to hide, so Hubble gives it no collapse box. */
  function identityDescriptor(): SpreadsheetColumnGroup {
    const channels = rows.filter(row => row.kind === 'channel').length, units = store.shown.units.length;
    const count = kind === 'setup' ? plural(units, 'FS-HDR') : plural(channels, 'channel');
    // No offline count here: each unit's own lane heading and Connection cell say it, as in the installed module (owner decision 15).
    return { id: identityLaneId, label: kind === 'setup' ? 'FS-HDR' : 'Channel', ...(kind === 'setup' ? {} : { subLabel: count + ' on ' + plural(units, 'unit') }), columns: meta.map(m => ({ id: m.id, label: m.label })), expanded: true, collapsedColumnIds: meta.map(m => m.id), footer: { text: count } };
  }
  /** What a section's lane shows, or what it has changed that its units do not have yet and how much of that waits for a unit to connect. */
  function waitingFooter(groupId: string): { text: string; warning?: string } {
    let count = 0, held = 0; const names = new Set<string>();
    for (const row of rows) {
      if (row.kind === 'master' || !row.unit) continue;
      for (const field of stagedFields(store.shown, row.id)) {
        if (field.scope !== scope || field.group !== groupId || !waitingValue(row, field.id)) continue;
        count++; if (!live(row)) { held++; names.add(unitCalled(row.unit)); }
      }
    }
    return { text: count ? plural(count, 'change') + ' not sent' : plural(shownFields().filter(f => f.group === groupId).length, 'setting'), ...(held ? { warning: held + ' waiting for ' + (names.size === 1 ? [...names][0] : names.size + ' units') } : {}) };
  }
  /** The line over a unit's rows: its name, its address, and its state in words. */
  function unitHeading(unit: NonNullable<Row['unit']>): SpreadsheetLaneHeading {
    const state = unitState(unit), about = unitObservation(observed(), unit), mode = about?.mode || modeLabel(plannedMode(unit));
    const words = state === 'live' ? (about?.simulated ? 'Simulated' : 'Live') + (mode ? ' · ' + mode : '') : state === 'offline' ? 'Offline · changes send when it connects' : state === 'connecting' ? 'Connecting' + (mode ? ' · ' + mode : '') : waitingLabel(observed(), unit);
    return { label: unitCalled(unit), subLabel: hostOf(unit) || 'no address', status: { tone: state === 'live' ? 'healthy' : state === 'connecting' || state === 'duplicate' ? 'attention' : 'off', text: words } };
  }
  function headingRow(unit: NonNullable<Row['unit']>, span: number) {
    let made = unitHeadings.get(unit.id);
    if (!made) {
      const row = document.createElement('tr'), number = document.createElement('th'), cell = document.createElement('td'), slot = document.createElement('div');
      row.className = 'unit-heading-row'; number.setAttribute(SHEET.rowNumber, ''); freeze(number, 0); cell.className = 'unit-heading'; cell.setAttribute(LANE.heading, ''); cell.append(slot); row.append(number, cell);
      const heading: UnitHeading = made = { row, cell, unit }; unitHeadings.set(unit.id, heading);
      void mountSpreadsheetLaneHeading({ root: slot, getHeading: () => unitHeading(heading.unit), onError: error => options.onError(error.message) }).then(mounted => { if (heading.gone) mounted.dispose(); else heading.controls = mounted; }, error => options.onError(error instanceof Error ? error.message : String(error)));
    }
    made.unit = unit; made.cell.colSpan = span; made.controls?.refresh();
    return made.row;
  }
  const hasOptionalColumns = () => groups.some(g => !view().hiddenGroups?.includes(g.id));
  function setVisibility(changes: readonly { id: string; visible: boolean }[]) { layout(withSectionVisibility(view(), changes)); followSelection(); }
  /** Hides every optional column. Returns the Undo Hubble's toast offers: this step and no other. */
  function clearAll() {
    const before = store.undo.at(-1);
    layout(withNoColumns(view(), scope)); followSelection();
    const step = store.undo.at(-1);
    if (!step || step === before) return undefined;
    return () => {
      if (store.undo.at(-1) === step) { store.history(false); followSelection(); return; }
      // Something else was done since: put this tab's columns back as a step of its own.
      const at = store.undo.lastIndexOf(step);
      if (at < 0 || step.kind !== 'view' || (step.sheetId ?? activeSheetId(store.shown)) !== activeSheetId(store.shown)) return;
      store.undo.splice(at, 1); layout(step.view); followSelection();
    };
  }
  function setVisible(id: string, visible: boolean) { setVisibility([{ id, visible }]); }
  function move(ids: readonly string[], beforeId: string | null, moveScope?: string) {
    const next = clone(view()), current = moveScope && moveScope !== 'groups' ? (next.fields[moveScope] ?? fieldsOfGroup(moveScope).map(f => f.id)) : orderedGroups();
    const moved = current.filter(id => ids.includes(id)), remaining = current.filter(id => !ids.includes(id)), index = beforeId ? remaining.indexOf(beforeId) : -1;
    remaining.splice(index < 0 ? remaining.length : index, 0, ...moved);
    if (moveScope && moveScope !== 'groups') next.fields[moveScope] = remaining; else next.order = remaining;
    layout(next);
  }
  function orderNodes(parent: HTMLElement, nodes: HTMLElement[]) { for (let i = 0; i < nodes.length; i++) if (parent.children[i] !== nodes[i]) parent.insertBefore(nodes[i]!, parent.children[i] ?? null); }
  function place(parent: HTMLElement, nodes: HTMLElement[]) { orderNodes(parent, nodes); while (parent.children.length > nodes.length) parent.lastElementChild!.remove(); }
  const corner = document.createElement('th'); corner.rowSpan = 2; corner.setAttribute(SHEET.corner, ''); pin(corner, 0); freeze(corner, 0); corner.setAttribute('aria-label', 'Rows'); groupRow.append(corner);
  const metaHeads = allMeta.map(m => { const th = document.createElement('th'); th.textContent = m.label; th.rowSpan = 2; th.scope = 'col'; th.dataset.columnId = m.id; th.setAttribute(SHEET.columnHeading, ''); th.dataset.hubbleColumn = m.id; groupRow.append(th); return th; });
  const metaHeadById = new Map(allMeta.map((m, index) => [m.id, metaHeads[index]!])), metaHead = (id: string) => metaHeadById.get(id)!;
  const gutter = document.createElement('col'); gutter.style.width = numberWidth + 'px'; tracks.prepend(gutter);
  // Columns, headers and cells for a setting are only made once that setting is shown, so hundreds of unused ones cost nothing.
  const trackFor = (id: string) => { let col = trackMap.get(id); if (!col) trackMap.set(id, col = document.createElement('col')); return col; };
  const fieldHeader = (field: Field) => { let th = fieldHeaders.get(field.id); if (!th) { th = document.createElement('th'); th.scope = 'col'; th.textContent = field.label; th.dataset.columnId = field.id; th.setAttribute(SHEET.columnHeading, ''); th.dataset.hubbleColumn = field.id; fieldHeaders.set(field.id, th); } return th; };
  const labelHead = (id: string) => { let th = labelHeads.get(id); if (!th) { th = document.createElement('th'); th.scope = 'row'; th.className = 'setting-label'; th.setAttribute(SHEET.columnHeading, ''); freeze(th, 0); th.textContent = settingLabel(id) ?? id; th.dataset.settingLabel = id; labelHeads.set(id, th); } return th; };
  function cellFor(rowId: string, columnId: string) {
    let cell = cells.get(rowId + '/' + columnId);
    if (!cell) { cell = document.createElement('td'); cell.dataset.rowId = rowId; cell.dataset.settingId = columnId; cell.setAttribute('role', 'gridcell'); cells.set(rowId + '/' + columnId, cell); }
    return cell;
  }
  for (const group of groups) {
    const th = document.createElement('th'); th.scope = 'colgroup'; th.className = 'setting-group'; th.dataset.groupId = group.id; const slot = document.createElement('div'); th.append(slot); groupHeaders.set(group.id, th); groupRow.append(th);
    const track = document.createElement('col'), header = document.createElement('th'); header.setAttribute('aria-hidden', 'true');
    placeholders.set(group.id, { track, header, cells: new Map() });
    const row = document.createElement('tr'), filler = document.createElement('td'); filler.setAttribute('aria-hidden', 'true'); sectionRows.set(group.id, { row, filler });
  }
  for (const m of allMeta) { const row = document.createElement('tr'); row.dataset.settingId = m.id; identityRows.set(m.id, row); }
  function settingRow(id: string) { let row = settingRows.get(id); if (!row) { row = document.createElement('tr'); row.dataset.settingId = id; settingRows.set(id, row); } return row; }

  /** Turns what the shared controls hand over into plan edits: the Master row fans out, a name is also staged for the unit, numbers are checked. */
  function submit(edits: readonly SpreadsheetEdit[], expected?: string, keepSame = false): boolean {
    const changes: CellEdit[] = [], claimed = new Set<string>();
    let selection: Set<string> | undefined, refused = false;
    // `blank` keeps an emptied input label blank (owner decision 28). A blank label and one with nothing staged both read as
    // empty, so going from one to the other is a change too.
    const add = (rowId: string, columnId: string, value: string, from?: string, blank = false) => {
      const key = rowId + '/' + columnId, before = from ?? valueOf(store.shown, rowId, columnId);
      if (claimed.has(key)) return;
      if (value === before && blank === isBlank(store.shown, rowId, columnId)) {
        // Putting back what the plan holds is no change to save, but it settles a refused draft the cell shows: a fill, a
        // paste or a pick that lands there replaces what was refused, as typing over it does. Before, it was dropped and the
        // refused value stayed with its red outline.
        if (store.invalid.has(key)) store.discard(rowId, columnId);
        return;
      }
      claimed.add(key); changes.push({ rowId, columnId, value, expected: before, ...(blank ? { blank } : {}) });
    };
    // Decision 39: a name cleared now keeps the unit's own name beside it, so a later rename at the unit can be told from it. A
    // name already blank keeps what it has; typing a name takes it away (applyMutation drops it then too), and a blank's mark to
    // take a new unit's first name (decision 45) with it, both named so that Undo of the typed name puts them back.
    const keepCleared = (row: Row, fieldId: string, typed: string) => {
      const unit = row.unit!, now = valueOf(store.shown, row.id, clearedFrom(fieldId));
      const blank = fieldId === 'unit-name' ? blankName(unit) : blankLabel(unit, fieldId);
      add(row.id, clearedFrom(fieldId), typed ? '' : blank ? now : clearedName(observed(), unit, fieldId));
      if (typed) add(row.id, followFrom(fieldId), '');
    };
    const stage = (row: Row, field: Field, typed: string, from?: string) => {
      const checked = normalize(seen(row), field, typed);
      if ('error' in checked) { refused = true; store.refuse({ rowId: row.id, columnId: field.id, value: typed, expected: from ?? staged(row, field.id) }, checked.error); return; }
      // An input label emptied here, by Delete or an emptied edit, stays blank, and nothing goes to the unit, which can't
      // hold a blank one: it keeps its own (owner decision 28).
      if (!checked.value && row.kind === 'unit' && (labelFieldIds as readonly string[]).includes(field.id)) { add(row.id, field.id, '', from, true); keepCleared(row, field.id, ''); return; }
      if (row.kind === 'unit' && (labelFieldIds as readonly string[]).includes(field.id)) keepCleared(row, field.id, checked.value);
      // Putting back what the unit already has is not a change to send.
      add(row.id, field.id, !keepSame && checked.value === seen(row)?.values[field.id] ? '' : checked.value, from);
    };
    for (const edit of edits) {
      // An edit already open when its unit drops offline still saves. Only an open editor passes `expected`.
      const row = rowById.get(edit.rowId), cell = cellValue(edit); if (!row || !cell || (cell.readOnly && expected === undefined)) continue;
      const field = fieldById.get(edit.columnId);
      if (edit.columnId === 'master-tick') {
        selection ??= ticked();
        const on = edit.value === 'TRUE';
        for (const target of row.kind === 'master' ? tickable() : [row]) if (on) selection.add(target.id); else selection.delete(target.id);
      } else if (row.kind === 'master') {
        if (masterEdits(field)) for (const target of editedRows()) if (!fieldCell(target, field).readOnly) stage(target, field, edit.value);
      } else if (edit.columnId === 'unit-simulated' && row.unit) {
        const on = edit.value === 'TRUE', unit = row.unit;
        add(row.id, 'unit-simulated', on ? 'TRUE' : 'FALSE');
        // Turning a simulated unit back into a real one keeps what was set on it, as presets for the real unit.
        // A name cleared in Hubble stays blank, so the name the simulated unit had isn't staged for the real one.
        if (!on && isSimulated(unit)) for (const [rowId, values] of Object.entries(unitObservation(observed(), unit)?.changes ?? {})) for (const [fieldId, value] of Object.entries(values)) if (!valueOf(store.shown, rowId, fieldId) && !(rowId === unit.id && (fieldId === nameField.id ? blankName(unit) : blankLabel(unit, fieldId)))) add(rowId, fieldId, value);
      } else if (edit.columnId === 'unit-mode' && row.unit) {
        // Delete leaves the Mode unset, which is what a new unit holds: a unit with none is planned as HD/SD 4 Ch
        // (plannedMode), and the cell shows that. Nothing is refused.
        if (edit.value === '') { add(row.id, 'unit-mode', ''); continue; }
        const mode = modeValue(edit.value);
        if (!mode) { refused = true; store.refuse({ rowId: row.id, columnId: 'unit-mode', value: edit.value, expected: row.unit.values['unit-mode'] ?? '' }, 'Choose HD/SD 4 Ch or 4K/UHD 1 Ch.'); continue; }
        add(row.id, 'unit-mode', mode);
      } else if (edit.columnId === 'unit-name') {
        const checked = normalize(seen(row), nameField, edit.value);
        if ('error' in checked) { refused = true; store.refuse({ rowId: row.id, columnId: 'unit-name', value: edit.value, expected: row.unit!.values['unit-name'] ?? '' }, checked.error); continue; }
        add(row.id, 'unit-name', edit.value);
        add(row.id, nameField.id, live(row) && edit.value === unitObservation(observed(), row.unit!)?.name ? '' : edit.value);
        keepCleared(row, 'unit-name', edit.value);
      } else if (field) stage(row, field, edit.value, expected);
      else add(row.id, edit.columnId, edit.value, expected);
    }
    if (selection) { const before = masterSelection(store.shown), next = [...selection]; if (next.length !== before.length || next.some(id => !before.includes(id))) store.submit(masterChange(store.shown, next), false); }
    if (!changes.length) return !refused;
    // A new address or the Simulated tick puts another unit on a row: its blank names give way to that unit's (decision 45).
    const accepted = store.submit({ kind: 'edit', edits: anotherUnitEdits(store.shown, changes) });
    if (accepted) options.onEdited?.(changes);
    return accepted && !refused;
  }
  // The shared controls take a column's fill and name, but across channels it's the setting that decides them.
  function channelColumns(): SpreadsheetColumn[] {
    const open = active && settingLabel(active.columnId);
    return shownRows().map(row => ({ id: row.id, label: row.id === active?.rowId && open ? open : rowName(row), fill: 'copy' as const }));
  }
  // A channel's heading names it, so a blank name gives way to the unit's place and the channel's input.
  const rowName = (row: Row) => row.kind === 'master' ? 'Master' : row.channel === null || kind === 'setup' ? unitCalled(row.unit!) : unitCalled(row.unit!) + ' · ' + labelTitle(observed(), row.unit!, row.channel);
  const columnsNow = (): SpreadsheetColumn[] => [...meta.map(m => ({ id: m.id, label: m.label, fill: m.fill })), ...shownFields().map(f => ({ id: f.id, label: f.label, fill: 'copy' as const }))];
  controls = await mountSpreadsheetControls({
    // The grids carry data-hubble-sheet (ui/index.html). Hubble owns the editor of a text cell, and draws the sheet at the tab's
    // text size (the toolbar's, frontend.ts).
    root: table, viewport, extendedEditing: true, workbookEditing: true, cellEditor: true,
    ...(sized === undefined ? {} : { textSize: sized }),
    getRows: () => flipped() ? columnsNow().map(c => c.id) : shownRows().map(r => r.id),
    getColumns: () => flipped() ? channelColumns() : columnsNow(),
    cellStates: true,
    getCell: address => showing() ? stated(position(address)) : null,
    // Hubble's text editor opened on a cell: what that cell held then is what a value typed in it expects.
    onEditStart({ address, by }) {
      const at = position(address);
      typed = by === 'text' && showing() ? { address: at, expected: valueOf(store.shown, at.rowId, at.columnId), shown: cellValue(at)?.value ?? '' } : undefined;
    },
    onEditEnd() { typed = undefined; },
    onEdit(batch) {
      const edits = batch.edits.map(position);
      // A value typed in Hubble's editor expects what the cell held when the editor opened. Leaving it unchanged is no edit,
      // even if the unit has moved on since, except on a cell drawn refused (`invalid`): there Hubble reports Enter or Tab
      // unchanged, so Enter, Enter sends the refused value again, as Try saving again in the cell's menu does. The Master row
      // and a unit's name fan out, so they expect what each target holds.
      const open = batch.source === 'text' && edits.length === 1 && typed && addressKey(typed.address) === addressKey(edits[0]!) ? typed : undefined;
      if (batch.source === 'text') typed = undefined;
      if (open && edits[0]!.value === open.shown && !store.invalid.has(addressKey(open.address))) return;
      // Typing over a refused value replaces it, also with the value the plan already holds.
      if (batch.source === 'text') for (const edit of edits) if (store.invalid.has(addressKey(edit))) store.discard(edit.rowId, edit.columnId);
      submit(edits, open && rowById.get(open.address.rowId)?.kind !== 'master' && open.address.columnId !== 'unit-name' ? open.expected : undefined);
    },
    onSelection(address) { active = address && position(address); options.onSelect(active); if (flipped()) controls.refresh(); },
    onHistory(direction) { if (active && store.invalid.has(addressKey(active))) { store.discard(active.rowId, active.columnId); return; } store.history(direction === 'redo'); },
    onError: error => options.onError(error.message),
  });
  controlsToDispose.push(controls);
  for (const group of groups) {
    const header = await mountSpreadsheetColumnGroup({
      root: groupHeaders.get(group.id)!.firstElementChild as HTMLElement,
      footer: footOf(group.id).slot,
      getGroup: () => groupDescriptor(group.id),
      onChange(next) { const v = clone(view()); v.expanded[group.id] = next.expanded; v.collapsed[group.id] = [...next.collapsedColumnIds]; v.fields[group.id] = next.columns.map(c => c.id); layout(v); },
      onError: error => options.onError(error.message),
    }); groupControls.set(group.id, header); controlsToDispose.push(header);
  }
  {
    const header = await mountSpreadsheetColumnGroup({ root: identitySlot, footer: footOf(identityLaneId).slot, getGroup: identityDescriptor, onChange() { /* Nothing in this lane collapses. */ }, onError: error => options.onError(error.message) });
    groupControls.set(identityLaneId, header); controlsToDispose.push(header);
  }
  // Every setting this tab can show, for the Columns menu and the search alike: each with its own Show and When collapsed ticks.
  const columnItems = (): SpreadsheetColumnEditorItem[] => orderedGroups().map(id => {
    const group = groupById.get(id)!, off = !!view().hiddenGroups?.includes(id), kept = view().collapsed[id] ?? group.collapsed;
    return { id, label: group.label, expanded: !!view().expanded[id], fields: fieldsOfGroup(id).map(f => ({ id: f.id, label: f.label, visible: !off && !view().hidden.includes(f.id), shownWhenCollapsed: kept.includes(f.id) })) };
  });
  const columnEditor = await mountSpreadsheetColumnEditor({
    root: options.columnEditor,
    getItems: columnItems,
    onVisibilityChange: setVisible,
    onVisibilityChanges: setVisibility,
    onMove(id, beforeId) { move([id], beforeId, fieldById.get(id)?.group ?? 'groups'); },
    // Hubble asks before it clears, then offers Undo and ⌘Z.
    onClearAll: clearAll,
    onExpandedChange(groupId: string, expanded: boolean) { const next = clone(view()); next.expanded[groupId] = expanded; layout(next); followSelection(); },
    onShownWhenCollapsedChanges(changes: readonly { id: string; shownWhenCollapsed: boolean }[]) { layout(withShownWhenCollapsed(view(), changes)); followSelection(); },
  }); controlsToDispose.push(columnEditor);
  /** Return or Escape in the search: the sheet takes the keyboard, standing on a cell that still shows. */
  const focusGrid = () => {
    const rowId = active && shownRows().some(row => row.id === active!.rowId) ? active.rowId : shownRows()[0]?.id;
    if (!rowId) { table.focus(); return; }
    const keep = active && (meta.some(m => m.id === active!.columnId) || shownFields().some(f => f.id === active!.columnId));
    controls.select(position(keep ? { rowId, columnId: active!.columnId } : { rowId, columnId: shownFields()[0]?.id ?? meta[0]!.id }));
  };
  if (options.search) {
    // Hubble's search field: Find marks matching cells, Rows keeps the channels with one, Columns keeps matching settings.
    // It starts on Columns, as this header's column search always has.
    const search = await mountSpreadsheetSearch({
      root: options.search, mode: 'columns', getItems: columnItems,
      onColumns(found) { searchIds = found && new Set(found.fieldIds); render(); followSelection(); },
      grid: () => table,
      // The Master row stands for the ticked channels, so it is not searched; Rows always keeps it.
      getRows: () => rows.filter(row => row.kind !== 'master').map(row => row.id),
      // Find and Rows read the settings this tab shows with no search, beside the names and labels.
      getColumns: () => [...meta.map(m => m.id), ...visibleFields(view(), scope).map(f => f.id)],
      getText: ({ rowId, columnId }) => searchText(rowId, columnId),
      getCellAttributes: address => position(address),
      onRows(rowIds) { searchRows = rowIds && new Set(rowIds); render(); followSelection(); },
      onSelect(address) { controls.select(position(address), undefined, { focus: false }); },
      onFocusGrid: focusGrid,
      onError: error => options.onError(error.message),
    }); controlsToDispose.push(search); searchControls = search;
  }
  /** The cell one of Hubble's editors is open on, if one is open on this sheet. */
  const editing = (): SpreadsheetAddress | undefined => { const open = controls.editing(); return open && position({ rowId: open.rowId, columnId: open.columnId }); };
  /** Sends a refused value again, as typing it again did before Hubble's editor: what the cell shows is what is expected. */
  function retry(rowId: string, columnId: string) {
    const draft = store.invalid.get(rowId + '/' + columnId); if (!draft) return;
    const expected = rowById.get(rowId)?.kind === 'master' || columnId === 'unit-name' ? undefined : valueOf(store.shown, rowId, columnId);
    store.discard(rowId, columnId); submit([{ rowId, columnId, value: draft.edit.value }], expected);
  }
  const menu = await createSpreadsheetContextMenu({ root: table, onError: error => options.onError(error.message) }); controlsToDispose.push(menu);
  table.addEventListener('contextmenu', event => {
    const target = (event.target as Element).closest<HTMLTableCellElement>('td,th'); if (!target) return;
    const row = rowById.get(target.dataset.rowId ?? ''), columnId = target.dataset.settingId;
    const hideId = columnId ?? target.dataset.settingLabel ?? target.dataset.columnId, hideable = !!hideId && fieldById.get(hideId)?.scope === scope && hideId !== nameField.id;
    const unit = row?.unit;
    if (!unit && !hideable) return;
    event.preventDefault();
    const hide = hideable ? [{ id: 'hide', label: 'Hide ' + settingLabel(hideId!)!, run: () => setVisible(hideId!, false) }] : [];
    menu.open({ x: event.clientX, y: event.clientY, label: unit ? rowName(row!) : settingLabel(hideId!)!, items: unit ? [
      { id: 'refresh', label: 'Refresh this FS-HDR', run: () => options.onRefresh(unit.id) },
      ...(columnId ? [{ id: 'edit', label: 'Edit cell', disabled: !!cellValue({ rowId: row!.id, columnId })?.readOnly, run: () => void controls.editCell(position({ rowId: row!.id, columnId })) }] : []),
      // A value the workspace refused is sent again as it is, as Enter, Enter in its cell does.
      ...(columnId && store.invalid.get(row!.id + '/' + columnId)?.refused ? [{ id: 'retry', label: 'Try saving again', run: () => retry(row!.id, columnId) }] : []),
      ...(columnId ? [{ id: 'discard', label: 'Discard invalid draft', disabled: !store.invalid.has(row!.id + '/' + columnId), run: () => store.discard(row!.id, columnId) }] : []),
      ...(hide.length ? [{ separator: true as const }, ...hide] : []),
      ...(kind === 'setup' ? [{ separator: true as const }, { id: 'remove', label: 'Remove this FS-HDR from the plan', danger: true, run: () => options.onRemove(unit.id) }] : []),
    ] : hide });
  });
  // Headers have to be in the sheet before the resize and reorder handles are attached to them.
  render();
  // The host draws these handles on a layer above the sheet and knows nothing of frozen cells,
  // so one whose edge has scrolled underneath them has to drop out.
  function handleIsExposed({ axis, header }: { axis: 'row' | 'column'; header: HTMLElement }) {
    if (header === numberCorner || metaHeads.includes(header as HTMLTableCellElement) || allMeta.some(m => labelHeads.get(m.id) === header)) return true;
    const box = header.getBoundingClientRect(), lastMeta = meta[meta.length - 1]!;
    if (axis === 'column') return box.right > (flipped() ? numberCorner : metaHead(lastMeta.id)).getBoundingClientRect().right + 1;
    return box.bottom > (flipped() ? labelHead(lastMeta.id) : corner).getBoundingClientRect().bottom + 1;
  }
  resize = await mountSpreadsheetResize({
    // Hubble draws the text size without scaling the sheet, so a drag on screen is the pinch zoom alone.
    root: table, viewport, getScale: () => zoomRatio,
    // Hubble's row at the sheet's text size: a row with no height of its own, and the least a resize makes.
    getItems: () => !showing() ? [] : ((rowHeight: number) => flipped() ? [
      { id: settingLabelsId, label: 'setting names', axis: 'column' as const, header: numberCorner, size: view().settingLabelWidth ?? defaultLabelWidth, min: 120, max: 800 },
      ...rows.map(row => ({ id: row.id, label: rowName(row), axis: 'column' as const, header: numberHeads.get(row.id)!, size: view().cameraWidths?.[row.id] ?? defaultChannelWidth, min: 96, max: 800 })),
      ...columnsNow().map(c => ({ id: c.id, label: c.label, axis: 'row' as const, header: labelHead(c.id), size: Math.max(rowHeight, view().settingHeights?.[c.id] ?? rowHeight), min: rowHeight, max: 200 })),
    ] : [
      ...meta.filter(m => m.resizable).map(m => ({ id: m.id, label: m.label, axis: 'column' as const, header: metaHead(m.id), size: view().widths[m.id] ?? m.width, min: 96, max: 800 })),
      ...shownFields().map(f => ({ id: f.id, label: f.label, axis: 'column' as const, header: fieldHeader(f), size: view().widths[f.id] ?? f.width, min: 96, max: 800 })),
      ...rows.filter(row => row.kind !== 'master').map(row => ({ id: row.id, label: rowName(row), axis: 'row' as const, header: rowNodes.get(row.id)!.cells[0] as HTMLElement, size: Math.max(rowHeight, view().rowHeights[row.id] ?? rowHeight), min: rowHeight, max: 200 })),
    ])(controls.metrics().rowHeight).filter(handleIsExposed),
    onResize(item, size) {
      const next = clone(view());
      if (flipped()) { if (item.axis === 'row') (next.settingHeights ??= {})[item.id] = size; else if (item.id === settingLabelsId) next.settingLabelWidth = size; else (next.cameraWidths ??= {})[item.id] = size; }
      else if (item.axis === 'column') next.widths[item.id] = size; else next.rowHeights[item.id] = size;
      layout(next);
    },
  }); controlsToDispose.push(resize);
  reorder = await mountSpreadsheetReorder({
    root: table, getItems: () => {
      const result: SpreadsheetReorderItem[] = [];
      if (!showing()) return result;
      const isFlippedNow = flipped(), axis = isFlippedNow ? 'row' as const : 'column' as const;
      const settingCells = (f: Field) => rows.map(row => cellFor(row.id, f.id));
      const handleOf = (f: Field) => isFlippedNow ? labelHead(f.id) : fieldHeader(f);
      const visible = shownFields();
      for (const id of shownGroups()) {
        const group = groupById.get(id)!, list = visible.filter(f => f.group === id);
        result.push({ id, label: group.label, axis, scope: 'groups', handle: groupHeaders.get(id)!, elements: [groupHeaders.get(id)!, ...list.flatMap(f => [handleOf(f), ...settingCells(f)])] });
        for (const f of list) result.push({ id: f.id, label: f.label, axis, scope: id, handle: handleOf(f), elements: [handleOf(f), ...settingCells(f)] });
      }
      return result;
    }, onMove: request => move(request.ids, request.beforeId, request.scope), onError: error => options.onError(error.message),
  }); controlsToDispose.push(reorder);
  // Hubble's pan and zoom, with its zoom control in the toolbar, kept for each tab under the tab's ID (sheet-zoom.ts). A grid
  // whose tab is not open is mounted when it is first shown, so no zoom is laid out on a grid that is not drawn.
  // A window shorter than the page keeps the sheet's headings and two rows in the work area, at the zoom the sheet is laid out
  // at (page.css reads --work-area-room). The three grids share the work area; the one drawn writes it.
  const area = viewport.closest<HTMLElement>('.work-area'), room = area ? keepSpreadsheetRoom({ root: table, area, property: '--work-area-room' }) : undefined;
  if (room) controlsToDispose.push(room);
  zoom = sheetZoom({ root: table, viewport, zoomControl: options.zoomControl, onZoom(ratio, laid) { zoomRatio = ratio; room?.zoom(laid); controls.refresh(); resize?.refresh(); reorder?.refresh(); }, onError: error => options.onError(error instanceof Error ? error.message : String(error)) });
  if (showing()) await zoom.show(activeSheetId(store.shown));
  // Two quick presses on a slider move it twice; they do not open the cell for typing. A double press on its number does.
  table.addEventListener('dblclick', event => { if (document.elementFromPoint(event.clientX, event.clientY)?.closest(SLIDER + ', .slider-step')) event.stopImmediatePropagation(); }, { capture: true });
  function ensureRow(row: Row) {
    if (rowNodes.has(row.id)) return;
    const tr = document.createElement('tr'); tr.dataset.rowId = row.id; if (row.kind === 'master') tr.className = 'master-row'; rowNodes.set(row.id, tr);
    const number = document.createElement('th'); number.scope = 'row'; number.setAttribute(SHEET.rowNumber, ''); freeze(number, 0); number.dataset.rowId = row.id; tr.append(number);
    for (const group of groups) { const cell = document.createElement('td'); cell.setAttribute('aria-hidden', 'true'); placeholders.get(group.id)!.cells.set(row.id, cell); }
    channelTracks.set(row.id, document.createElement('col'));
    const numberHead = document.createElement('th'); numberHead.scope = 'col'; numberHead.setAttribute(SHEET.rowNumber, ''); numberHead.dataset.rowId = row.id; numberHeads.set(row.id, numberHead);
  }
  /** Channels in rows: lanes. A lane over the columns that name each row, a gap of bare sheet, then a lane for each section. */
  function layoutRows() {
    const visible = shownFields(), groupOrder = shownGroups();
    const inGroup = (id: string) => visible.filter(f => f.group === id), isEmpty = (id: string) => !inGroup(id).length;
    // How wide a section is with its columns shown: what its + would show, as wide as layout makes a section of those
    // columns (the last one takes up what the header needs). Nothing for a section that opens to no column: every one
    // hidden by hand, or none matching the search.
    const headerNeeds = (id: string, hidden: number) => 56 + Math.ceil(groupById.get(id)!.label.length * 7.5) + (hidden ? 96 : 0);
    const openWidth = (id: string): number | undefined => {
      if (searchIds) return undefined;
      const open = visibleFields({ ...view(), expanded: { ...view().expanded, [id]: true } }, scope).filter(f => f.group === id);
      if (!open.length) return undefined;
      return Math.max(open.reduce((sum, f) => sum + (view().widths[f.id] ?? f.width), 0), headerNeeds(id, fieldsOfGroup(id).length - open.length));
    };
    place(tracks, [gutter, ...meta.map(m => trackFor(m.id)), ...groupOrder.flatMap(id => [gapTrack(id), ...(isEmpty(id) ? [placeholders.get(id)!.track] : inGroup(id).map(f => trackFor(f.id)))])]);
    place(head, [groupRow, fieldRow]);
    // The names of the row's own columns sit beside the setting names, under a lane header of their own.
    place(groupRow, [corner, identityHead, ...groupOrder.flatMap(id => [gapCell('head:' + id, 'th'), groupHeaders.get(id)!])]);
    place(fieldRow, [...meta.map(m => metaHead(m.id)), ...groupOrder.flatMap(id => [gapCell('names:' + id, 'th'), ...(isEmpty(id) ? [placeholders.get(id)!.header] : inGroup(id).map(f => fieldHeader(f)))])]);
    identityHead.colSpan = meta.length;
    // Where each cell is in its lane, for Hubble to draw the planes and the corners.
    const mark = (cell: HTMLElement, words: string) => cell.setAttribute(LANE.cell, words);
    const words = new Map<string, string>();
    mark(identityHead, spreadsheetLaneCell({ column: 0, columns: 1, top: true }));
    for (const [i, m] of meta.entries()) { words.set(m.id, spreadsheetLaneCell({ column: i, columns: meta.length })); mark(metaHead(m.id), words.get(m.id)!); }
    for (const id of groupOrder) {
      const list = inGroup(id);
      mark(groupHeaders.get(id)!, spreadsheetLaneCell({ column: 0, columns: 1, top: true }));
      words.set('group:' + id, spreadsheetLaneCell({ column: 0, columns: 1 }));
      if (isEmpty(id)) mark(placeholders.get(id)!.header, words.get('group:' + id)!);
      for (const [i, f] of list.entries()) { words.set(f.id, spreadsheetLaneCell({ column: i, columns: list.length })); mark(fieldHeader(f), words.get(f.id)!); }
    }
    let width = numberWidth + groupOrder.length * laneGap, offset = numberWidth;
    const lefts = new Map<string, number>();
    for (const m of meta) {
      const w = view().widths[m.id] ?? m.width;
      trackFor(m.id).style.width = w + 'px';
      lefts.set(m.id, offset); offset += w; width += w;
    }
    for (const field of visible) { const w = view().widths[field.id] ?? field.width; trackFor(field.id).style.width = w + 'px'; width += w; }
    // A lane is never narrower than its header needs for the collapse box, the section's name and "+N columns": its last
    // column takes up the difference, on screen only, so a one-column lane keeps its name.
    for (const id of groupOrder) {
      const list = inGroup(id); if (!list.length) continue;
      const total = list.reduce((sum, f) => sum + (view().widths[f.id] ?? f.width), 0), hidden = fieldsOfGroup(id).length - list.length;
      const needed = headerNeeds(id, hidden);
      if (total >= needed) continue;
      const last = list[list.length - 1]!; trackFor(last.id).style.width = (view().widths[last.id] ?? last.width) + needed - total + 'px'; width += needed - total;
    }
    for (const id of groupOrder) {
      const th = groupHeaders.get(id)!, placeholder = placeholders.get(id)!, group = groupById.get(id)!;
      th.scope = 'colgroup'; th.hidden = false; th.colSpan = Math.max(1, inGroup(id).length);
      // A section that shows no column is as wide as Hubble's header for it, and nothing wider (module-spreadsheet-empty-lanes-v1),
      // and never wider than the section open (module-spreadsheet-empty-lane-open-width-v1): Hubble is told how wide its + would
      // make it. A Hubble without the first has no emptyWidth, and the section keeps the strip it had there, held the same way.
      if (isEmpty(id)) { const open = openWidth(id), own = Math.max(180, group.label.length * 8 + 50), w = groupControls.get(id)?.emptyWidth?.(open) || (open ? Math.min(own, open) : own); placeholder.track.style.width = w + 'px'; width += w; }
      groupControls.get(id)?.refresh();
    }
    table.style.width = width + 'px';
    // The two heading rows stay at the top while the rows scroll, and the columns that name each row stay at the left.
    const lastMeta = meta[meta.length - 1]!.id, frozenAt = (id: string, cell: HTMLElement) => freeze(cell, lefts.get(id)!, id === lastMeta);
    for (const cell of groupRow.cells) { pin(cell, 0); if (cell !== corner && cell !== identityHead) unfreeze(cell); }
    freeze(identityHead, numberWidth, true);
    const namesTop = groupRow.offsetHeight;
    for (const cell of fieldRow.cells) pin(cell, namesTop);
    for (const m of meta) frozenAt(m.id, metaHead(m.id));
    const onScreen = shownRows(), numbers = rowNumbers();
    // A line of bare sheet over each unit's rows says which unit they are and how it is.
    const span = meta.length + groupOrder.reduce((total, id) => total + 1 + Math.max(1, inGroup(id).length), 0);
    const bodyRows: HTMLElement[] = [], headed = new Set<string>();
    for (const row of onScreen) {
      if (kind !== 'setup' && row.unit && !headed.has(row.unit.id)) { headed.add(row.unit.id); bodyRows.push(headingRow(row.unit, span)); }
      bodyRows.push(rowNodes.get(row.id)!);
    }
    for (const [id, heading] of unitHeadings) if (!headed.has(id)) { heading.gone = true; heading.controls?.dispose(); heading.row.remove(); unitHeadings.delete(id); }
    place(body, bodyRows);
    const headHeight = head.offsetHeight;
    for (const row of onScreen) {
      const tr = rowNodes.get(row.id)!, first = tr.cells[0] as HTMLTableCellElement;
      tr.style.height = ownHeight(view().rowHeights[row.id]); first.textContent = row.kind === 'master' ? 'All' : String(numbers.get(row.id));
      first.setAttribute('aria-label', rowName(row));
      place(tr, [first, ...meta.map(m => cellFor(row.id, m.id)), ...groupOrder.flatMap(id => [gapCell(row.id + '/gap/' + id), ...(isEmpty(id) ? [placeholders.get(id)!.cells.get(row.id)!] : inGroup(id).map(f => cellFor(row.id, f.id)))])]);
      for (const m of meta) { const cell = cellFor(row.id, m.id); frozenAt(m.id, cell); mark(cell, words.get(m.id)!); }
      for (const id of groupOrder) { if (isEmpty(id)) mark(placeholders.get(id)!.cells.get(row.id)!, words.get('group:' + id)!); else for (const f of inGroup(id)) { const cell = cellFor(row.id, f.id); unfreeze(cell); mark(cell, words.get(f.id)!); } }
      // The Master row stays under the headings while the channels scroll beneath it.
      for (const cell of tr.cells) if (row.kind === 'master') pin(cell, headHeight); else unpin(cell);
    }
    // The strip under each lane: what it holds, and what waits to be sent.
    foot.hidden = false;
    const identityFoot = footOf(identityLaneId).cell; identityFoot.colSpan = meta.length; freeze(identityFoot, numberWidth, true);
    mark(identityFoot, spreadsheetLaneCell({ column: 0, columns: 1, bottom: true }));
    place(footRow, [footCorner, identityFoot, ...groupOrder.flatMap(id => [gapCell('foot:' + id), footOf(id).cell])]);
    for (const id of groupOrder) { const cell = footOf(id).cell; cell.colSpan = Math.max(1, inGroup(id).length); mark(cell, spreadsheetLaneCell({ column: 0, columns: 1, bottom: true })); }
    groupControls.get(identityLaneId)?.refresh();
  }
  /** Channels in columns: one table with the setting names down the left, and no lanes. */
  function layoutColumns() {
    const v = view(), labelWidth = v.settingLabelWidth ?? defaultLabelWidth, onScreen = shownRows(), numbers = rowNumbers();
    const acrossRows = (id: string) => onScreen.map(row => cellFor(row.id, id));
    foot.hidden = true;
    place(tracks, [labelTrack, ...onScreen.map(row => channelTracks.get(row.id)!)]);
    labelTrack.style.width = labelWidth + 'px';
    let width = labelWidth;
    for (const row of onScreen) { const w = v.cameraWidths?.[row.id] ?? defaultChannelWidth; channelTracks.get(row.id)!.style.width = w + 'px'; width += w; }
    table.style.width = width + 'px';
    const heightOf = (id: string) => ownHeight(v.settingHeights?.[id]);
    const plain = (cell: HTMLElement) => { cell.removeAttribute(LANE.cell); unfreeze(cell); unpin(cell); };
    place(head, [numberRow, ...meta.map(m => identityRows.get(m.id)!)]);
    place(numberRow, [numberCorner, ...onScreen.map(row => numberHeads.get(row.id)!)]);
    for (const row of onScreen) { const number = numberHeads.get(row.id)!; number.textContent = String(numbers.get(row.id) ?? ''); number.setAttribute('aria-label', rowName(row)); }
    for (const m of meta) { const row = identityRows.get(m.id)!; place(row, [labelHead(m.id), ...acrossRows(m.id)]); row.style.height = heightOf(m.id); }
    const list = shownFields(), bodyRows: HTMLElement[] = [];
    for (const id of shownGroups()) {
      const section = sectionRows.get(id)!, th = groupHeaders.get(id)!;
      th.scope = 'rowgroup'; th.hidden = false; th.colSpan = 1; section.filler.colSpan = Math.max(1, onScreen.length);
      // A section's name stays at the left with the setting names under it.
      th.removeAttribute(LANE.cell); unpin(th); freeze(th, 0);
      place(section.row, onScreen.length ? [th, section.filler] : [th]); bodyRows.push(section.row); groupControls.get(id)?.refresh();
      for (const field of list.filter(f => f.group === id)) { const row = settingRow(field.id); place(row, [labelHead(field.id), ...acrossRows(field.id)]); row.style.height = heightOf(field.id); bodyRows.push(row); for (const cell of acrossRows(field.id)) plain(cell); unpin(labelHead(field.id)); }
    }
    place(body, bodyRows);
    // The channel numbers, names and labels stay at the top the way their columns stay at the left with channels in rows.
    let top = 0;
    for (const row of [numberRow, ...meta.map(m => identityRows.get(m.id)!)]) {
      for (const cell of row.cells) { cell.removeAttribute(LANE.cell); pin(cell, top); if (cell.classList.contains('setting-label')) freeze(cell, 0); else unfreeze(cell); }
      top += row.offsetHeight;
    }
  }
  function followSelection() {
    if (!active || !rowById.has(active.rowId)) return;
    const shownOnTab = meta.some(m => m.id === active!.columnId) || shownFields().some(f => f.id === active!.columnId);
    // A channel Rows hides hands the selection to the first one it shows.
    const rowId = shownRows().some(row => row.id === active!.rowId) ? active.rowId : shownRows()[0]?.id;
    if (!rowId) return;
    controls.select(position(shownOnTab ? { rowId, columnId: active.columnId } : { rowId, columnId: meta[0]!.id }), undefined, { focus: false });
  }
  /**
   * The open tab's text size, given to Hubble only when it changed: another tab, another window's size, an Undo or a refused save.
   * The toolbar draws a press itself, before the size is saved.
   */
  function drawTextSize() {
    const size = view().textSize;
    if (size === sized) return;
    sized = size; controls.setTextSize(size ?? controls.metrics().baseTextSize);
  }
  function render() {
    if (disposed) return;
    if (!showing()) { if (wasShowing) { wasShowing = false; resize?.refresh(); reorder?.refresh(); } return; }
    wasShowing = true;
    // The tab open in this grid gets its own zoom, laid out before the grid is next drawn.
    void zoom?.show(activeSheetId(store.shown));
    drawTextSize();
    const flip = flipped();
    table.dataset.orientation = flip ? 'columns' : 'rows';
    table.toggleAttribute(LANE.grid, laned());
    // The Master row and its ticks are always on a settings sheet with channels in rows.
    masterShown = mastered();
    meta = allMeta.filter(m => m.id !== 'master-tick' || masterShown);
    rows = [...(masterShown ? [masterRow] : []), ...rowsFor(store.shown, observed(), kind)]; rowById = new Map(rows.map(row => [row.id, row]));
    for (const [id, element] of rowNodes) if (!rowById.has(id)) {
      element.remove(); rowNodes.delete(id);
      for (const [key, cell] of cells) if (cell.dataset.rowId === id) { dropSlider(key); cell.remove(); cells.delete(key); }
      for (const placeholder of placeholders.values()) placeholder.cells.delete(id);
      for (const [key, gap] of gapCells) if (key.startsWith(id + '/gap/')) { gap.remove(); gapCells.delete(key); }
      channelTracks.get(id)?.remove(); channelTracks.delete(id); numberHeads.get(id)?.remove(); numberHeads.delete(id);
    }
    for (const row of rows) ensureRow(row);
    if (flip) layoutColumns(); else layoutRows();
    const visible = shownFields(), columnIds = [...meta.map(m => m.id), ...visible.map(f => f.id)], selection = ticked();
    for (const row of shownRows()) {
      const current = seen(row), online = live(row);
      rowNodes.get(row.id)!.dataset.selected = String(masterShown && row.kind === 'channel' && selection.has(row.id));
      for (const id of columnIds) {
        const cell = cellFor(row.id, id), address = { rowId: row.id, columnId: id };
        cell.dataset.hubbleRow = flip ? id : row.id; cell.dataset.hubbleColumn = flip ? row.id : id;
        const field = cellValue(address), invalid = store.invalid.get(addressKey(address)), definition = id === 'unit-name' ? nameField : fieldById.get(id);
        cell.setAttribute('aria-readonly', String(!field || !!field.readOnly));
        cell.toggleAttribute('aria-invalid', !!invalid); if (invalid) cell.setAttribute('aria-invalid', 'true');
        cell.setAttribute('aria-label', (settingLabel(id) ?? id) + (flip ? ' for ' + rowName(row) : '') + (invalid ? ': ' + invalid.message : ''));
        // `data-pending` says to the browser checks (tools/qa-*.mjs) which cells wait; Hubble draws the state from getCell.
        let pending = false;
        const known = online || !!current?.planned;
        if (row.kind === 'master') pending = masterEdits(definition) && editedRows().some(target => { const value = staged(target, definition.id); return !!value && value !== seen(target)?.values[definition.id]; });
        else if (definition) { const value = staged(row, definition.id); pending = known && !!value && value !== current?.values[definition.id]; }
        cell.dataset.pending = String(pending);
        if (field?.kind === 'boolean' && !invalid) { if (!cell.firstElementChild?.hasAttribute('data-hubble-boolean')) { const slot = document.createElement('span'); slot.setAttribute('data-hubble-boolean', ''); cell.replaceChildren(slot); } continue; }
        const slider = !invalid && !!sliderRange(address);
        if (slider) { showSlider(cell, address); continue; }
        dropSlider(addressKey(address));
        const from = row.kind === 'master' && definition ? seen(editedRows().find(target => !fieldCell(target, definition).readOnly) ?? row) : current;
        // A cell that stands for channels that differ is left empty: Hubble writes Mixed in it.
        const text = invalid?.edit.value ?? (field?.mixed ? '' : id === 'unit-mode' && field && !field.readOnly ? modeLabel(field.value) : definition && id !== 'unit-name' ? displayValue(observed(), from, definition, field?.value ?? '') : field?.value ?? '');
        // An empty cell that can be filled in holds Hubble's dash. Text is written only where it differs from what is drawn.
        if (!text && field && !field.readOnly && !field.mixed && !field.blank) { if (!cell.firstElementChild?.hasAttribute(SHEET.cellEmpty)) { const dash = document.createElement('span'); dash.setAttribute(SHEET.cellEmpty, ''); cell.replaceChildren(dash); } }
        else if (cell.childElementCount || cell.textContent !== text) cell.textContent = text;
      }
    }
    controls.refresh(); resize?.refresh(); reorder?.refresh(); columnEditor.refresh(); refreshSearchSoon();
    const nowShowing = activeSheetId(store.shown) + '/' + table.dataset.orientation;
    if (nowShowing !== shownLayout) { shownLayout = nowShowing; followSelection(); }
  }
  /**
   * While a batch of send replies is applied, the grid draws once on the next frame instead of once per change. Redrawing
   * forty units' rows takes tens of milliseconds, and Send all to 160 channels drew 320 times and held the page for ten
   * seconds. The frame comes before the next paint, so nothing shows later; edits outside a batch still draw at once.
   */
  let batching = 0, drawQueued = false;
  const drawSoon = () => { if (drawQueued) return; drawQueued = true; requestAnimationFrame(() => { drawQueued = false; render(); }); };
  const unsubscribe = store.subscribe(() => { if (batching) drawSoon(); else render(); });
  render();
  return { kind, refresh: render, refreshSoon: drawSoon, batch<T>(run: () => T): T { batching++; try { return run(); } finally { batching--; drawSoon(); } }, select: (address: SpreadsheetAddress) => controls.select(position(address)), get active() { return active; }, get editing() { return editing(); }, metrics: () => controls.metrics(), getValue: (address: SpreadsheetAddress) => cellValue(address), dispose() { disposed = true; clearTimeout(searchRefresh); unsubscribe(); for (const key of [...sliders.keys()]) dropSlider(key); for (const heading of unitHeadings.values()) { heading.gone = true; heading.controls?.dispose(); } zoom?.dispose(); for (const control of controlsToDispose.reverse()) control.dispose(); } };
}
