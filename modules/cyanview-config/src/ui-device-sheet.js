  // The Devices tab as one sheet: a row per controller with its addresses as columns. Each LAN address has a lane of
  // its own, with the button that adds or removes it for that device (asked Dec 15, 2026: "i need to be able to add and
  // delete Lan IPs and each LAN ip shoud be in its own lane"). WAN settings fold away behind their own group. A device is added by typing its IP in the last row,
  // and found devices list under the managed ones, each with its own Add. It replaced a card per
  // device, and its edits still go through the same LAN rows and sends those cards used.
  // The remove button sits beside the name, where it is on the camera sheets.
  // `widths` are the columns dragged to a width of their own, and `kept` what each lane shows while it is collapsed
  // where that was chosen, by lane (asked Dec 14, 2026: "in the entire module i need to be able to set when collapsed
  // and also on devices i can't set the colluumn width"). `deviceOpen` and `stateOpen` are false while those lanes are
  // collapsed. All are kept on this Mac with the page's place (page-view), as wanOpen is: not in the project.
  // `hidden` are the columns whose Show is unticked in the Columns list (ui-device-grid.js).
  const deviceSheet = { wanOpen: false, sort: null, widths: {}, kept: {}, hidden: [] };
  const deviceColumnHidden = id => !deviceFrozenColumns.includes(id) && (deviceSheet.hidden ?? []).includes(id);
  // A LAN address's lane has its address and nothing to fold away, so it is always open.
  const deviceLaneOpen = lane => lanIndex(lane) >= 0 ? true : lane === 'wan' ? deviceSheet.wanOpen === true : deviceSheet[lane + 'Open'] !== false;
  // What a lane keeps while collapsed unless it was chosen: WAN its summary, Device its serial and status (the number
  // and name are frozen and always stay), State its cameras and Sync. Hubble gives a lane its collapse box and its
  // Shown when collapsed menu only when collapsing hides something.
  const deviceLaneKeptDefault = { device: ['serial', 'status'], wan: ['wan'], state: ['cameras', 'sync'] };
  const deviceLaneKept = lane => lanIndex(lane) >= 0 ? [lane] : Array.isArray(deviceSheet.kept?.[lane]) ? deviceSheet.kept[lane] : deviceLaneKeptDefault[lane] ?? null;
  let selectedDeviceId = '', deviceAddNote = '', deviceAddBusy = false;
  // Text committed while its device was mid-send waits here, and goes in when the send finishes.
  const heldDeviceEdits = new Map();
  // Every LAN address a device has gets a lane (Nov 23, 2026: a third address, and one a failed change left
  // behind, were on the device and nowhere on the sheet). There is always one empty lane more than the device
  // with the most, to add another address in. A lane is named as its address column is (lan1, lan2, …), and holds
  // that column and the one with the device's button for it (lan1Action, …).
  const lanColumnLimit = 8;
  const lanField = index => 'lan' + (index + 1);
  const lanIndex = field => /^lan[1-9]\d*$/.test(field) ? Number(field.slice(3)) - 1 : -1;
  const lanLabel = index => index ? 'LAN IP ' + (index + 1) : 'LAN IP';
  const lanActionField = index => lanField(index) + 'Action';
  const lanActionIndex = field => /^lan[1-9]\d*Action$/.test(field) ? Number(field.slice(3, -6)) - 1 : -1;
  // The columns that hold a button of the page's own and are no cell of Hubble's sheet.
  const deviceButtonColumn = id => id === 'remove' || lanActionIndex(id) >= 0;
  function lanColumnCount() {
    const most = devices.reduce((count, d) => Math.max(count, deviceNetwork(d).lan.length), 0);
    return Math.min(lanColumnLimit, Math.max(2, most + 1));
  }
  /** The LAN lanes the sheet shows now, by id: one for each address of the device with the most, and one more. */
  const lanLaneIds = () => Array.from({ length: lanColumnCount() }, (_, index) => lanField(index));
  const deviceGroups = {
    wan: { label: 'WAN settings', open: [['wanMode', 'Mode', 96], ['wanIp', 'WAN IP', 158], ['gateway', 'Gateway', 130], ['dns1', 'DNS 1', 122], ['dns2', 'DNS 2', 122]], closed: [['wan', 'WAN', 150]] },
  };
  const deviceSortable = { has: field => ['row', 'name', 'type', 'serial', 'status', 'base', 'wan', 'wanIp', 'connected', 'cameras'].includes(field) || lanIndex(field) >= 0 };

  function deviceNetwork(d) {
    const rows = lans.filter(row => row.device === d.id), wans = rows.filter(row => row.type === 'WAN' && !row.readOnly);
    // Every address the device has that isn't its own base address or its WAN, in the order it lists them. A blank
    // entry is among them. The WAN is the one the device itself keeps, which it marks as not deletable.
    // A blank entry comes after the addresses, so the first column is always an address when the device has one.
    const listed = rows.filter(row => row.type !== 'WAN' && !row.readOnly);
    return { lan: [...listed.filter(row => !row.blank), ...listed.filter(row => row.blank)], wan: wans.find(row => row.noDelete) ?? wans[0] };
  }
  // An address taken off the device: it waits under Not sent like any other address change.
  const lanRemoving = row => row?.operation === 'Delete';
  function stageLanRemoval(row) {
    if (!row || row.jobs || lanRemoving(row)) return;
    Object.assign(row, { planned: '', operation: 'Delete', pending: true, result: 'Pending', revision: (row.revision || 0) + 1 });
    row.dirty.add('planned');
  }
  const plainAddress = value => String(value ?? '').split('/')[0];
  // A controller's own web page, opened in Safari from its address. A module page can't open a window
  // itself, so it asks the module to. An address that isn't one yet stays plain text.
  const openableAddress = value => { const address = plainAddress(value).trim(); return moduleBridge?.openDevicePage && ipv4(address) ? address : ''; };
  // An address that is only shown is the link.
  function pageLink(value, name) {
    const address = openableAddress(value);
    if (!address) return '<span class="hc-mono hc-muted">' + esc(value || '') + '</span>';
    return '<button type="button" class="hc-ip-link" data-hubble-link data-hubble-key="open-page:' + esc(address) + '" data-action="open-device-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + name + ' at ' + address + ' in Safari') + '" data-hubble-tip="' + esc('Open ' + address + ' in Safari') + '">' + esc(address) + '</button>';
  }
  // An address that can be typed over keeps its box. A small button beside it opens the address the device has now.
  // The button never takes the keyboard: Tab still goes from one box to the next, and a box being typed in keeps its caret.
  function pageOpener(row, name) {
    const address = openableAddress(row?.current);
    return address ? '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="open-device-page:' + esc(address) + '" type="button" class="hc-ip-open" tabindex="-1" data-action="open-device-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + name + ' at ' + address + ' in Safari') + '" data-hubble-tip="' + esc('Open ' + address + ' in Safari') + '">' + icon('external-link') + '</button>' : '';
  }
  // A press on it keeps the keyboard where it was.
  root.addEventListener('mousedown', event => { if (event.target.closest?.('.hc-ip-open')) event.preventDefault(); });
  const pagesOpening = new Set();
  async function openDevicePage(address) {
    // A second click while Safari is still coming up would open the page twice.
    if (!openableAddress(address) || pagesOpening.has(address)) return;
    pagesOpening.add(address);
    try { await moduleBridge.openDevicePage(address); }
    catch (error) { failureToast(error.message || 'Could not open ' + address); }
    finally { pagesOpening.delete(address); }
  }
  function deviceConnectedOn(d) {
    const address = d.address || d.base;
    if (d.online === false || d.online == null) return '—';
    if (address === d.base) return 'Base';
    const index = deviceNetwork(d).lan.findIndex(row => plainAddress(row.current) === address);
    return index < 0 ? address : index ? 'LAN IP ' + (index + 1) : 'LAN IP';
  }
  function deviceSyncText(d) {
    const rows = lans.filter(row => row.device === d.id);
    if (rows.some(row => row.jobs > 0)) return 'Sending';
    const failed = rows.find(row => row.pending && !['Pending', 'In sync', 'Verified', 'Sending', 'Verifying'].includes(row.result));
    if (failed) return failed.result;
    // A change the device does not have yet is Not sent, and Pending while the device itself is the reason, as Hubble's tag
    // in its cells says (owner decision 61). These are the words shown: deviceSyncMarkup draws both itself and never passes
    // them to resultMark, where the result Pending reads Not sent.
    return rows.some(row => row.pending) ? (d.online === false ? 'Pending' : 'Not sent') : d.online ? 'In sync' : '—';
  }
  // A clear under way says how it is going here instead (ui-box-clear.js).
  function deviceSyncMarkup(d) {
    const text = deviceSyncText(d);
    if (text === 'Not sent') return '<span data-hubble-tag data-tone="attention">Not sent</span>';
    if (text === 'Pending') return '<span data-hubble-tag data-tone="attention" data-hubble-tip="' + esc('Not sent. Waiting for ' + d.name) + '">Pending</span>';
    return resultMark(text);
  }
  const deviceCameraCount = d => cameras.filter(camera => camera.device === d.id).length;
  // What is on the device itself. A camera of the project that only waits to be sent to it is not: Clear has nothing
  // of it to delete, and no longer takes it out of the project.
  const deviceCamerasOnIt = d => cameras.filter(camera => camera.device === d.id && (camera.elementKey || camera.createState)).length;
  function deviceSortValue(d, field) {
    const net = deviceNetwork(d);
    return String({
      row: String(deviceNumber(d.number) ?? '').padStart(3, '0'), name: d.name, type: d.kind, serial: d.serial, status: d.online ? '1 Online' : d.online === false ? '2 Offline' : '3', base: d.base,
      ...(lanIndex(field) >= 0 ? { [field]: plainAddress(net.lan[lanIndex(field)]?.planned) } : {}), wan: net.wan ? (net.wan.dhcp ? 'DHCP' : plainAddress(net.wan.planned)) : '',
      wanIp: net.wan && !net.wan.dhcp ? plainAddress(net.wan.planned) : '', connected: deviceConnectedOn(d), cameras: String(deviceCameraCount(d)),
    }[field] ?? '');
  }
  // Sorting reorders the devices themselves, so every other list of them follows. RCPs, RIOs and Gateways
  // keep their own sections, so a sort orders each section on its own.
  function sortDevices(field) {
    const previous = deviceSheet.sort, direction = previous?.field === field && previous.direction === 'asc' ? 'desc' : 'asc', sign = direction === 'desc' ? -1 : 1;
    deviceSheet.sort = { field, direction };
    setOrder(orderedDevices().map((d, index) => ({ d, index, value: deviceSortValue(d, field) })).sort((a, b) => {
      const kinds = kindRank(kindOf(a.d)) - kindRank(kindOf(b.d)) || kindOf(a.d).localeCompare(kindOf(b.d));
      if (kinds) return kinds;
      if (!a.value || !b.value) return a.value ? -1 : b.value ? 1 : a.index - b.index;
      return sign * a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: 'base' }) || a.index - b.index;
    }).map(entry => entry.d.id));
  }

  function deviceSheetColumns() {
    // As lanes, the folded WAN column is wide enough for its header's name beside the count of what it hides. Where
    // Hubble draws the Not sent tag, an address column has room for the address beside it.
    const dragged = id => { const width = deviceSheet.widths?.[id]; return typeof width === 'number' && width >= 36 && width <= 640 ? Math.round(width) : null; };
    const widthOf = (id, width) => dragged(id) ?? (id === 'wan' ? 176 : lanIndex(id) >= 0 || id === 'wanIp' ? Math.max(width, 200) : width);
    // Collapsed, a lane shows what it keeps, in the lane's own order. LAN's More stands after its addresses while some
    // device has more of them than are shown.
    const group = name => {
      const of = ([id, label, width], wide = false) => ({ id, label, width: widthOf(id, wide ? 200 : width), group: name });
      if (deviceSheet[name + 'Open']) return deviceGroups[name].open.filter(([id]) => !deviceColumnHidden(id)).map(column => of(column));
      const kept = deviceLaneKept(name), all = [...deviceGroups[name].closed, ...deviceGroups[name].open].filter(([id]) => !deviceColumnHidden(id));
      // A lane told to keep nothing keeps its usual column, or its first, so its header is still there to open it.
      const chosen = all.filter(([id]) => kept.includes(id)), usual = all.filter(([id]) => deviceLaneKeptDefault[name].includes(id));
      return (chosen.length ? chosen : usual.length ? usual : all.slice(0, 1)).map(column => of(column));
    };
    // A LAN address's lane: the address, then the button that adds or removes it for the row's device. An address
    // column unticked in the Columns list takes its lane with it.
    const lanLanes = lanLaneIds().filter(id => !deviceColumnHidden(id)).flatMap(id => [
      { id, label: 'Address', width: widthOf(id, 200), group: id }, { id: lanActionField(lanIndex(id)), label: '', width: 40, group: id }]);
    const plain = lane => {
      const all = deviceLaneColumns[lane].filter(([id]) => !deviceColumnHidden(id)), free = all.filter(([id]) => !deviceFrozenColumns.includes(id));
      const kept = deviceLaneOpen(lane) ? free : free.filter(([id]) => deviceLaneKept(lane).includes(id));
      const shown = new Set((kept.length || lane === 'device' ? kept : free.slice(-1)).map(([id]) => id));
      return all.filter(([id]) => deviceFrozenColumns.includes(id) || shown.has(id)).map(([id, label, width]) => ({ id, label, width: deviceFrozenColumns.includes(id) && id !== 'name' ? width : widthOf(id, width) }));
    };
    return [...plain('device'), ...lanLanes, ...group('wan'), ...plain('state')];
  }
  // Each lane stands apart, with a gap of bare sheet before it, as Configuration's camera sheet draws its lanes (asked
  // Dec 14, 2026: "we need devides to ahve lanes now please"). Until then Device, LAN IP settings, WAN settings and State
  // were one plane of joined groups with a divider between. 12px is HUBBLE_LANE_GAP (DESIGN.md, Spacing), in pixels: the
  // table's width is the sum of its columns'. The gaps are drawn only: they hold nothing, take no keys and are never sorted,
  // sized or listed, so everything else reads deviceSheetColumns().
  function deviceDrawnColumns() {
    const out = [];
    for (const column of deviceSheetColumns()) {
      if (out.length && deviceLaneOf(out.at(-1)) !== deviceLaneOf(column)) out.push({ id: 'gap:' + deviceLaneOf(column), gap: true, label: '', width: 12 });
      out.push(column);
    }
    return out;
  }
  const deviceGapCell = (tag = 'td') => '<' + tag + ' aria-hidden="true" ' + SPREADSHEET_LANE_ATTRIBUTES.gap + (tag === 'th' ? ' data-hubble-pinned' : '') + '></' + tag + '>';
  // Every column of the two lanes that have no summary of their own.
  const deviceLaneColumns = {
    device: [['row', '#', 44], ['name', 'Name', 170], ['remove', '', 40], ['type', 'Type', 82], ['serial', 'Serial', 172], ['status', 'Status', 104], ['base', 'Base IP', 130]],
    state: [['connected', 'Connected on', 116], ['cameras', 'Cameras', 128], ['clearCameras', '', 104], ['sync', 'Sync', 96]],
  };
  // As lanes (ui-device-grid.js) the sheet is one table of groups, each a lane of its own: the columns that name a device,
  // each of its LAN addresses, its WAN, and what it reports. Each group has a header and a footer that Hubble draws.
  const deviceLaneOf = column => column.gap ? 'gap' : column.group ?? (['connected', 'cameras', 'clearCameras', 'sync'].includes(column.id) ? 'state' : 'device');
  // On Hubble's sheet the columns that name a device (#, Name and its remove button) stay put when the sheet scrolls
  // sideways, as the Button Matrix's first lane does. Each is frozen at the width of those before it; Name's remove
  // button is the last, which casts the shadow.
  const deviceFrozenColumns = ['row', 'name', 'remove'];
  function deviceFrozen(column) {
    const at = deviceFrozenColumns.indexOf(column.id);
    if (at < 0) return '';
    const columns = deviceSheetColumns(), left = deviceFrozenColumns.slice(0, at).reduce((sum, id) => sum + (columns.find(item => item.id === id)?.width ?? 0), 0);
    return ' data-hubble-frozen' + (at === deviceFrozenColumns.length - 1 ? '="edge"' : '') + ' style="--hubble-frozen-left:' + left + 'px"';
  }
  // A column's name for the operator, where its heading has no words of its own.
  const deviceColumnName = column => lanIndex(column.id) >= 0 ? lanLabel(lanIndex(column.id)) : lanActionIndex(column.id) >= 0 ? 'Add or remove ' + lanLabel(lanActionIndex(column.id)) : column.label || (column.id === 'clearCameras' ? 'Clear cameras' : 'Remove');
  function deviceLanes(columns) {
    const lanes = [];
    for (const column of columns) { if (column.gap) continue; const id = deviceLaneOf(column); if (lanes.at(-1)?.id !== id) lanes.push({ id, columns: [] }); lanes.at(-1).columns.push(column); }
    return lanes;
  }
  /** An empty place in the markup that a lane's header, footer or heading is moved into once the sheet is drawn. */
  const deviceLaneSlot = key => '<div data-device-lane-slot="' + esc(key) + '"></div>';
  function deviceSheetHeader(columns) {
    const sortHead = column => {
      if (!deviceSortable.has(column.id)) return esc(column.label);
      const active = deviceSheet.sort?.field === column.id;
      return '<button type="button" class="hc-sort-heading" data-hubble-sort="' + (active ? deviceSheet.sort.direction === 'asc' ? 'ascending' : 'descending' : 'none') + '" data-hubble-key="sort-devices:' + column.id + '" data-device-sort="' + column.id + '">' + esc(column.label) + '</button>';
    };
    // As lanes, each group's header is Hubble's, in a cell Hubble draws as the Button Matrix's lane header
    // (data-hubble-lane-header), and every column's name sits in the row under it. Both rows stay at the top of the
    // sheet's scroller as the rows go under them (data-hubble-pinned); the names sit a lane header under it.
    return '<colgroup>' + columns.map(column => '<col' + (column.gap ? ' data-device-gap' : '') + ' style="width:' + column.width + 'px">').join('') + '</colgroup><thead><tr class="cv-lane-heads">' +
      deviceLanes(columns).map((lane, index) => (index ? deviceGapCell('th') : '') + '<th scope="colgroup" class="cv-lane-head" data-hubble-lane-header data-hubble-pinned data-device-group-header="' + lane.id + '" colspan="' + lane.columns.length + '">' + deviceLaneSlot('header:' + lane.id) + '</th>').join('') +
      '</tr><tr class="cv-lane-names">' + columns.map(column => {
        if (column.gap) return '<th aria-hidden="true" ' + SPREADSHEET_LANE_ATTRIBUTES.gap + ' data-hubble-pinned style="--hubble-sheet-pinned-top:var(--hubble-lane-header-height)"></th>';
        const frozen = deviceFrozen(column), pinned = '--hubble-sheet-pinned-top:var(--hubble-lane-header-height)';
        const style = frozen ? frozen.replace(' style="', ' style="' + pinned + ';') : ' style="' + pinned + '"';
        return '<th scope="col" data-device-header="' + column.id + '" data-hubble-column-heading data-hubble-column="' + esc(column.id) + '" data-hubble-pinned' + style + '>' + (column.label ? sortHead(column) : '<span class="hc-visually-hidden">' + esc(deviceColumnName(column)) + '</span>') + '</th>';
      }).join('') + '</tr></thead>';
  }
  function deviceCell(d, column) {
    const net = deviceNetwork(d), id = esc(d.id);
    const held = field => heldDeviceEdits.get(d.id + ':' + field);
    const tip = words => ' data-hubble-tip="' + esc(words) + '"';
    // Every cell but the remove button's is a cell of Hubble's sheet (ui-device-grid.js): it holds its value as text, or an
    // empty slot Hubble draws a control in, and Hubble draws its editor, its states (Not sent, Pending, refused, read-only,
    // the status dot) and its controls. What a cell holds is what getCell says (deviceCellModel).
    const gridCell = deviceButtonColumn(column.id) ? '' : ' data-hubble-row="' + id + '" data-hubble-column="' + esc(column.id) + '"';
    const cell = (content, changed = false, extra = '') => '<td data-device-column="' + column.id + '"' + gridCell + deviceFrozen(column) + (changed || held(column.id) !== undefined ? ' class="hc-changed"' : '') + extra + '>' + content + '</td>';
    const control = (changed = false, extra = '') => cell('<span data-hubble-cell-control></span>', changed, extra);
    // An address on its way off the device stays readable in its cell, struck through, until it is sent. Typing it again keeps it.
    const removingText = (words, tipWords) => cell('<span class="hc-device-removing">' + esc(words) + '</span>', true, tip(tipWords));
    // A value the page refused stays in its cell as it was typed, until it is mended (ui-device-grid.js).
    const refused = deviceRefused.get(d.id + ':' + column.id);
    if (refused) return cell(sheetText(refused.text));
    // One LAN address. A blank entry can't hold an address: its cell is Hubble's button that removes it.
    const lanCell = index => {
      const row = net.lan[index];
      if (row?.blank) return lanRemoving(row) ? removingText('Blank entry', 'This blank entry is removed from ' + d.name + ' when you press Send') : control(!!row.pending, tip('A blank address entry on ' + d.name + ' with nothing set. Remove it.'));
      if (lanRemoving(row)) return removingText(plainAddress(row.current), plainAddress(row.current) + ' is removed from ' + d.name + ' when you press Send. Type it again to keep it.');
      return cell(sheetText(held(column.id) ?? row?.planned) + pageOpener(row, d.name), !!row?.pending);
    };
    switch (column.id) {
      // The device's own number among its kind, which its default name and LAN IP are made from. Typing one renumbers it.
      case 'row': return cell(sheetText(held('row') ?? deviceNumber(d.number) ?? ''), false, tip('Type a number to renumber this ' + (kindSingular[kindOf(d)] ?? 'device')));
      // The project's Master RCP says so on its row. The mark is not part of the name and never takes a click.
      case 'name': return cell('<span class="hc-device-name">' + sheetText(d.name) + '</span>' + (isMasterController(d.id) ? '<span class="hc-master-mark" data-hubble-tag data-master-mark>Master</span>' : ''));
      case 'type': return cell(sheetText(d.kind));
      case 'serial': return cell(sheetText(d.serial), false, boxComesOff(d) ? tip(boxOffTip(d)) : '');
      case 'status': return cell(deviceStatusMarkup(d), false, ' data-device-status="' + id + '"');
      case 'base': return cell(pageLink(d.base, d.name));
      // Folded away, the WAN shows what it will be once sent.
      case 'wan': return cell(net.wan ? (net.wan.dhcp ? esc('DHCP') : !net.wan.planned ? esc('Static') : plainAddress(net.wan.planned).startsWith('10.192.') ? '<span class="hc-setup-inside" data-hubble-tip="This WAN is inside 10.192, the factory network the base addresses use">' + esc(net.wan.planned) + '</span>' : esc(net.wan.planned)) : sheetText(''), !!net.wan?.pending);
      // Hubble's list: DHCP or Static.
      case 'wanMode': return cell(net.wan ? sheetText(held('wanMode') ?? (net.wan.dhcp ? 'DHCP' : 'Static')) : sheetText(''), !!net.wan?.dirty.has('dhcp'));
      case 'wanIp': return cell(net.wan ? sheetText(net.wan.dhcp ? '' : held('wanIp') ?? net.wan.planned) + pageOpener(net.wan, d.name) : sheetText(''), !!net.wan && !net.wan.dhcp && net.wan.dirty.has('planned'));
      case 'gateway': case 'dns1': case 'dns2': return cell(net.wan ? sheetText(held(column.id) ?? net.wan[column.id]) : sheetText(''), !!net.wan?.dirty.has(column.id));
      case 'connected': return cell(deviceConnectedMarkup(d), false, ' data-device-connected="' + id + '"');
      // The cameras a device carries, read-only: a camera is given its device in its own row (ui-prep-assign.js).
      case 'cameras': return cell(sheetText(deviceCamerasText(d)), false, ' data-device-cameras="' + id + '"' + tip(camerasCellReason));
      // Clearing a controller's cameras starts from its own row, after a confirmation.
      case 'clearCameras': return deviceCamerasOnIt(d) ? control(false, tip('Clears cameras on ' + d.name + ', after you choose which')) : cell('');
      case 'sync': return cell(deviceSyncMarkup(d), false, ' data-device-sync="' + id + '"');
      default:
        if (lanIndex(column.id) >= 0) return lanCell(lanIndex(column.id));
        if (lanActionIndex(column.id) >= 0) return cell(lanActionButton(d, lanActionIndex(column.id)));
        return cell('<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="remove-device:' + id + '" type="button" class="hc-row-remove-button" data-action="remove-device" data-id="' + id + '" aria-label="Remove ' + esc(d.name) + ' from this list" data-hubble-tip="Remove ' + esc(d.name) + ' from this list. Nothing is deleted on the device."' + (deviceBusy(d.id) ? ' disabled' : '') + '>' + icon('trash-2') + '</button>');
    }
  }
  // The button beside one LAN address of one device. Where the device has the address it removes it, which waits
  // under Not sent like any other change (an address only typed here just goes); on one waiting to be removed it
  // keeps it after all; and in the device's first empty lane it adds one, by opening that cell to type the address in.
  // A blank entry has Hubble's own Remove in its address cell.
  function lanAction(d, index) {
    const list = deviceNetwork(d).lan, row = list[index], name = lanLabel(index);
    if (row?.blank) return null;
    if (lanRemoving(row)) return { action: 'lan-lane-keep', icon: 'undo-2', label: 'Keep ' + plainAddress(row.current) + ' on ' + d.name, tip: 'Keep ' + plainAddress(row.current) + ' on ' + d.name };
    if (row) { const address = plainAddress(row.planned || row.current); return { action: 'lan-lane-remove', icon: 'trash-2', label: 'Remove ' + address + ' from ' + d.name, tip: row.elementKey ? 'Remove ' + address + ' from ' + d.name + '. It goes when you press Send.' : 'Remove ' + address + '. It was never sent to ' + d.name + '.' }; }
    if (index === list.length) return { action: 'lan-lane-add', icon: 'plus', label: 'Add ' + name + ' to ' + d.name, tip: 'Add another LAN address to ' + d.name };
    return null;
  }
  function lanActionButton(d, index) {
    const item = lanAction(d, index), id = esc(d.id);
    if (!item) return '';
    return '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="' + item.action + ':' + id + ':' + index + '" type="button" class="hc-lan-action" data-action="' + item.action + '" data-id="' + id + '" data-lan-index="' + index + '" aria-label="' + esc(item.label) + '" data-hubble-tip="' + esc(item.tip) + '"' + (deviceBusy(d.id) ? ' disabled' : '') + '>' + icon(item.icon) + '</button>';
  }
  // A press on a LAN address's button. Removing and keeping are the same edits as emptying the cell and typing the
  // address again: they go through the same commit and are a step of the sheet's history, so Command+Z takes them
  // back. The address's cell is selected with the keyboard in the sheet, where that Undo is heard.
  function pressLanAction(action, id, index) {
    const d = device(id), field = lanField(index), row = d ? deviceNetwork(d).lan[index] : null, address = { rowId: id, columnId: field };
    if (!d || deviceBusy(id) || lanAction(d, index)?.action !== action) return;
    if (action === 'lan-lane-add') { deviceGrid?.editCell?.(address); return; }
    const value = action === 'lan-lane-keep' ? row.current : '';
    deviceGrid?.history?.record([{ ...address, value }]);
    commitDeviceCell(id, field, value);
    deviceGrid?.select(address, undefined, { focus: true });
  }
  // The Status cell: the page's dot and word, or the word alone where Hubble draws the dot before it.
  const deviceStatusMarkup = d => esc(connectionText(d.online));
  const deviceConnectedMarkup = d => esc(deviceConnectedOn(d));
  // Discover lists every Cyanview box it can reach, another production's too. One said to be Not ours is left out of
  // what was found, for this project, until its address is typed in the New device row (Dec 12, 2026). Add all only
  // adds: it never clears a box or takes its cameras.
  const foundDevices = () => results.filter(candidate => !devices.some(d => d.serial === candidate.serial) && !notOursControllers.has(candidate.serial));
  // What a redraw leaves in place: the New device box, or the cell around a list or button that is in use. A cell's
  // own value is typed in Hubble's editor, which lies over the sheet and is never redrawn (ui-device-grid.js).
  function deviceSheetFocus() {
    const element = document.activeElement;
    if (!element?.closest?.('[data-role="device-sheet"]') || !element.hasAttribute('data-device-add')) return null;
    return { value: element.value, start: element.selectionStart, end: element.selectionEnd };
  }
  function deviceSheetKept(host) {
    const active = document.activeElement;
    if (!active || !host.contains(active)) return null;
    // The New device box is put away while a lookup runs, as it always has been.
    if (active.hasAttribute('data-device-add')) return { kept: active, find: next => next.querySelector('[data-device-add]:not([disabled])') };
    // A list open on the New device row or beside Add on a found device stays open through a redraw too.
    const held = active.closest('td[data-device-keep]');
    if (!held) return null;
    const found = held.closest('tr[data-device-found]')?.dataset.deviceFound;
    return { kept: held, find: next => next.querySelector(found ? 'tr[data-device-found="' + CSS.escape(found) + '"] td[data-device-keep]' : 'tr.hc-device-add td[data-device-keep]') };
  }
  // While `deviceSheetIfChanged` is set, the sheet is drawn only if what it would draw differs from what was last
  // drawn: a report from the controllers asks for the sheet with nothing changed about three times a second.
  // `deviceSheetSkipped` tells the parts joined in after this one that nothing was drawn, so they don't have Hubble
  // read the sheet again. What is painted in place since the last draw (status, counts) is kept right by
  // paintDeviceSheet, which every report runs. `var`, because those parts come later.
  var deviceSheetIfChanged = false, deviceSheetSkipped = false;
  let deviceSheetDrawn = null;
  // The cells a found row has under Type, Serial, Status and Base IP, for the ones the sheet shows (set by each draw).
  var deviceFoundCells = parts => ['type', 'serial', 'status', 'base'].map(id => '<td>' + parts[id] + '</td>').join('');
  function renderDeviceSheet() {
    deviceSheetSkipped = false;
    const host = $('device-sheet');
    if (!host) return;
    const scroller = host.querySelector('[data-hubble-sheet-scroll]'), left = scroller?.scrollLeft || 0, top = scroller?.scrollTop || 0;
    const focus = deviceSheetFocus(), columns = deviceDrawnColumns(), list = orderedDevices(), found = foundDevices();
    if (selectedDeviceId && !device(selectedDeviceId)) selectedDeviceId = '';
    // A section for each kind, each with its own numbers. The order within it is the list's own.
    // Devices that aren't here yet are rows of their kind too, in number order with the rest while the sheet is in number order.
    const blanks = blankDeviceList(), byNumber = deviceSheet.sort?.field === 'row', down = deviceSheet.sort?.direction === 'desc';
    const kinds = [...new Set([...list.map(kindOf), ...blanks.map(blank => blank.kind)])].sort((a, b) => kindRank(a) - kindRank(b) || a.localeCompare(b));
    const rows = kinds.map(kind => {
      const real = list.filter(d => kindOf(d) === kind).map(d => ({ d, number: deviceNumber(d.number) ?? highestNumber + 1 }));
      const waiting = blanks.filter(blank => blank.kind === kind).sort((a, b) => a.number - b.number).map(blank => ({ blank, number: blank.number }));
      const members = byNumber ? [...real, ...waiting].sort((a, b) => (down ? b.number - a.number : a.number - b.number)) : [...real, ...waiting];
      // As lanes, the line over each kind's rows is a heading Hubble draws, with the way to Defaults after it.
      return '<tr class="hc-device-section" data-device-section="' + esc(kind) + '" data-device-section-count="' + members.length + '"><td colspan="' + columns.length + '" data-hubble-lane-heading><div class="cv-lane-heading-line">' + deviceLaneSlot('heading:' + kind) + '<button type="button" class="hc-ip-link hc-device-section-link" data-hubble-button="quiet" data-action="open-defaults">Defaults</button></div></td></tr>' +
        members.map(({ d, blank }) => blank ? blankDeviceRow(blank, columns) : '<tr data-device-row="' + esc(d.id) + '"' + (d.id === selectedDeviceId ? ' class="hc-device-selected"' : '') + '>' + columns.map(column => column.gap ? deviceGapCell() : deviceCell(d, column)).join('') + '</tr>').join('');
    }).join('');
    // The found rows and the New device row are laid over the Device lane's columns, whichever of them show: a column
    // that is hidden, or that the collapsed lane does not keep, has no cell in them.
    // What follows the Device lane in those rows is one cell over the other lanes, after the Device lane's gap.
    const shownDevice = new Set(columns.filter(column => deviceLaneOf(column) === 'device').map(column => column.id)), afterGap = columns[shownDevice.size]?.gap ? 1 : 0, span = columns.length - shownDevice.size - afterGap;
    const restGap = afterGap ? deviceGapCell() : '';
    deviceFoundCells = parts => ['type', 'serial', 'status', 'base'].filter(id => shownDevice.has(id)).map(id => '<td>' + parts[id] + '</td>').join('');
    // Saved devices a search is checking come first, in the order they were saved.
    // A saved device shows here only once it answers, to be added. Until then it stays in Saved devices, which
    // says how its check went (Nov 21, 2026).
    const saved = savedSearchRows().filter(row => row.candidate), savedSerials = new Set(saved.map(row => savedKey(row.item.serial)));
    const foundRows = saved.map(row => savedSearchRowMarkup(row, span, restGap)).join('') + found.filter(candidate => !savedSerials.has(savedKey(candidate.serial))).map(candidate => '<tr class="hc-device-found" data-device-found="' + esc(candidate.id) + '"><td' + deviceFrozen({ id: 'row' }) + '><span class="hc-muted">+</span></td><td' + deviceFrozen({ id: 'name' }) + '>' + esc(candidate.name || candidate.serial) + '</td><td' + deviceFrozen({ id: 'remove' }) + '></td>' + deviceFoundCells({ type: '<span class="hc-muted">' + esc(candidate.kind || '') + '</span>', serial: '<span class="hc-mono hc-muted">' + esc(candidate.serial) + '</span>', status: '<span data-hubble-tag data-tone="healthy">Found</span>', base: pageLink(candidate.base || candidate.address, candidate.name || candidate.serial) }) + restGap + '<td colspan="' + span + '" data-device-keep="found"><button type="button" class="hc-primary hc-add-found" data-hubble-button="other" data-action="add-found-device" data-id="' + esc(candidate.id) + '" aria-label="Add ' + esc(candidate.name || candidate.serial) + '"' + (deviceAddBusy ? ' disabled' : '') + '>' + icon('plus') + 'Add</button>' + addAndClearButton(candidate) +
      // Not ours stands before Use as…, whose list takes the rest of the cell.
      '<button type="button" class="hc-button hc-not-ours" data-hubble-button="quiet" data-action="hide-found-device" data-id="' + esc(candidate.id) + '" aria-label="' + esc((candidate.name || candidate.serial) + ' is not ours') + '" data-hubble-tip="Not one of this project’s. It is left out of what Discover finds here; type its IP in New device to add it after all."' + (deviceAddBusy ? ' disabled' : '') + '>Not ours</button>' + blankUseAs(candidate) + '</td></tr>').join('');
    // The New device row: what it says, Not here yet (Hubble's select) and the address to add (Hubble's field). Its first
    // cells stay with the frozen columns.
    const addGap = ['serial', 'status'].filter(id => shownDevice.has(id)).length;
    const addBox = '<input data-hubble-field data-hubble-key="device-add" data-device-add placeholder="Type an IP" aria-label="IP address of a device to add" spellcheck="false" autocomplete="off"' + (deviceAddBusy ? ' disabled' : '') + '>';
    const addRow = '<tr class="hc-device-add"><td' + deviceFrozen({ id: 'row' }) + '><span class="hc-muted">+</span></td><td colspan="' + (2 + (shownDevice.has('type') ? 1 : 0)) + '" data-device-keep="add" data-hubble-frozen="edge" style="--hubble-frozen-left:' + deviceFrozen({ id: 'name' }).match(/left:(\d+)px/)[1] + 'px"><span class="hc-muted">New device</span>' + blankAddControl() + '</td>' + (addGap ? '<td colspan="' + addGap + '"></td>' : '') +
      // The address to add stands under Base IP, or leads the rest of the row while Base IP is not shown.
      (shownDevice.has('base') ? '<td>' + addBox + '</td>' + restGap + '<td colspan="' + span + '">' : restGap + '<td colspan="' + span + '">' + addBox + ' ') + '<span class="hc-muted" data-role="device-add-note">' + esc(deviceAddNote || 'Type or paste an IP and press Enter. Hubble finds the device and fills in the row. ' + 'Plan a device adds one to set up ahead.') + '</span></td></tr>';
    // As lanes, what was found on the network has a heading of its own, and a strip under the table counts what it holds.
    const foundHead = foundRows ? '<tr class="hc-device-section" data-device-section="found"><td colspan="' + columns.length + '" data-hubble-lane-heading><div class="cv-lane-heading-line">' + deviceLaneSlot('heading:found') + '</div></td></tr>' : '';
    const foot = '<tfoot><tr class="cv-lane-foots">' + deviceLanes(columns).map((lane, index) => (index ? deviceGapCell() : '') + '<td class="cv-lane-foot" colspan="' + lane.columns.length + '">' + deviceLaneSlot('footer:' + lane.id) + '</td>').join('') + '</tr></tfoot>';
    // The sheet, its scroller and its table are made once and stay, so Hubble's sheet controls and viewport (pinch and
    // ⌘-scroll zoom) stay mounted on them and where the sheet is scrolled is kept. Only the table's rows are drawn again.
    // The scroller is the sheet's one scroller (cv-sheet-fill, guide-layout.css): it scrolls both ways, so the pinned
    // headings stay at its top.
    let table = host.querySelector(':scope > .hc-sheet > [data-hubble-sheet-scroll] > table[data-device-sheet]');
    if (!table) {
      host.innerHTML = '<div class="hc-sheet cv-sheet-fill"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid" data-hubble-sheet data-device-sheet aria-label="Devices"></table></div></div>';
      table = host.querySelector('table[data-device-sheet]');
    }
    const width = columns.reduce((total, column) => total + column.width, 0) + 'px';
    if (table.style.width !== width) table.style.width = width;
    const markup = deviceSheetHeader(columns) + '<tbody>' + rows + foundHead + foundRows + addRow + '</tbody>' + foot;
    if (deviceSheetIfChanged && markup === deviceSheetDrawn && table.tBodies.length) { deviceSheetSkipped = true; return; }
    deviceSheetDrawn = markup;
    const keeping = deviceSheetKept(host), twin = redrawAround(table, markup, keeping?.kept, keeping?.find ?? (() => null));
    // Where the sheet is scrolled stays where it was.
    const scroll = host.querySelector('[data-hubble-sheet-scroll]');
    if (scroll && scroll.scrollLeft !== left) scroll.scrollLeft = left;
    if (scroll && scroll.scrollTop !== top) scroll.scrollTop = top;
    icons();
    if (twin && keeping.kept.tagName === 'TD') {
      // A list or button in this cell has the keyboard. The cell stays and shows what the device has.
      const kept = keeping.kept;
      copyAttributes(kept, twin, ['data-painted']);
      const select = kept.querySelector('select'), other = twin.querySelector('select');
      if (select && other && select.value !== other.value) select.value = other.value;
      for (const button of kept.querySelectorAll('button[data-action]')) {
        const match = twin.querySelector('button[data-action="' + button.dataset.action + '"]');
        if (match && button.disabled !== match.disabled) button.disabled = match.disabled;
      }
    } else if (!twin && focus) {
      // The sheet changed shape under the New device box: it keeps what was typed and its caret.
      const element = host.querySelector('[data-device-add]');
      if (element && !element.disabled) {
        element.value = focus.value;
        element.focus({ preventScroll: true });
        try { element.setSelectionRange(focus.start, focus.end); } catch { /* Nothing to place. */ }
      }
    }
    paintDeviceSheet();
  }
  // Status and counts change without anyone editing, so they are painted in place and typing isn't interrupted.
  // `deviceSheetPainted` says whether the last paint wrote a cell: Hubble's sheet is told only then, or when what it
  // draws from the devices changed (ui-device-grid.js). `var`, because that part is joined in after this one.
  var deviceSheetPainted = false;
  function paintDeviceSheet() {
    deviceSheetPainted = false;
    const host = $('device-sheet');
    if (!host) return;
    // Compared with what was last painted, not with the cell, because icons are drawn in after the
    // markup lands. Redrawing a cell under a click would swallow the click.
    const set = (attribute, id, markup) => { const cell = host.querySelector('[' + attribute + '="' + CSS.escape(id) + '"]'); if (cell && (cell.dataset.painted ?? cell.innerHTML) !== markup) { cell.innerHTML = markup; cell.dataset.painted = markup; deviceSheetPainted = true; } };
    for (const d of devices) {
      set('data-device-status', d.id, deviceStatusMarkup(d));
      set('data-device-connected', d.id, deviceConnectedMarkup(d));
      set('data-device-sync', d.id, deviceSyncMarkup(d));
    }
    for (const row of host.querySelectorAll('tr[data-device-row]')) row.classList.toggle('hc-device-selected', row.dataset.deviceRow === selectedDeviceId);
    icons();
    const found = foundDevices().length;
    setText($('found-summary'), found ? found + ' found' : '');
    const addAll = action('add-all-found');
    if (addAll.hidden !== !found) addAll.hidden = !found;
    if (addAll.disabled !== deviceAddBusy) addAll.disabled = deviceAddBusy;
    setText(addAll.querySelector('[data-add-all-label]'), 'Add all ' + found);
    // Devices that aren't here yet are counted, and said to be that.
    const waitingDevices = blankDeviceList().length, allDevices = devices.length + waitingDevices;
    if (waitingDevices) setTabCount(root.querySelector('#hc-tab-devices'), allDevices);
    releaseHeldDeviceEdits();
  }
  function releaseHeldDeviceEdits() {
    for (const [key, value] of heldDeviceEdits) {
      const id = key.slice(0, key.lastIndexOf(':'));
      if (device(id) && deviceBusy(id)) continue;
      heldDeviceEdits.delete(key);
      setTimeout(() => runDeviceCommit(key, value), 0);
    }
  }
  // Every found device that isn't in the list yet is added in one go.
  async function addAllFound() {
    const found = foundDevices();
    if (!found.length || deviceAddBusy) return;
    selectedResults.clear();
    for (const candidate of found) selectedResults.add(candidate.id);
    deviceAddBusy = true;
    renderDeviceSheet();
    try {
      if (moduleBridge && !moduleBridge.preview) await addLiveResults();
      else addResults();
    } catch (error) { failureToast(error.message || 'The devices could not be added'); }
    finally { deviceAddBusy = false; renderResults(); renderLans(); }
  }

  const maskOf = (value, fallback) => String(value ?? '').split('/')[1] || fallback;
  const cidr = value => { const parts = String(value).split('/'); return parts.length === 2 && ipv4(parts[0]) && /^\d{1,2}$/.test(parts[1]) && Number(parts[1]) <= 32; };
  function commitDeviceCell(id, field, raw) {
    const d = device(id);
    if (!d) return;
    // A value the page won't take stays in its cell as typed, with the reason (ui-device-grid.js).
    const value = String(raw).trim(), refuse = message => refuseDeviceCell(id, field, raw, message);
    // The value a device refused, entered again unchanged (Enter, Enter on it), is asked for again: it waits under Not
    // sent once more, and goes at once in Auto send.
    const askAgain = row => { if (!row?.pending || !row.result || deviceSendingResults.includes(row.result) || row.result === 'Error') return false; row.result = 'Pending'; row.revision = (row.revision || 0) + 1; renderLans(); remember(); return true; };
    // A number in # is taken by ui-defaults.js, which renumbers the device.
    if (field === 'name') {
      if (!value || value.length > 160) { refuse('Enter a device name'); return; }
      if (value !== d.name) { d.name = value; syncFilter(); renderLans(); renderCameras(); remember(); }
      else renderLans();
      return;
    }
    // An address typed while this device is mid-send is kept, and goes in when the send finishes.
    if (deviceBusy(id)) { heldDeviceEdits.set(id + ':' + field, String(raw)); renderLans(); return; }
    const net = deviceNetwork(d), mask = maskOf(net.lan.find(row => row.current)?.current, '16');
    if (lanIndex(field) >= 0) {
      // A column past the device's last address adds one more.
      const row = net.lan[Math.min(lanIndex(field), net.lan.length)];
      if (row?.blank) { renderLans(); return; }
      if (!value) {
        // Emptying an address the device has takes it off the device, once sent. One that was only typed here just goes.
        if (row && !row.elementKey) cancelLanDrafts(id, row.id);
        else if (row && !lanRemoving(row)) { stageLanRemoval(row); renderLans(); remember(); }
        else renderLans();
        return;
      }
      const planned = value.includes('/') ? value : value + '/' + maskOf(row?.current, mask);
      if (!cidr(planned)) { refuse('Enter an address such as 10.20.101.212/16'); return; }
      if (lans.some(other => other !== row && other.device === id && !lanRemoving(other) && plainAddress(other.planned) === plainAddress(planned))) { refuse(plainAddress(planned) + ' is already on ' + d.name); return; }
      // An address another device has is kept; its cell says so in the warning colour (deviceCellWarning).
      if (!row) {
        if (lans.length >= 1024) { refuse('A project holds 1024 addresses at most'); return; }
        lans.push({ id: 'new-lan-' + crypto.randomUUID(), device: id, type: 'LAN', iface: lans.find(item => item.device === id && item.readOnly)?.iface || d.interfaces?.[0] || 'LAN1', current: '', planned, operation: 'Add', pending: true, result: 'Pending', dhcp: false, gateway: '', dns1: '', dns2: '', dirty: new Set(['planned']), revision: 0, jobs: 0 });
      } else if (planned === row.current && row.elementKey) { if (row.pending) { cancelLanDrafts(id, row.id); return; } }
      else if (planned !== row.planned) stageCell(row, 'planned', planned, true);
      else if (askAgain(row)) return;
    } else {
      const wan = net.wan;
      if (!wan) return;
      const onlyAddress = () => [...wan.dirty].every(dirty => dirty === 'planned' || dirty === 'dhcp');
      if (field === 'wanMode') {
        const dhcp = value === 'DHCP';
        if (dhcp === wan.dhcp) return;
        // Choosing the mode the device already has puts the WAN back the way the device has it. Its
        // gateway and DNS go back too, since DHCP blanks them and they can't be edited under it.
        if (dhcp === (wan.current === 'DHCP') && wan.pending) { cancelLanDrafts(id, wan.id); return; }
        stageCell(wan, 'dhcp', dhcp, true);
      } else if (field === 'wanIp') {
        if (wan.dhcp) return;
        // A WAN on Static can be left with no address, as the RIO's own page allows.
        if (!value) {
          if (!wan.planned) return;
          if (!wan.current && wan.pending && !wan.dirty.has('dhcp') && onlyAddress()) { cancelLanDrafts(id, wan.id); return; }
          stageCell(wan, 'planned', '', true);
        } else {
          const planned = value.includes('/') ? value : value + '/' + maskOf(wan.current, mask);
          if (!cidr(planned)) { refuse('Enter an address such as 10.20.101.212/16'); return; }
          if (planned === wan.current && wan.pending && !wan.dirty.has('dhcp') && onlyAddress()) { cancelLanDrafts(id, wan.id); return; }
          if (planned !== wan.planned) stageCell(wan, 'planned', planned, true);
          else if (askAgain(wan)) return;
        }
      } else {
        if (!['gateway', 'dns1', 'dns2'].includes(field)) return;
        if (value && !ipv4(value)) { refuse('Enter a valid IP address'); return; }
        if (value !== String(wan[field] ?? '')) stageCell(wan, field, value, true);
        else if (askAgain(wan)) return;
      }
    }
    renderLans();
    remember();
  }

  // Adding by IP reads the device at that address and adds it, the same way Find by IP then Add does.
  async function addDevicesByIp(text) {
    const addresses = [...new Set(String(text).split(/[\s,;]+/).map(item => item.trim()).filter(Boolean))];
    if (!addresses.length || deviceAddBusy) return;
    const notes = [];
    deviceAddBusy = true;
    try {
      for (const address of addresses) {
        if (!ipv4(address)) { notes.push(address + ' is not a valid IP address.'); continue; }
        const known = devices.find(d => [d.base, d.address, d.alias].includes(address) || lans.some(row => row.device === d.id && plainAddress(row.current) === address));
        if (known) { notes.push(address + ' is already in the list as ' + known.name + '.'); continue; }
        deviceAddNote = 'Looking for a device at ' + address + '…';
        renderDeviceSheet();
        try {
          if (moduleBridge && !moduleBridge.preview) {
            const candidate = (await moduleBridge.probe(address)).device, existing = devices.find(d => d.serial === candidate.serial);
            if (existing) { notes.push(address + ' is ' + existing.name + ', which is already in the list.'); continue; }
            manualDiscoveries.set(candidate.serial, candidate);
            mergeDiscoveries();
            await addFoundDevice(candidate.id);
          } else {
            const before = devices.length;
            probeIP(address);
            await addFoundDevice(results.find(candidate => [candidate.base, candidate.alias].includes(address))?.id);
            if (devices.length === before) notes.push('No device was found at ' + address + '.');
          }
        } catch (error) { notes.push(address + ': ' + (error.message || 'no Cyanview device answered')); }
      }
    } finally {
      deviceAddBusy = false;
      deviceAddNote = notes.join(' ');
      renderLans();
    }
  }
  async function addFoundDevice(id) {
    if (!id) return;
    const kept = [...selectedResults].filter(other => other !== id);
    selectedResults.clear();
    selectedResults.add(id);
    try {
      if (moduleBridge && !moduleBridge.preview) await addLiveResults();
      else addResults();
    } finally { for (const other of kept) selectedResults.add(other); renderResults(); }
  }

  // Clear on a controller asks what to clear (Dec 3, 2026). The single "Clear all" before it took the cameras of yours
  // that were only waiting to be sent to the controller out of Camera Configuration without saying so, which emptied a
  // project of the cameras set to its Master RCP. What is on a controller, as the dialog lists it: cameras not set up by
  // Hubble, copies of your cameras, and your own cameras, sent there or waiting to be.
  function deviceClearGroups(id) {
    const rows = cameras.filter(camera => camera.device === id && !movesInFlight.has(camera));
    const outside = rows.filter(camera => camera.foreign), copies = rows.filter(camera => !camera.foreign && importedCamera(camera));
    const own = rows.filter(camera => !camera.foreign && !importedCamera(camera)), unsent = own.filter(camera => !camera.elementKey && !camera.createState);
    return { rows, outside, copies, own, unsent, sent: own.filter(camera => !unsent.includes(camera)) };
  }
  // Camera 3, Cameras 2 and 5, Cameras 2–9, Cameras 2–6 and 9: runs of three or more numbers read as a range.
  function cameraNumbersLabel(rows) {
    const numbers = [...new Set(rows.map(camera => String(camera.number ?? '').trim()).filter(Boolean))];
    if (!numbers.length) return rows.length === 1 ? 'One camera' : rows.length + ' cameras';
    const whole = numbers.filter(value => /^\d+$/.test(value)).map(Number).sort((a, b) => a - b), other = numbers.filter(value => !/^\d+$/.test(value)), parts = [];
    for (let index = 0; index < whole.length;) {
      let last = index;
      while (last + 1 < whole.length && whole[last + 1] === whole[last] + 1) last++;
      if (last - index >= 2) parts.push(whole[index] + '–' + whole[last]);
      else for (let at = index; at <= last; at++) parts.push(String(whole[at]));
      index = last + 1;
    }
    parts.push(...other);
    const single = parts.length === 1 && !parts[0].includes('–');
    return (single ? 'Camera ' : 'Cameras ') + (parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1));
  }
  let deviceClearId = '';
  function reviewDeviceClear(id) {
    const d = device(id);
    if (!d) return;
    deviceClearId = id;
    const { rows, outside, copies, own, unsent } = deviceClearGroups(id), name = esc(d.name), master = masterController()?.id === id;
    const shared = own.filter(camera => Object.keys(actualRoute(camera).links).length);
    const pick = outside.length ? 'outside' : 'all';
    const choice = (value, title, text, off) => '<label class="hc-project-choice" data-hubble-choice><input data-hubble-radio type="radio" name="hc-device-clear" value="' + value + '"' + (value === pick ? ' checked' : '') + (off ? ' disabled' : '') + '><span><span data-hubble-choice-title>' + title + '</span><span data-hubble-choice-text>' + text + '</span></span></label>';
    // Every row is there whichever is chosen, and only the words on its right change, so choosing moves nothing.
    const row = (what, where, fate) => '<div><span><b>' + what + '</b> · ' + where + '</span><span data-clear-fate="' + fate + '"></span></div>';
    const one = copies.length === 1 ? sourceRowOf(copies[0]) : null, from = [...new Set(copies.map(copy => sourceRowOf(copy)?.device).filter(Boolean))];
    const list = [
      ...(outside.length ? [row(outside.length + ' not set up by Hubble', 'on ' + name, 'outside')] : []),
      ...(copies.length ? [row(copies.length === 1 ? 'Camera ' + esc(copies[0].number) + '’s copy' : copies.length + ' copies of your cameras', from.length === 1 ? 'from ' + esc(controllerName(from[0])) : 'from other controllers', 'copies')] : []),
      ...(own.length ? [row(esc(cameraNumbersLabel(own)), 'yours' + (unsent.length === own.length ? ', waiting to be sent' + (master && own.every(camera => camera.followMaster === true) ? ' to the Master' : '') : ''), 'own')] : [])];
    const notes = ['What is deleted from ' + name + ' goes as soon as you confirm and can’t be undone from Hubble.'];
    if (shared.length) notes.push('With All cameras, ' + esc(cameraNumbersLabel(shared)) + ' also ' + (shared.length === 1 ? 'comes' : 'come') + ' off the other RCPs ' + (shared.length === 1 ? 'it is' : 'they are') + ' on.');
    if (d.online === false) notes.push('<span class="hc-error-text">' + name + ' reads Offline, so this will probably fail and change nothing.</span>');
    modalLayer.innerHTML = '<section class="hc-modal hc-device-clear" aria-label="Clear cameras on ' + name + '" data-copy-source="' + (one ? esc(controllerName(one.device)) : '') + '" data-copy-number="' + (one ? esc(one.number) : '') + '"><div class="hc-modal-head"><div><h3>Clear cameras on ' + name + '?</h3><p>' + esc(d.serial + ' · ' + (d.address || d.base)) + (master ? ' · Master RCP' : '') + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-device-clear-what"><span id="hc-device-clear-what">What to clear</span><div class="hc-project-choices" data-hubble-choices role="radiogroup" aria-labelledby="hc-device-clear-what">' +
      choice('outside', 'Only cameras not set up by Hubble', outside.length ? outside.length + (outside.length === 1 ? ' camera' : ' cameras') + ' on ' + name + ' that ' + (outside.length === 1 ? 'isn’t' : 'aren’t') + ' in this project. Your cameras stay.' : 'There are none on ' + name + '.', !outside.length) +
      choice('all', 'All cameras, yours too', 'Everything on ' + name + ' is deleted from it. Your cameras stay in the project and wait under Not sent to be sent again.', rows.length === unsent.length) +
      '</div></div>' + (list.length ? '<div class="hc-device-clear-list">' + list.join('') + '</div>' : '') + notes.map(note => '<p class="hc-device-clear-note">' + note + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-clear-device-confirm="' + esc(id) + '"></button></div></section>';
    openPageDialog();
    icons();
    syncDeviceClear();
    modalLayer.querySelector('.hc-modal-foot [data-action="close-modal"]').focus();
  }
  // The choice decides the count on the button and what each row says happens to it.
  function syncDeviceClear() {
    const layer = modalLayer, dialog = layer.querySelector('.hc-device-clear');
    if (!dialog) return;
    const d = device(deviceClearId), { rows, outside, sent, unsent } = deviceClearGroups(deviceClearId), all = layer.querySelector('input[name="hc-device-clear"]:checked')?.value === 'all';
    const fates = {
      outside: 'Deleted from ' + (d?.name ?? 'it'),
      copies: !all ? 'Stays' : dialog.dataset.copyNumber ? 'Copy removed · Camera ' + dialog.dataset.copyNumber + ' stays on ' + dialog.dataset.copySource : 'Copies removed · the cameras stay where they are',
      own: !all ? 'Stays' : sent.length ? 'Deleted from ' + (d?.name ?? 'it') + ' · stays in the project, not sent' : 'Stays in the project',
    };
    for (const cell of layer.querySelectorAll('[data-clear-fate]')) { const fate = cell.dataset.clearFate; cell.textContent = fates[fate]; cell.className = fate === 'outside' || all ? 'hc-device-clear-go' : 'hc-device-clear-stay'; }
    // The button counts what is deleted from the device. A camera only waiting to be sent to it is not on it.
    const count = all ? rows.length - unsent.length : outside.length, confirm = layer.querySelector('[data-clear-device-confirm]');
    confirm.textContent = 'Clear ' + count + (count === 1 ? ' camera' : ' cameras');
    confirm.disabled = !count;
  }
  // Everything chosen on one controller goes at once, over one connection. A camera that lives on another controller
  // stays there and only its copy here is removed. 'all' clears everything on it. 'outside' clears the cameras not set
  // up by Hubble alone. No device action takes a camera out of the project (owner, Dec 11, 2026: "deleting a controller
  // device does NOT delete the camera ever"): until Configuration, All cameras took yours out of the project as well.
  // Now one of yours that was on the device is put back as a camera to send again, with its REMI, and one only waiting
  // to be sent to it stays as it was, as Clear RCPs and Gateways… ('prep') always did.
  // 'prep' (Clear RCPs and Gateways…, Prep mode until 0.9.0) empties the controller too, but your own cameras stay in Camera Configuration: one that was on it
  // is put back as a camera to send again, with its REMI, and one only waiting to be sent to it stays as it was.
  // Resolves to how many of the cameras it was to delete are still on the controller.
  function clearDeviceCameras(id, mode = 'all') {
    const d = device(id);
    if (!d) return;
    const clears = camera => mode !== 'outside' || !!camera.foreign;
    return enqueueSend(async () => {
      const rows = cameras.filter(camera => camera.device === id && !movesInFlight.has(camera) && clears(camera)), own = rows.filter(camera => !importedCamera(camera));
      const unsent = own.filter(camera => !camera.elementKey && !camera.createState);
      // That clear keeps your own cameras that were on the controller, to send again: what each had, and where its REMI went.
      const again = mode !== 'outside' ? own.filter(camera => !camera.foreign && !unsent.includes(camera)).map(camera => ({ camera, row: cameraToAddAgain(camera), route: wantedRoute(camera) })) : [];
      for (const camera of own) { if (unsent.includes(camera)) continue; delete camera.routeDraft; delete camera.removeStaged; }
      await removeCameras(own.filter(camera => camera.elementKey), true);
      if (moduleBridge && !moduleBridge.preview) {
        routeTreeMemo = null;
        const copies = cameras.filter(camera => camera.device === id && importedCamera(camera) && camera.elementKey && clears(camera)), items = [], routed = new Map();
        for (const copy of copies) {
          const source = sourceRowOf(copy);
          if (!source) continue;
          // Whatever came through this controller now comes from where it got the camera.
          const links = { ...actualRoute(source).links }, parent = links[id];
          delete links[id];
          for (const receiver of Object.keys(links)) if (links[receiver] === id) links[receiver] = parent;
          items.push({ id: source.id, camera: source.device, key: source.elementKey, tree: links, expected: actualRoute(source).links, copies: actualRoute(source).keys });
          routed.set(copy, source.id);
        }
        const report = items.length ? await requestRoutes(items) : { results: [] };
        // A copy whose camera can't be reached or traced is taken off this controller by itself.
        const left = copies.filter(copy => cameras.includes(copy) && !report.results?.find(result => result.id === routed.get(copy))?.verified);
        const entries = left.filter(copy => copy.remi), loose = left.filter(copy => !copy.remi);
        if (entries.length) {
          try {
            const removed = await moduleBridge.remiSend({ receiver: id, items: entries.map(copy => ({ id: 'remove:' + copy.elementKey, kind: 'remove', key: copy.elementKey, enable: false, selector: copy.remi.selector, connection: copy.remi.connection, label: copy.name })) });
            if (removed.snapshot) mergeOwn(removed.snapshot);
          } catch { /* What is left is counted below. */ }
        }
        if (loose.length) {
          try { await moduleBridge.send({ items: loose.map(copy => ({ kind: 'camera', deleting: true, orphan: true, item: plainRow(copy), fields: [] })) }); }
          catch { /* What is left is counted below. */ }
        }
        try { for (const snapshot of (await moduleBridge.refresh([id])).snapshots || []) mergeOwn(snapshot); } catch { /* The count below says what is still there. */ }
      }
      routeTreeMemo = null;
      for (const { camera, row, route } of again) {
        if (cameras.includes(camera)) continue;
        cameras.push(row);
        delete row.routeDraft;
        setRouteDraft(row, { source: row.device, links: route.links });
      }
      routeTreeMemo = null;
      renderLans();
      renderCameras();
      remember();
      const remaining = cameras.filter(camera => camera.device === id && clears(camera) && camera.elementKey).length;
      // A 'prep' clear says how it went itself.
      if (mode === 'all') (remaining ? failureToast : toast)(remaining ? remaining + (remaining === 1 ? ' camera is' : ' cameras are') + ' still on ' + d.name + '. Check that it is reachable, then try again.' : 'All cameras cleared from ' + d.name + (again.length ? ' · ' + cameraNumbersLabel(again.map(item => item.row)) + (again.length === 1 ? ' waits' : ' wait') + ' under Not sent' : ''));
      else if (mode === 'outside') (remaining ? failureToast : toast)(remaining ? remaining + (remaining === 1 ? ' camera' : ' cameras') + ' not set up by Hubble ' + (remaining === 1 ? 'is' : 'are') + ' still on ' + d.name + '. Check that it is reachable, then try again.' : (rows.length === 1 ? 'The camera' : 'The ' + rows.length + ' cameras') + ' not set up by Hubble ' + (rows.length === 1 ? 'is' : 'are') + ' cleared from ' + d.name + '. Yours stay.');
      void loadRemiJobs();
      return remaining;
    });
  }

  function createDeviceSheet() {
    const strip = $('devices-strip');
    strip.querySelector('[data-strip="commands"]').insertAdjacentHTML('beforeend', pendingSendsToggle('devices'));
    strip.querySelector('[data-role="devices-view-tools"]').insertAdjacentHTML('beforebegin', '<div data-hubble-group><span class="hc-found-count" data-hubble-strip-text data-role="found-summary"></span>' +
      '<button type="button" data-hubble-button="quiet" data-hubble-key="add-all-found" data-busy-verb="Adding" data-action="add-all-found" hidden>' + icon('plus') + '<span data-add-all-label>Add all</span></button></div>');
    const body = document.createElement('div');
    // The work area shows one sheet, which alone scrolls (cv-sheet-work, guide-layout.css); the Not sent panel sits beside it.
    body.className = 'hc-assignment-body cv-work cv-sheet-work';
    body.dataset.pendingHost = 'devices';
    body.innerHTML = '<div class="hc-device-column cv-sheet-fill"><div class="hc-controller-list cv-sheet-fill"><section class="hc-controller cv-sheet-fill" data-role="device-sheet-group"><div class="cv-sheet-fill" data-role="device-sheet"></div></section></div></div>';
    $('devices-work').replaceWith(body);
  }
  const initializeDevicePanel = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function() {
    initializeDevicePanel(); createDeviceSheet();
    explainDisabled(action('scan'), () => $('scan-range').value ? '' : 'Choose a network first');
  };
  // Found devices are rows in the sheet. The old finder's own table, with a tick on each, is never drawn.
  renderResults = function() { renderDeviceSheet(); };
  const syncLiveConnections = syncConnections;
  syncConnections = function() { syncLiveConnections(); paintDeviceSheet(); };
  const syncBeforeDeviceSheet = syncSummary;
  syncSummary = function() { syncBeforeDeviceSheet(); paintDeviceSheet(); };

  root.addEventListener('click', event => {
    const row = event.target.closest('tr[data-device-row]');
    if (row && row.dataset.deviceRow !== selectedDeviceId) { selectedDeviceId = row.dataset.deviceRow; paintDeviceSheet(); }
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.deviceSort) sortDevices(data.deviceSort);
    else if (data.action === 'toggle-device-group') { deviceSheet[data.group + 'Open'] = !deviceSheet[data.group + 'Open']; renderDeviceSheet(); root.querySelector('[data-action="toggle-device-group"][data-group="' + data.group + '"]')?.focus({ preventScroll: true }); remember(); }
    else if (['lan-lane-add', 'lan-lane-remove', 'lan-lane-keep'].includes(data.action)) pressLanAction(data.action, data.id, Number(data.lanIndex));
    else if (data.action === 'add-all-found') void addAllFound();
    else if (data.action === 'hide-found-device') {
      const candidate = results.find(item => item.id === data.id);
      if (!candidate?.serial) return;
      notOursControllers.add(candidate.serial);
      renderLans();
      remember();
      toast(candidate.serial + ' is left out of what is found in this project', { undo: () => { notOursControllers.delete(candidate.serial); renderLans(); remember(); } });
    }
    else if (data.action === 'add-found-device') { deviceAddBusy = true; renderDeviceSheet(); void addFoundDevice(data.id).catch(error => failureToast(error.message || 'The device could not be added')).finally(() => { deviceAddBusy = false; renderLans(); }); }
    else if (data.action === 'clear-device-cameras' && device(data.id)) reviewDeviceClear(data.id);
    else if (data.action === 'open-device-page') void openDevicePage(data.address);
    else if (data.clearDeviceConfirm) { const mode = modalLayer.querySelector('input[name="hc-device-clear"]:checked')?.value === 'outside' ? 'outside' : 'all'; closePageDialog(); void clearDeviceCameras(data.clearDeviceConfirm, mode); }
  });
  root.addEventListener('focusin', event => {
    const row = event.target.closest?.('tr[data-device-row]');
    if (row && row.dataset.deviceRow !== selectedDeviceId) { selectedDeviceId = row.dataset.deviceRow; paintDeviceSheet(); }
  });
  // What was typed while a device was mid-send goes in once the send is done (releaseHeldDeviceEdits), through the same
  // commit as a cell's edit.
  function runDeviceCommit(key, value) {
    const id = key.slice(0, key.lastIndexOf(':')), field = key.slice(key.lastIndexOf(':') + 1);
    commitDeviceCell(id, field, value);
  }
  root.addEventListener('change', event => {
    if (event.target.name === 'hc-device-clear') syncDeviceClear();
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.hasAttribute?.('data-device-add')) { event.preventDefault(); void addDevicesByIp(event.target.value); }
  });
  root.addEventListener('paste', event => {
    const element = event.target, text = event.clipboardData?.getData('text') ?? '';
    // Several addresses pasted at once add several devices.
    if (!element.hasAttribute?.('data-device-add') || !/[\s,;]/.test(text.trim())) return;
    event.preventDefault();
    void addDevicesByIp(text);
  });
