  // The Devices tab as one sheet: a row per controller with its addresses as columns. LAN and WAN
  // settings fold away behind their own groups. A device is added by typing its IP in the last row,
  // and found devices list under the managed ones, each with its own Add. It replaced a card per
  // device, and its edits still go through the same LAN rows and sends those cards used.
  // The remove button sits beside the name, where it is on the camera sheets.
  const deviceSheet = { lanOpen: false, wanOpen: false, sort: null };
  let selectedDeviceId = '', deviceAddNote = '', deviceAddBusy = false, committingDeviceCell = '';
  // The cell that has been typed in since the keyboard came to it. Only that cell has something to
  // commit when it is left, and only that cell keeps its own text through a redraw.
  let typedDeviceCell = '';
  // Text committed while its device was mid-send waits here, and goes in when the send finishes.
  const heldDeviceEdits = new Map();
  // Every LAN address a device has gets a column (Nov 23, 2026: a third address, and one a failed change left
  // behind, were on the device and nowhere on the sheet). There is always one empty column more than the device
  // with the most, to type another address into.
  const lanColumnLimit = 8;
  const lanField = index => 'lan' + (index + 1);
  const lanIndex = field => /^lan[1-9]\d*$/.test(field) ? Number(field.slice(3)) - 1 : -1;
  const lanLabel = index => index ? 'LAN IP ' + (index + 1) : 'LAN IP';
  function lanColumnCount() {
    const most = devices.reduce((count, d) => Math.max(count, deviceNetwork(d).lan.length), 0);
    return Math.min(lanColumnLimit, Math.max(2, most + 1));
  }
  const deviceGroups = {
    lan: { label: 'LAN IP settings', get open() { return Array.from({ length: lanColumnCount() }, (_, index) => [lanField(index), lanLabel(index), 158]); }, closed: [['lan1', 'LAN IP', 200]] },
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
    return '<button type="button" class="hc-ip-link hc-mono" data-action="open-device-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + name + ' at ' + address + ' in Safari') + '" title="' + esc('Open ' + address + ' in Safari') + '">' + esc(address) + '</button>';
  }
  // An address that can be typed over keeps its box. A small button beside it opens the address the device has now.
  // The button never takes the keyboard: Tab still goes from one box to the next, and a box being typed in keeps its caret.
  function pageOpener(row, name) {
    const address = openableAddress(row?.current);
    return address ? '<button type="button" class="hc-ip-open" tabindex="-1" data-action="open-device-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + name + ' at ' + address + ' in Safari') + '" title="' + esc('Open ' + address + ' in Safari') + '">' + icon('external-link') + '</button>' : '';
  }
  // Nor do the count of a device's other addresses and a blank entry's remove button, so the cell they sit in is redrawn.
  root.addEventListener('mousedown', event => { if (event.target.closest?.('.hc-ip-open, .hc-device-more, .hc-device-remove-address')) event.preventDefault(); });
  const pagesOpening = new Set();
  async function openDevicePage(address) {
    // A second click while Safari is still coming up would open the page twice.
    if (!openableAddress(address) || pagesOpening.has(address)) return;
    pagesOpening.add(address);
    try { await moduleBridge.openDevicePage(address); }
    catch (error) { toast(error.message || 'Could not open ' + address); }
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
    // A change the device does not have yet is Not sent, and Waiting while the device itself is the reason.
    return rows.some(row => row.pending) ? (d.online === false ? 'Waiting' : 'Not sent') : d.online ? 'In sync' : '—';
  }
  // Setup mode says how its clear is going here instead.
  function deviceSyncMarkup(d) {
    const text = deviceSyncText(d);
    if (text === 'Not sent') return '<span class="hc-status hc-pending-text">Not sent</span>';
    if (text === 'Waiting') return '<span class="hc-status hc-pending-text" title="' + esc('Not sent. Waiting for ' + d.name) + '">Waiting</span>';
    return resultMark(text);
  }
  const deviceCameraCount = d => cameras.filter(camera => camera.device === d.id).length;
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
    const widthOf = (id, width) => deviceLanesDrawn && id === 'wan' ? 176 : deviceStatesDrawn && (lanIndex(id) >= 0 || id === 'wanIp') ? Math.max(width, 200) : width;
    const group = name => (deviceGroups[name][deviceSheet[name + 'Open'] ? 'open' : 'closed']).map(([id, label, width]) => ({ id, label, width: widthOf(id, width), group: name }));
    const plain = list => list.map(([id, label, width]) => ({ id, label, width }));
    return [...plain([['row', '#', 44], ['name', 'Name', 170], ['remove', '', 40], ['type', 'Type', 82], ['serial', 'Serial', 172], ['status', 'Status', 104], ['base', 'Base IP', 130]]),
      ...group('lan'), ...group('wan'), ...plain([['connected', 'Connected on', 116], ['cameras', 'Cameras', 128], ['sync', 'Sync', 96]])];
  }
  // As lanes (ui-device-grid.js) the sheet is one table of joined groups: the columns that name a device, its LAN
  // addresses, its WAN, and what it reports. Each group has a header and a footer that Hubble draws.
  const deviceLaneOf = column => column.group ?? (['connected', 'cameras', 'sync'].includes(column.id) ? 'state' : 'device');
  function deviceLanes(columns) {
    const lanes = [];
    for (const column of columns) { const id = deviceLaneOf(column); if (lanes.at(-1)?.id !== id) lanes.push({ id, columns: [] }); lanes.at(-1).columns.push(column); }
    return lanes;
  }
  /** An empty place in the markup that a lane's header, footer or heading is moved into once the sheet is drawn. */
  const deviceLaneSlot = key => '<div data-device-lane-slot="' + esc(key) + '"></div>';
  function deviceSheetHeader(columns) {
    const sortHead = column => {
      if (!deviceSortable.has(column.id)) return esc(column.label);
      const active = deviceSheet.sort?.field === column.id;
      return '<button type="button" class="hc-sort-heading" data-device-sort="' + column.id + '" aria-label="Sort by ' + esc(column.label) + '">' + esc(column.label) + (active ? '<span aria-hidden="true">' + (deviceSheet.sort.direction === 'asc' ? '↑' : '↓') + '</span>' : '') + '</button>';
    };
    // As lanes, each group's header is Hubble's, and every column's name sits in the row under it.
    if (deviceLanesDrawn) return '<colgroup>' + columns.map(column => '<col style="width:' + column.width + 'px">').join('') + '</colgroup><thead><tr class="cv-lane-heads">' +
      deviceLanes(columns).map(lane => '<th scope="colgroup" class="cv-lane-head" data-device-group-header="' + lane.id + '" colspan="' + lane.columns.length + '">' + deviceLaneSlot('header:' + lane.id) + '</th>').join('') +
      '</tr><tr class="cv-lane-names">' + columns.map(column => '<th scope="col" data-device-header="' + column.id + '">' + sortHead(column) + '</th>').join('') + '</tr></thead>';
    const top = [], fields = [];
    for (const [index, column] of columns.entries()) {
      // Each heading names its column, as the camera sheets' do, so the setup tour finds it whatever it says.
      if (!column.group) { top.push('<th scope="col" rowspan="2" data-device-header="' + column.id + '">' + sortHead(column) + '</th>'); continue; }
      if (columns[index - 1]?.group !== column.group) {
        const open = deviceSheet[column.group + 'Open'], label = deviceGroups[column.group].label;
        top.push('<th scope="colgroup" class="hc-device-group-head" data-device-group-header="' + column.group + '" colspan="' + columns.filter(item => item.group === column.group).length + '"><button type="button" class="hc-device-group" data-action="toggle-device-group" data-group="' + column.group + '" aria-expanded="' + open + '" aria-label="' + (open ? 'Collapse ' : 'Expand ') + label + '"><span class="hc-device-group-box" aria-hidden="true">' + (open ? '−' : '+') + '</span>' + label + '</button></th>');
      }
      fields.push('<th scope="col" data-device-header="' + column.id + '">' + sortHead(column) + '</th>');
    }
    return '<colgroup>' + columns.map(column => '<col style="width:' + column.width + 'px">').join('') + '</colgroup><thead><tr>' + top.join('') + '</tr><tr>' + fields.join('') + '</tr></thead>';
  }
  function deviceCell(d, column) {
    const net = deviceNetwork(d), id = esc(d.id), busy = deviceBusy(d.id);
    const held = field => heldDeviceEdits.get(d.id + ':' + field);
    const input = (field, value, label, disabled = false, extra = '') => '<input class="hc-cell-input hc-mono" data-device-cell="' + id + ':' + field + '" value="' + esc(held(field) ?? value ?? '') + '" aria-label="' + esc(label + ' for ' + d.name) + '"' + (disabled ? ' disabled' : '') + extra + ' spellcheck="false" autocomplete="off">';
    // Every cell but the remove button's is a cell of Hubble's grid, which selects, fills, pastes and undoes (ui-device-grid.js).
    const gridCell = column.id === 'remove' ? '' : ' data-hubble-row="' + id + '" data-hubble-column="' + esc(column.id) + '"';
    const cell = (content, changed = false, extra = '') => '<td data-device-column="' + column.id + '"' + gridCell + (changed || held(column.id) !== undefined ? ' class="hc-changed"' : '') + extra + '>' + content + '</td>';
    // Where Hubble draws the cells' states (ui-device-grid.js) the cell holds the value alone: Hubble adds the Not sent
    // tag, the read-only colour and the status dot. Elsewhere the page draws its own, as it did.
    const waiting = rows => { const count = rows.filter(row => row?.pending).length; return count && !deviceStatesDrawn ? '<span class="hc-device-waiting">+' + count + ' not sent</span>' : ''; };
    const quiet = text => deviceStatesDrawn ? esc(text) : '<span class="hc-muted">' + esc(text) + '</span>';
    // Folded away, the one LAN column says how many more addresses the device has, and opens the rest.
    const more = rows => {
      if (!rows.length) return '';
      // The note keeps one width whatever it counts, so the address beside it never moves.
      const pending = rows.filter(row => row.pending).length, list = rows.map(row => lanRemoving(row) ? (row.current || 'Blank entry') + ' (to be removed)' : (row.planned || row.current || 'Blank entry') + (row.pending ? ' (not sent)' : '')).join(', ');
      return '<button type="button" class="hc-device-waiting hc-device-more" tabindex="-1" data-action="show-device-addresses" data-pending="' + (pending > 0) + '" aria-label="' + esc('Show all LAN addresses of ' + d.name + ': ' + list) + '" title="' + esc(list) + '">+' + rows.length + ' more</button>';
    };
    // One LAN address. A blank entry can't hold an address, so it shows as what it is, with a way to remove it.
    const lanCell = index => {
      const row = net.lan[index], field = lanField(index), label = lanLabel(index), rest = deviceSheet.lanOpen ? '' : more(net.lan.slice(1));
      if (row?.blank) {
        const removing = lanRemoving(row);
        return cell('<span class="hc-device-blank' + (removing ? ' hc-device-removing' : '') + '"' + (removing ? ' title="This blank entry is removed from ' + esc(d.name) + ' when you press Send"' : '') + '>Blank entry</span>' + (removing ? '' : '<button type="button" class="hc-device-remove-address" data-action="remove-device-address" data-row="' + esc(row.id) + '" aria-label="' + esc('Remove the blank entry from ' + d.name) + '" title="A blank address entry on ' + esc(d.name) + ' with nothing set. Remove it."' + (busy ? ' disabled' : '') + '>' + icon('trash-2') + '</button>') + rest, !!row.pending);
      }
      // An address on its way off the device stays readable in its cell, struck through, until it is sent.
      const removing = lanRemoving(row), extra = removing ? ' data-removing="true" placeholder="' + esc(plainAddress(row.current)) + '" title="' + esc(plainAddress(row.current) + ' is removed from ' + d.name + ' when you press Send. Type it again to keep it.') + '"' : '';
      return cell(input(field, row?.planned, label, busy, extra) + (removing ? '' : pageOpener(row, d.name)) + rest, !!row?.pending);
    };
    switch (column.id) {
      // The device's own number among its kind, which its default name and LAN IP are made from. Typing one renumbers it.
      case 'row': return cell('<input class="hc-cell-input hc-mono hc-device-position" data-device-cell="' + id + ':row" value="' + esc(held('row') ?? deviceNumber(d.number) ?? '') + '" inputmode="numeric" maxlength="3" aria-label="' + esc('Number of ' + d.name) + '" title="Type a number to renumber this ' + esc(kindSingular[kindOf(d)] ?? 'device') + '" spellcheck="false" autocomplete="off">');
      // The project's Master RCP says so on its row. The mark is not part of the name and never takes a click.
      case 'name': return cell('<input class="hc-cell-input hc-device-name" data-device-cell="' + id + ':name" value="' + esc(d.name) + '" aria-label="Device name for ' + esc(d.serial) + '" maxlength="160">' + (isMasterController(d.id) ? '<span class="hc-master-mark" data-master-mark>Master</span>' : ''));
      case 'type': return cell(quiet(d.kind));
      case 'serial': return cell('<span class="hc-mono' + (deviceStatesDrawn ? '' : ' hc-muted') + '">' + esc(d.serial) + '</span>');
      case 'status': return cell(deviceStatusMarkup(d), false, ' data-device-status="' + id + '"');
      case 'base': return cell(pageLink(d.base, d.name));
      // Folded away, the WAN shows what it will be once sent.
      case 'wan': return cell(net.wan ? (net.wan.dhcp ? esc('DHCP') : !net.wan.planned ? quiet('Static') : plainAddress(net.wan.planned).startsWith('10.192.') ? '<span class="hc-mono hc-setup-inside" title="This WAN is inside 10.192, the factory network the base addresses use">' + esc(net.wan.planned) + '</span>' : esc(net.wan.planned)) + waiting([net.wan]) : quiet('—'), !!net.wan?.pending);
      case 'wanMode': return cell(net.wan ? '<select class="hc-cell-input" data-device-cell="' + id + ':wanMode" aria-label="' + esc('WAN mode for ' + d.name) + '"' + (busy ? ' disabled' : '') + '>' + options(['DHCP', 'Static'], held('wanMode') ?? (net.wan.dhcp ? 'DHCP' : 'Static')) + '</select>' : quiet('—'), !!net.wan?.dirty.has('dhcp'));
      case 'wanIp': return cell(net.wan ? input('wanIp', net.wan.dhcp ? '' : net.wan.planned, 'WAN IP', busy || net.wan.dhcp) + pageOpener(net.wan, d.name) : '', !!net.wan && !net.wan.dhcp && net.wan.dirty.has('planned'));
      case 'gateway': case 'dns1': case 'dns2': return cell(net.wan ? input(column.id, net.wan[column.id], column.label, busy || net.wan.dhcp) : '', !!net.wan?.dirty.has(column.id));
      case 'connected': return cell(deviceConnectedMarkup(d), false, ' data-device-connected="' + id + '"');
      case 'cameras': return cell(deviceCamerasMarkup(d), false, ' data-device-cameras="' + id + '"');
      case 'sync': return cell(deviceSyncMarkup(d), false, ' data-device-sync="' + id + '"');
      default:
        if (lanIndex(column.id) >= 0) return lanCell(lanIndex(column.id));
        return cell('<button type="button" class="hc-row-remove-button" data-action="remove-device" data-id="' + id + '" aria-label="Remove ' + esc(d.name) + ' from this list" title="Remove ' + esc(d.name) + ' from this list. Nothing is deleted on the device."' + (busy ? ' disabled' : '') + '>' + icon('trash-2') + '</button>');
    }
  }
  // The Status cell: the page's dot and word, or the word alone where Hubble draws the dot before it.
  const deviceStatusMarkup = d => deviceStatesDrawn ? esc(connectionText(d.online)) : status(d.online);
  const deviceConnectedMarkup = d => deviceStatesDrawn ? esc(deviceConnectedOn(d)) : '<span class="hc-muted">' + esc(deviceConnectedOn(d)) + '</span>';
  // Clearing a controller's cameras starts from its own row, after a confirmation.
  function deviceCamerasMarkup(d) {
    const count = deviceCameraCount(d);
    if (!count) return '<span class="hc-device-camera-count">0</span>';
    return '<span class="hc-device-camera-count">' + count + '</span><button type="button" class="hc-clear-cameras" data-action="clear-device-cameras" data-id="' + esc(d.id) + '" aria-label="Clear all cameras on ' + esc(d.name) + '" title="Clears cameras on ' + esc(d.name) + ', after you choose which"' + (deviceBusy(d.id) || sendsRunning > 0 ? ' disabled' : '') + '>' + icon('eraser') + 'Clear all</button>';
  }
  const foundDevices = () => results.filter(candidate => !devices.some(d => d.serial === candidate.serial));
  function deviceSheetFocus() {
    const element = document.activeElement;
    if (!element?.closest?.('[data-role="device-sheet"]')) return null;
    const key = element.dataset.deviceCell ?? (element.hasAttribute('data-device-add') ? 'add' : '');
    return key ? { key, value: element.value, start: element.selectionStart, end: element.selectionEnd } : null;
  }
  // What a redraw leaves in place: the box in use, or the cell around a list or button that is in use.
  function deviceSheetKept(host) {
    const active = document.activeElement;
    if (!active || !host.contains(active)) return null;
    if (active.dataset.deviceCell) return { kept: active, find: next => next.querySelector('[data-device-cell="' + CSS.escape(active.dataset.deviceCell) + '"]') };
    // The New device box is put away while a lookup runs, as it always has been.
    if (active.hasAttribute('data-device-add')) return { kept: active, find: next => next.querySelector('[data-device-add]:not([disabled])') };
    // A list open on the New device row or beside Add on a found device stays open through a redraw too.
    const held = active.closest('td[data-device-keep]');
    if (held) {
      const found = held.closest('tr[data-device-found]')?.dataset.deviceFound;
      return { kept: held, find: next => next.querySelector(found ? 'tr[data-device-found="' + CSS.escape(found) + '"] td[data-device-keep]' : 'tr.hc-device-add td[data-device-keep]') };
    }
    const cell = active.closest('td[data-device-column]'), row = cell?.closest('tr[data-device-row]');
    if (!row) return null;
    return { kept: cell, find: next => next.querySelector('tr[data-device-row="' + CSS.escape(row.dataset.deviceRow) + '"] td[data-device-column="' + CSS.escape(cell.dataset.deviceColumn) + '"]') };
  }
  function renderDeviceSheet() {
    const host = $('device-sheet');
    if (!host) return;
    const focus = deviceSheetFocus(), left = host.querySelector('.hc-scroll')?.scrollLeft || 0, columns = deviceSheetColumns(), list = orderedDevices(), found = foundDevices();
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
      return (deviceLanesDrawn ? '<tr class="hc-device-section" data-device-section="' + esc(kind) + '" data-device-section-count="' + members.length + '"><td colspan="' + columns.length + '" data-hubble-lane-heading><div class="cv-lane-heading-line">' + deviceLaneSlot('heading:' + kind) + '<button type="button" class="hc-ip-link hc-device-section-link" data-hubble-button="quiet" data-action="open-defaults">Defaults</button></div></td></tr>'
        : '<tr class="hc-device-section" data-device-section="' + esc(kind) + '"><td colspan="' + columns.length + '"><span class="hc-device-section-name">' + esc(kindPlural[kind] ?? kind) + '</span><span class="hc-device-section-count">' + members.length + '</span>' +
        '<span class="hc-device-section-note">' + esc(deviceSectionNote(kind)) + '</span><button type="button" class="hc-ip-link hc-device-section-link" data-hubble-button="quiet" data-action="open-defaults">Defaults</button></td></tr>') +
        members.map(({ d, blank }) => blank ? blankDeviceRow(blank, columns) : '<tr data-device-row="' + esc(d.id) + '"' + (d.id === selectedDeviceId ? ' class="hc-device-selected"' : '') + '>' + columns.map(column => deviceCell(d, column)).join('') + '</tr>').join('');
    }).join('');
    const span = columns.length - 7;
    // Saved devices a search is checking come first, in the order they were saved.
    // A saved device shows here only once it answers, to be added. Until then it stays in Saved devices, which
    // says how its check went (Nov 21, 2026).
    const saved = savedSearchRows().filter(row => row.candidate), savedSerials = new Set(saved.map(row => savedKey(row.item.serial)));
    const foundRows = saved.map(row => savedSearchRowMarkup(row, span)).join('') + found.filter(candidate => !savedSerials.has(savedKey(candidate.serial))).map(candidate => '<tr class="hc-device-found" data-device-found="' + esc(candidate.id) + '"><td><span class="hc-muted">+</span></td><td>' + esc(candidate.name || candidate.serial) + '</td><td></td><td><span class="hc-muted">' + esc(candidate.kind || '') + '</span></td><td><span class="hc-mono hc-muted">' + esc(candidate.serial) + '</span></td><td><span class="hc-found-tag">Found</span></td><td>' + pageLink(candidate.base || candidate.address, candidate.name || candidate.serial) + '</td><td colspan="' + span + '" data-device-keep="found"><button type="button" class="hc-primary hc-add-found" data-hubble-button="other" data-action="add-found-device" data-id="' + esc(candidate.id) + '" aria-label="Add ' + esc(candidate.name || candidate.serial) + '"' + (deviceAddBusy ? ' disabled' : '') + '>' + icon('plus') + 'Add</button>' + blankUseAs(candidate) + '</td></tr>').join('');
    const addRow = '<tr class="hc-device-add"><td><span class="hc-muted">+</span></td><td colspan="5" data-device-keep="add"><span class="hc-muted">New device</span>' + blankAddControl() + '</td><td><input class="hc-cell-input hc-mono" data-device-add placeholder="Type an IP" aria-label="IP address of a device to add" spellcheck="false" autocomplete="off"' + (deviceAddBusy ? ' disabled' : '') + '></td><td colspan="' + span + '"><span class="hc-muted" data-role="device-add-note">' + esc(deviceAddNote || 'Type or paste an IP and press Enter. Hubble finds the device and fills in the row. ' + 'Not here yet adds one to set up ahead.') + '</span></td></tr>';
    // As lanes, what was found on the network has a heading of its own, and a strip under the table counts what it holds.
    const foundHead = deviceLanesDrawn && foundRows ? '<tr class="hc-device-section" data-device-section="found"><td colspan="' + columns.length + '" data-hubble-lane-heading><div class="cv-lane-heading-line">' + deviceLaneSlot('heading:found') + '</div></td></tr>' : '';
    const foot = deviceLanesDrawn ? '<tfoot><tr class="cv-lane-foots">' + deviceLanes(columns).map(lane => '<td class="cv-lane-foot" colspan="' + lane.columns.length + '">' + deviceLaneSlot('footer:' + lane.id) + '</td>').join('') + '</tr></tfoot>' : '';
    // The sheet, its scroller and its table are made once and stay, so Hubble's viewport (pinch and ⌘-scroll zoom) stays
    // mounted on them and where the sheet is scrolled is kept. Only the table's rows are drawn again.
    let table = host.querySelector(':scope > .hc-sheet > .hc-scroll > table[data-device-sheet]');
    if (!table) {
      host.innerHTML = '<div class="hc-sheet"><div class="hc-scroll"><table class="hc-grid" data-device-sheet aria-label="Devices"></table></div></div>';
      table = host.querySelector('table[data-device-sheet]');
    }
    const width = columns.reduce((total, column) => total + column.width, 0) + 'px';
    if (table.style.width !== width) table.style.width = width;
    const markup = deviceSheetHeader(columns) + '<tbody>' + rows + foundHead + foundRows + addRow + '</tbody>' + foot;
    const keeping = deviceSheetKept(host), twin = redrawAround(table, markup, keeping?.kept, keeping?.find ?? (() => null));
    const scroll = host.querySelector('.hc-scroll');
    if (scroll && scroll.scrollLeft !== left) scroll.scrollLeft = left;
    icons();
    if (twin) {
      const kept = keeping.kept, key = kept.dataset.deviceCell ?? '';
      if (kept.tagName === 'TD') {
        // A list or button in this cell has the keyboard. The cell stays and shows what the device has.
        copyAttributes(kept, twin, ['data-painted']);
        const select = kept.querySelector('select'), other = twin.querySelector('select');
        if (select && other && select.value !== other.value) select.value = other.value;
        for (const button of kept.querySelectorAll('button[data-action]')) {
          const match = twin.querySelector('button[data-action="' + button.dataset.action + '"]');
          if (match && button.disabled !== match.disabled) button.disabled = match.disabled;
        }
      } else {
        // A cell being worked in is never greyed out under the keyboard. What is typed in it during a send waits for the send.
        copyAttributes(kept, twin, ['disabled']);
        // What the cell holds follows the device, even while it is typed in, so Undo knows what was there.
        if (kept.tagName === 'INPUT' && twin.tagName === 'INPUT') kept.defaultValue = twin.defaultValue;
        const committed = key && key === committingDeviceCell;
        // Text typed here stays exactly as typed. A cell nobody has typed in follows what the device has.
        if (key && (committed || typedDeviceCell !== key) && kept.value !== twin.value) kept.value = twin.value;
        if (committed) kept.select?.();
      }
    } else if (focus) {
      // The sheet changed shape under the keyboard (a column group folded, a device left the list).
      const element = focus.key === 'add' ? host.querySelector('[data-device-add]') : host.querySelector('[data-device-cell="' + CSS.escape(focus.key) + '"]');
      if (element && !element.disabled) {
        const committed = focus.key === committingDeviceCell;
        if (element.tagName === 'INPUT' && !committed && (focus.key === 'add' || typedDeviceCell === focus.key)) element.value = focus.value;
        element.focus({ preventScroll: true });
        try { if (committed) element.select?.(); else element.setSelectionRange?.(focus.start, focus.end); } catch { /* A select has no caret. */ }
      } else if (focus.key === typedDeviceCell) typedDeviceCell = '';
    }
    paintDeviceSheet();
  }
  // Status and counts change without anyone editing, so they are painted in place and typing isn't interrupted.
  function paintDeviceSheet() {
    const host = $('device-sheet');
    if (!host) return;
    // Compared with what was last painted, not with the cell, because icons are drawn in after the
    // markup lands. Redrawing a cell under a click would swallow the click.
    const set = (attribute, id, markup) => { const cell = host.querySelector('[' + attribute + '="' + CSS.escape(id) + '"]'); if (cell && (cell.dataset.painted ?? cell.innerHTML) !== markup) { cell.innerHTML = markup; cell.dataset.painted = markup; } };
    for (const d of devices) {
      set('data-device-status', d.id, deviceStatusMarkup(d));
      set('data-device-connected', d.id, deviceConnectedMarkup(d));
      set('data-device-cameras', d.id, deviceCamerasMarkup(d));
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
    setText($('device-summary'), allDevices + (allDevices === 1 ? ' device' : ' devices') + ' · ' + devices.filter(d => d.online).length + ' online' + (waitingDevices ? ' · ' + waitingDevices + ' not here yet' : ''));
    if (waitingDevices) setText($('device-count'), allDevices);
    setText($('lan-foot'), 'Type a number in # to renumber a device: its name and LAN IP from Defaults change with it. Type over a LAN IP to change it on the device, or empty it to remove it. Address changes wait under Not sent until you press Send.');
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
  // Finding devices is one line in the sheet's toolbar, and what it finds lists as rows.
  function placeScanControls() {
    const bar = $('scan-bar');
    for (const part of [root.querySelector('.hc-scan-controls'), $('discovery-error'), root.querySelector('.hc-scan-status')]) if (part) bar.append(part);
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
    } catch (error) { toast(error.message); }
    finally { deviceAddBusy = false; renderResults(); renderLans(); }
  }

  const maskOf = (value, fallback) => String(value ?? '').split('/')[1] || fallback;
  const cidr = value => { const parts = String(value).split('/'); return parts.length === 2 && ipv4(parts[0]) && /^\d{1,2}$/.test(parts[1]) && Number(parts[1]) <= 32; };
  function commitDeviceCell(id, field, raw) {
    const d = device(id);
    if (!d) return;
    const value = String(raw).trim(), refuse = message => { toast(message); renderLans(); };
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
      if (lans.some(other => other !== row && plainAddress(other.planned) === plainAddress(planned) && other.device !== id)) toast(plainAddress(planned) + ' is already set on ' + (device(lans.find(other => other !== row && plainAddress(other.planned) === plainAddress(planned)).device)?.name ?? 'another device'));
      if (!row) {
        if (lans.length >= 1024) { refuse('Network row capacity reached'); return; }
        lans.push({ id: 'new-lan-' + crypto.randomUUID(), device: id, type: 'LAN', iface: lans.find(item => item.device === id && item.readOnly)?.iface || d.interfaces?.[0] || 'LAN1', current: '', planned, operation: 'Add', pending: true, result: 'Pending', dhcp: false, gateway: '', dns1: '', dns2: '', dirty: new Set(['planned']), revision: 0, jobs: 0 });
      } else if (planned === row.current && row.elementKey) { if (row.pending) { cancelLanDrafts(id, row.id); return; } }
      else if (planned !== row.planned) stageCell(row, 'planned', planned, true);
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
        }
      } else {
        if (!['gateway', 'dns1', 'dns2'].includes(field)) return;
        if (value && !ipv4(value)) { refuse('Enter a valid IP address'); return; }
        if (value !== String(wan[field] ?? '')) stageCell(wan, field, value, true);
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
            $('manual-ip').value = address;
            probeIP();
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
    const choice = (value, title, text, off) => '<label class="hc-project-choice"><input type="radio" name="hc-device-clear" value="' + value + '"' + (value === pick ? ' checked' : '') + (off ? ' disabled' : '') + '><span><b>' + title + '</b><span>' + text + '</span></span></label>';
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
    $('modal-layer').innerHTML = '<section class="hc-modal hc-device-clear" role="dialog" aria-modal="true" aria-label="Clear cameras on ' + name + '" data-copy-source="' + (one ? esc(controllerName(one.device)) : '') + '" data-copy-number="' + (one ? esc(one.number) : '') + '"><div class="hc-modal-head"><div><h3>Clear cameras on ' + name + '?</h3><p>' + esc(d.serial + ' · ' + (d.address || d.base)) + (master ? ' · Master RCP' : '') + '</p></div><button data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-device-clear-what" role="radiogroup" aria-label="What to clear">What to clear<div class="hc-project-choices">' +
      choice('outside', 'Only cameras not set up by Hubble', outside.length ? outside.length + (outside.length === 1 ? ' camera' : ' cameras') + ' on ' + name + ' that ' + (outside.length === 1 ? 'isn’t' : 'aren’t') + ' in Camera Configuration. Your cameras stay.' : 'There are none on ' + name + '.', !outside.length) +
      choice('all', 'All cameras, yours too', 'Everything on ' + name + ', and your cameras on it come out of Camera Configuration as well.', !rows.length) +
      '</div></div>' + (list.length ? '<div class="hc-device-clear-list">' + list.join('') + '</div>' : '') + notes.map(note => '<p class="hc-device-clear-note">' + note + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-clear-device-confirm="' + esc(id) + '"></button></div></section>';
    $('modal-layer').hidden = false;
    icons();
    syncDeviceClear();
    $('modal-layer').querySelector('.hc-modal-foot [data-action="close-modal"]').focus();
  }
  // The choice decides the count on the button and what each row says happens to it.
  function syncDeviceClear() {
    const layer = $('modal-layer'), dialog = layer.querySelector('.hc-device-clear');
    if (!dialog) return;
    const d = device(deviceClearId), { rows, outside, sent } = deviceClearGroups(deviceClearId), all = layer.querySelector('input[name="hc-device-clear"]:checked')?.value === 'all';
    const fates = {
      outside: 'Deleted from ' + (d?.name ?? 'it'),
      copies: !all ? 'Stays' : dialog.dataset.copyNumber ? 'Copy removed · Camera ' + dialog.dataset.copyNumber + ' stays on ' + dialog.dataset.copySource : 'Copies removed · the cameras stay where they are',
      own: !all ? 'Stays' : sent.length ? 'Deleted, and removed from Camera Configuration' : 'Removed from Camera Configuration',
    };
    for (const cell of layer.querySelectorAll('[data-clear-fate]')) { const fate = cell.dataset.clearFate; cell.textContent = fates[fate]; cell.className = fate === 'outside' || all ? 'hc-device-clear-go' : 'hc-device-clear-stay'; }
    const count = all ? rows.length : outside.length, confirm = layer.querySelector('[data-clear-device-confirm]');
    confirm.textContent = 'Clear ' + count + (count === 1 ? ' camera' : ' cameras');
    confirm.disabled = !count;
  }
  // Everything chosen on one controller goes at once, over one connection. A camera that lives on another controller
  // stays there and only its copy here is removed. 'all' clears everything on it, and the cameras of yours that were only
  // waiting to be sent to it leave Camera Configuration too. 'outside' clears the cameras not set up by Hubble alone.
  // 'prep' (Prep mode) empties the controller too, but your own cameras stay in Camera Configuration: one that was on it
  // is put back as a camera to send again, with its REMI, and one only waiting to be sent to it stays as it was.
  // Resolves to how many of the cameras it was to delete are still on the controller.
  function clearDeviceCameras(id, mode = 'all') {
    const d = device(id);
    if (!d) return;
    const clears = camera => mode !== 'outside' || !!camera.foreign;
    return enqueueSend(async () => {
      const rows = cameras.filter(camera => camera.device === id && !movesInFlight.has(camera) && clears(camera)), own = rows.filter(camera => !importedCamera(camera));
      const unsent = own.filter(camera => !camera.elementKey && !camera.createState);
      // A camera that never reached the controller has nothing to delete there. Only All cameras takes it out of the project.
      if (mode === 'all') cameras = cameras.filter(camera => !unsent.includes(camera));
      // Prep mode keeps your own cameras that were on the controller, to send again: what each had, and where its REMI went.
      const again = mode === 'prep' ? own.filter(camera => !camera.foreign && !unsent.includes(camera)).map(camera => ({ camera, row: cameraToAddAgain(camera), route: wantedRoute(camera) })) : [];
      for (const camera of own) { if (unsent.includes(camera) && mode !== 'all') continue; delete camera.routeDraft; delete camera.removeStaged; }
      await removeCameras(own.filter(camera => camera.elementKey));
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
      const remaining = cameras.filter(camera => camera.device === id && clears(camera) && (mode === 'all' || camera.elementKey)).length;
      // Prep mode says how its clear went itself.
      if (mode === 'all') toast(remaining ? remaining + (remaining === 1 ? ' camera is' : ' cameras are') + ' still on ' + d.name + '. Check that it is reachable, then try again.' : 'All cameras cleared from ' + d.name);
      else if (mode === 'outside') toast(remaining ? remaining + (remaining === 1 ? ' camera' : ' cameras') + ' not set up by Hubble ' + (remaining === 1 ? 'is' : 'are') + ' still on ' + d.name + '. Check that it is reachable, then try again.' : (rows.length === 1 ? 'The camera' : 'The ' + rows.length + ' cameras') + ' not set up by Hubble ' + (rows.length === 1 ? 'is' : 'are') + ' cleared from ' + d.name + '. Yours stay.');
      void loadRemiJobs();
      return remaining;
    });
  }

  function createDeviceSheet() {
    const panel = root.querySelector('#hc-devices'), toolbar = action('review-lan').closest('.hc-toolbar');
    toolbar.querySelector('.hc-toolbar-title h3').textContent = 'Devices';
    toolbar.insertAdjacentHTML('beforeend', pendingSendsToggle());
    const body = document.createElement('div'), column = document.createElement('div');
    body.className = 'hc-assignment-body';
    body.dataset.pendingHost = 'devices';
    column.className = 'hc-device-column';
    column.innerHTML = '<div class="hc-controller-list"><section class="hc-controller" data-role="device-sheet-group"><div class="hc-controller-tools">' +
      '<div class="hc-scan-bar" data-role="scan-bar"></div><span class="hc-right"></span><span class="hc-found-count" data-role="found-summary" aria-live="polite"></span>' +
      '<button class="hc-primary" data-action="add-all-found" hidden>' + icon('plus') + '<span data-add-all-label>Add all</span></button></div><div data-role="device-sheet"></div></section></div>';
    panel.querySelector(':scope > .hc-sheet').replaceWith(body);
    body.append(column);
    if ($('scan-label').textContent === 'No scan running') $('scan-label').textContent = '';
    placeScanControls();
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
    else if (data.action === 'add-all-found') void addAllFound();
    else if (data.action === 'add-found-device') { deviceAddBusy = true; renderDeviceSheet(); void addFoundDevice(data.id).catch(error => toast(error.message)).finally(() => { deviceAddBusy = false; renderLans(); }); }
    else if (data.action === 'clear-device-cameras' && device(data.id)) reviewDeviceClear(data.id);
    else if (data.action === 'open-device-page') void openDevicePage(data.address);
    else if (data.action === 'show-device-addresses') { if (!deviceSheet.lanOpen) { deviceSheet.lanOpen = true; renderDeviceSheet(); remember(); } }
    // Reached by Tab too. It lets go of the keyboard first, so its cell is redrawn to say the entry is going.
    else if (data.action === 'remove-device-address') { const address = lans.find(item => item.id === data.row); if (address && !deviceBusy(address.device)) { button.blur(); stageLanRemoval(address); renderLans(); remember(); } }
    else if (data.clearDeviceConfirm) { const mode = $('modal-layer').querySelector('input[name="hc-device-clear"]:checked')?.value === 'outside' ? 'outside' : 'all'; $('modal-layer').hidden = true; void clearDeviceCameras(data.clearDeviceConfirm, mode); }
  });
  root.addEventListener('focusin', event => {
    const row = event.target.closest?.('tr[data-device-row]');
    if (row && row.dataset.deviceRow !== selectedDeviceId) { selectedDeviceId = row.dataset.deviceRow; paintDeviceSheet(); }
  });
  // A cell is committed once the focus has landed on the next one (Tab, a click, Enter), so the
  // redraw that follows finds the new cell in use and leaves it alone. Committing while the focus was
  // still moving left nothing focused, and typing after Tab went nowhere (Nov 17, 2026).
  function runDeviceCommit(key, value) {
    const id = key.slice(0, key.lastIndexOf(':')), field = key.slice(key.lastIndexOf(':') + 1);
    committingDeviceCell = key;
    try { commitDeviceCell(id, field, value); } finally { committingDeviceCell = ''; }
  }
  function scheduleDeviceCommit(element) {
    const key = element.dataset.deviceCell, value = element.value;
    if (typedDeviceCell === key) typedDeviceCell = '';
    setTimeout(() => runDeviceCommit(key, value), 0);
  }
  root.addEventListener('input', event => {
    const element = event.target;
    if (element.dataset?.deviceCell && element.tagName === 'INPUT') typedDeviceCell = element.dataset.deviceCell;
  });
  // Only leaving a cell that was typed in commits it. A redraw never does.
  root.addEventListener('focusout', event => {
    const element = event.target;
    if (redrawing || element.tagName !== 'INPUT' || !element.dataset?.deviceCell || typedDeviceCell !== element.dataset.deviceCell) return;
    scheduleDeviceCommit(element);
  });
  root.addEventListener('change', event => {
    const element = event.target;
    if (element.name === 'hc-device-clear') { syncDeviceClear(); return; }
    if (redrawing || element.tagName !== 'SELECT' || !element.dataset?.deviceCell) return;
    scheduleDeviceCommit(element);
  });
  // Enter commits and moves down to the same column on the next device, as in the Button Matrix.
  function deviceCellBelow(element) {
    const key = element.dataset.deviceCell, field = key.slice(key.lastIndexOf(':') + 1);
    const rows = [...root.querySelectorAll('[data-role="device-sheet"] tr[data-device-row]')];
    const index = rows.indexOf(element.closest('tr[data-device-row]'));
    for (const row of rows.slice(index + 1)) {
      const below = row.querySelector('[data-device-cell="' + CSS.escape(row.dataset.deviceRow + ':' + field) + '"]');
      if (below && !below.disabled) return below;
    }
    return null;
  }
  root.addEventListener('keydown', event => {
    const element = event.target;
    if (event.key === 'Enter' && element.dataset?.deviceCell && element.tagName === 'INPUT') {
      event.preventDefault();
      const below = deviceCellBelow(element);
      if (below) { below.focus({ preventScroll: false }); below.select?.(); }
      else if (typedDeviceCell === element.dataset.deviceCell) scheduleDeviceCommit(element);
      else element.select();
    }
    // Escape puts back what the cell held.
    else if (event.key === 'Escape' && element.dataset?.deviceCell && element.tagName === 'INPUT') {
      event.stopPropagation();
      if (typedDeviceCell === element.dataset.deviceCell) typedDeviceCell = '';
      element.value = element.defaultValue;
      element.select();
    }
    else if (event.key === 'Enter' && element.hasAttribute?.('data-device-add')) { event.preventDefault(); void addDevicesByIp(element.value); }
  });
  root.addEventListener('paste', event => {
    const element = event.target, text = event.clipboardData?.getData('text') ?? '';
    // Several addresses pasted at once add several devices.
    if (!element.hasAttribute?.('data-device-add') || !/[\s,;]/.test(text.trim())) return;
    event.preventDefault();
    void addDevicesByIp(text);
  });
