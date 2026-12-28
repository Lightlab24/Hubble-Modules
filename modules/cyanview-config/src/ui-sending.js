  // ── Sending ──
  // Send, Not sent and how a send is going are in the page's header. The worker sends and says how far it is, so closing the
  // page stops nothing, and every window shows the same.
  /** A question with more than one way to go on. Resolves to the id of the button pressed, or null. */
  function askChoice({ title, message = '', body, actions, size }) {
    const words = document.createElement('div');
    if (message) words.innerHTML = '<p data-hubble-dialog-text>' + esc(message) + '</p>';
    if (body) words.append(body);
    return mountDialog({ title, body: words, actions, ...(size ? { size } : {}), onError: error => console.error('Cyanview:', error) }).closed;
  }
  const sendingNow = () => sendState.state !== 'idle';
  const headerSlot = root.querySelector('[data-slot="send-mode"]').closest('[data-role="send-mode-control"]');
  headerSlot.insertAdjacentHTML('beforebegin', '<span class="cv-send-progress" data-role="send-progress" role="status"></span><button type="button" data-hubble-button="quiet" data-hubble-key="stop-send" data-action="stop-send" hidden>Stop</button>' +
    '<button type="button" class="hc-pending-toggle" data-hubble-button="quiet" data-hubble-key="not-sent" data-hubble-count="0" data-action="toggle-pending-sends" aria-haspopup="dialog">Not sent</button>');
  headerSlot.insertAdjacentHTML('afterend', '<button type="button" data-hubble-button="main" data-hubble-key="send-all" data-busy-verb="Sending" data-action="send-all-pending">' + icon('send') + 'Send all</button>');
  const pendingAside = document.createElement('div');
  pendingAside.className = 'hc-pending-sends'; pendingAside.dataset.role = 'pending-sends';
  pendingAside.innerHTML = '<h3 class="cv-pop-title">Pending changes</h3><div class="hc-pending-list" data-hubble-region data-role="pending-sends-list"></div><footer class="cv-pop-foot"><button type="button" data-hubble-button="danger" data-hubble-key="cancel-all-pending" data-action="cancel-all-pending">Discard all changes</button><span data-hubble-spacer></span><button type="button" data-hubble-button="main" data-hubble-key="send-all-panel" data-busy-verb="Sending" data-action="send-all-pending">Send all</button></footer>';
  let pendingGroups = [];
  // Changes of another kind that wait here too, from a part of the page of its own (Panel settings). Each kind lists its
  // groups and draws, sends and cancels them.
  var extraPendingKinds = extraPendingKinds || [];
  const extraPendingGroups = () => extraPendingKinds.flatMap(kind => kind.groups().map(group => ({ kind, group })));
  const pendingTotal = () => pendingGroups.reduce((sum, group) => sum + group.lines.length, 0) + extraPendingGroups().reduce((sum, item) => sum + item.kind.count(item.group), 0);
  // The list hangs from Not sent in the header, so it is in one place on every tab.
  const pendingPopover = mountPopover({ anchor: action('toggle-pending-sends'), body: pendingAside, label: 'Pending changes', align: 'end', width: 440, onOpen: () => paintPendingSends(), onError: error => console.error('Cyanview:', error) });
  function setPendingSendsOpen(open) { if (open) pendingPopover.open(); else pendingPopover.close(); }
  let pendingQueued = false;
  function schedulePendingSends() { if (pendingQueued) return; pendingQueued = true; queueMicrotask(() => { pendingQueued = false; paintPendingSends(); }); }
  function pendingSendCounts() { return { total: pendingTotal(), sending: Object.values(sendState.cameras).filter(row => row.active).length }; }
  function paintPendingSends() {
    pendingGroups = planLoaded ? changeGroups(show, planLive) : [];
    const total = pendingTotal(), toggle = action('toggle-pending-sends'), list = pendingAside.querySelector('[data-role="pending-sends-list"]');
    setAttr(toggle, 'data-hubble-count', total); setAttr(toggle, 'data-pending', String(total > 0)); setAttr(toggle, 'aria-label', 'Not sent, ' + total); toggle.disabled = !total;
    if (!total && pendingPopover.isOpen()) pendingPopover.close();
    for (const button of root.querySelectorAll('[data-action="send-all-pending"]')) { setButtonBusy(button, sendState.state === 'sending'); button.disabled = !total && !sendingNow(); }
    const line = (group, row) => '<li class="hc-pending-line" data-change="' + esc(row.id) + '"><span class="hc-pending-name">' + esc(row.text) + '</span>' + (row.was === undefined ? '' : '<span class="hc-pending-values"><span>' + esc(row.was) + '</span> → <strong>' + esc(row.now) + '</strong></span>') + (row.cancel ? '<button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="cancel:' + esc(row.id) + '" data-action="cancel-change" data-group="' + esc(group.id) + '" data-change="' + esc(row.id) + '" aria-label="' + esc('Cancel ' + row.text + ', ' + group.title) + '">' + icon('undo-2') + '</button>' : '') + '</li>';
    const extras = extraPendingGroups().map(item => item.kind.markup(item.group)).join(''), markup = total ? extras + pendingGroups.map(group => '<section class="hc-pending-group" data-pending-group="' + esc(group.id) + '"><header><strong>' + esc(group.title) + '</strong>' + (group.waits ? '<span data-hubble-tag data-tone="off">Waiting for ' + esc(group.waits) + '</span>' : '') + '<span data-hubble-spacer></span>' + (group.lines.some(row => row.cancel) ? '<button type="button" data-hubble-button="quiet" data-hubble-key="cancel-group:' + esc(group.id) + '" data-action="cancel-group" data-group="' + esc(group.id) + '">Cancel</button>' : '') +
      (group.kind === 'camera' ? '<button type="button" data-hubble-button="quiet" data-hubble-key="send-group:' + esc(group.id) + '" data-action="send-group" data-group="' + esc(group.id) + '">Send</button>' : '') + '</header><ul>' + group.lines.map(row => line(group, row)).join('') + '</ul></section>').join('') : '<p data-hubble-empty>Everything is on the controllers.</p>';
    if (list.paintedMarkup !== markup) { list.innerHTML = markup; list.paintedMarkup = markup; icons(); }
    pendingPopover.update();
    const wrong = planLoaded ? show.cameras.filter(camera => { const ip = String(camera.settings.ip ?? '').trim(); return ip && !ipv4(ip) || camera.type === 'RIO' && lanText(show, camera).invalid; }).map(camera => camera.number) : [];
    setText($('pending-summary'), wrong.length ? (wrong.length > 1 ? 'Cameras ' : 'Camera ') + listWords(wrong) + ': invalid setting' : sendingNow() ? 'Sending' : total ? total + ' not sent' : planLoaded && show.cameras.some(camera => camera.confirmed) ? 'All changes verified' : '');
    setAttr($('pending-summary'), 'data-tone', wrong.length ? 'failure' : total ? 'attention' : null);
  }

  /** Which of the cameras a send would interrupt are recording. */
  const recordingCameras = ids => ids.filter(id => cameraControlState.cameras?.[id]?.recording === 'recording').map(planCamera).filter(Boolean);
  async function startSend(what) {
    if (tourSampleActive) { toast(TOUR_SAMPLE_NOTICE); return; }
    keepRows();
    if (what === 'all') { for (const kind of extraPendingKinds) void kind.sendAll(); if (!pendingGroups.length) return; }
    const scope = what === 'all' ? undefined : scopeOf(show, what.cameras, what.settings, what.controllers), touched = interrupts(show, scope), recording = recordingCameras(touched);
    if (recording.length) {
      const busy = new Set(recording.map(row => row.id)), others = (what === 'all' ? pendingGroups.filter(group => group.kind === 'camera').map(group => group.id) : [...what.cameras]).filter(id => !busy.has(id)), one = recording.length === 1;
      const answer = await askChoice({ title: (one ? 'Camera ' : 'Cameras ') + listWords(recording.map(row => row.number)) + (one ? ' is recording' : ' are recording'), message: 'Sending interrupts RCP control of ' + (one ? 'this camera' : 'these cameras') + ' for a few seconds.', actions: [{ id: 'all', label: 'Send anyway', kind: 'danger' }, ...(others.length ? [{ id: 'rest', label: 'Send other cameras', kind: 'main' }] : [])] });
      if (!answer) return;
      if (answer === 'rest') what = { cameras: others, settings: what.settings, controllers: what.controllers };
    }
    try { remember(); sendMine = true; await moduleBridge.sendStart(what === 'all' ? { scope: 'all' } : { cameras: [...what.cameras], settings: what.settings === true, controllers: what.controllers ?? [] }); }
    catch (error) { failureToast('That could not be sent', { detail: error?.message }); }
  }
  // Auto send takes a camera's settings as they are typed. Type, controller, Master and clear changes wait for Send all.
  const autoSending = new Set(); let autoSendTimer = null;
  function autoSend(ids) {
    if (tourSampleActive || ui.sendMode !== 'Auto send' || !moduleBridge || moduleBridge.preview) return;
    for (const id of ids) { const camera = planCamera(id); if (camera?.confirmed && !cameraRowInvalid(cameras.find(row => row.id === id))) autoSending.add(id); }
    if (!autoSending.size) return;
    clearTimeout(autoSendTimer);
    autoSendTimer = setTimeout(() => { const due = [...autoSending].filter(id => cameraDifference(show, planCamera(id) ?? { confirmed: null, settings: {} }).fields?.length); autoSending.clear(); if (due.length) void startSend({ cameras: due, settings: true }); }, 60);
  }
  const cameraRowInvalid = row => !row || !!valid(row, 'camera', [...row.dirty]);
  const sendItems = async () => {};

  let sendFailuresSaid = new Set(), interruptedSaid = false, sendSeen = new Set(), sendStarted = 0, sendMine = false, sentNote = '', sentNoteTimer = null;
  function sayProgress(markup) { const at = $('send-progress'); if (at.paintedMarkup !== markup) { at.innerHTML = markup; at.paintedMarkup = markup; } }
  function clearSentNote() { if (!sentNote) return; sentNote = ''; clearTimeout(sentNoteTimer); if (!sendingNow()) sayProgress(''); }
  function saySent(words) { sentNote = words; clearTimeout(sentNoteTimer); sentNoteTimer = setTimeout(clearSentNote, 30000); sayProgress('<span class="cv-dim">' + esc(words) + '</span>'); }
  function paintProgress(next) {
    if (next.state === 'idle') { if (!sentNote) sayProgress(''); return; }
    if (next.state === 'stopping') { sayProgress('<b>Stopping</b>'); return; }
    if (next.state === 'waiting') { const ids = [...new Set([...Object.values(next.cameras), ...Object.values(next.controllers)].map(row => row.waits).filter(Boolean))]; sayProgress('<span class="cv-warn">Waiting for ' + esc(listWords(ids.map(id => planController(id) ? spokenName(show, planController(id)) : id))) + '</span>'); return; }
    // What is left is told by how long the steps so far took, once there are some.
    const elapsed = performance.now() - sendStarted, gone = next.done + (next.part || 0), left = next.done >= 2 ? Math.max(1, Math.ceil(elapsed / gone * (next.total - gone) / 1000)) : 0;
    sayProgress('<b>Sending ' + (sendSeen.size ? countOf(sendSeen.size, 'camera') : 'changes') + '</b><progress data-hubble-progress max="' + Math.max(1, next.total) + '" value="' + (next.done + (next.part || 0)) + '" aria-label="Sending"></progress><span class="cv-dim">' + (left ? 'about ' + left + ' s left' : next.done + ' of ' + next.total) + '</span>');
  }
  function takeSendState(next) {
    if (JSON.stringify(next) === JSON.stringify(sendState)) return;
    const before = sendState, heard = before.run !== undefined, fresh = next.run !== before.run; sendState = { steps: {}, sent: [], ...next };
    if (fresh && (next.state !== 'idle' || heard)) { sendSeen = new Set(); sendStarted = performance.now(); sentNote = ''; sendFailuresSaid = new Set(); }
    for (const id of [...Object.keys(next.cameras), ...sendState.sent]) sendSeen.add(id);
    for (const row of cameras) row.jobs = sendingNow() && next.cameras[row.id]?.active ? 1 : 0;
    // A row drawn while it was sending has its delete button off, and the rows aren't drawn again when that ends.
    const working = new Set(cameras.filter(row => row.jobs).map(row => row.id)); for (const bin of root.querySelectorAll('button[data-clear-row]')) bin.disabled = working.has(bin.dataset.clearRow);
    paintProgress(next);
    const stop = action('stop-send'); stop.hidden = !sendingNow(); stop.disabled = next.state === 'stopping'; setText(stop, next.state === 'waiting' ? 'Cancel' : 'Stop');
    // One that was over before this page heard of it has ended all the same.
    if (next.state === 'idle' && (before.state !== 'idle' || heard && fresh)) sendEnded(before, sendState);
    if (next.interrupted && !interruptedSaid) { interruptedSaid = true; toast('Sending was interrupted. Completed steps are kept, and the rest is under Not sent.'); void moduleBridge.sendSeen?.(); }
    paintSync(); schedulePendingSends(); paintSending(); paintSyncSteps(); renderDeviceSheet();
  }
  /** What a send came to, in the header and in History, and what failed in one message. */
  function sendEnded(before, next) {
    const failed = Object.entries(next.failed), sent = next.sent.filter(id => !next.failed[id]).length, stopped = before.state === 'stopping' && before.done < before.total, seconds = Math.max(1, Math.round((next.ms ?? performance.now() - sendStarted) / 1000));
    const words = (stopped ? 'Stopped. ' : '') + (sent && !stopped ? 'Sent ' + countOf(sent, 'camera') + ' in ' + seconds + ' s' : stopped ? 'Remaining changes not sent' : failed.length ? '' : 'Sent');
    if (words) saySent(words);
    clearedToRemove(next);
    if (sendMine) { sendMine = false; show = remembered(show, (stopped ? 'Stopped sending' : sent ? 'Sent ' + countOf(sent, 'camera') + ' in ' + seconds + ' s' : 'Sent changes') + (failed.length ? ', ' + failed.length + ' failed' : '')); rememberPage(); paintSidePanel(); }
    if (!failed.length) return;
    for (const [id, why] of failed) sendFailuresSaid.add(id + why);
    const named = id => planCamera(id) ? 'Camera ' + planCamera(id).number : planController(id) ? spokenName(show, planController(id)) : 'A change', ids = failed.map(([id]) => id).filter(id => planCamera(id)), first = ids[0];
    const held = failed.map(([id, why]) => heldAddress(why, id)).find(Boolean);
    void hubbleToast({ kind: 'failure', title: failed.length === 1 ? named(failed[0][0]) + ' was not fully configured' : failed.length + (ids.length === failed.length ? ' cameras' : ' changes') + ' were not fully configured',
      message: (failed.length === 1 ? whyWords(failed[0][1]) : failed.slice(0, 4).map(([id, why]) => named(id) + ': ' + whyWords(why)).join('. ') + (failed.length > 4 ? '. And ' + (failed.length - 4) + ' more' : '')) + '. All previous steps completed.',
      actions: [held ? { label: 'Remove it from ' + shortName(held.serial) + '…', onPress: () => void freeAddress(held) } : { label: failed.length === 1 ? 'Retry' : 'Retry all', onPress: () => void startSend(ids.length === failed.length ? { cameras: ids } : 'all') }, ...(first ? [{ label: 'Show camera', onPress: () => showCamera(first) }] : [])] });
  }
  // An address that a controller outside Devices still has: the one that was there before, as a rule, taken out of Hubble with
  // its camera and LAN IP still on it.
  const heldAddress = (why, id) => { const said = /can’t have (\S+): (CY-\S+) has it/.exec(why ?? ''); return said ? { address: said[1], serial: said[2], wants: planController(id)?.id ?? (planCamera(id) ? hostOf(show, planCamera(id))?.id : '') } : null; };
  const whyWords = why => why.replace(/CY-[A-Z]+-\d+-\d+/g, serial => shortName(serial)) + (/can’t have \S+: CY-/.test(why) ? ', and it isn’t in Devices' : '');
  /** Who gives up a LAN IP two controllers have: the one the plan doesn't give it to, or else the other one. */
  function lanToFree(clash) {
    const plans = id => { const row = planController(id); return !!row && !row.untouched && [lanOf(show, row), ...row.extraLans.map(lan => lan.address)].some(lan => ipOf(lan) === clash.address); };
    if (!clash.id || !plans(clash.id) || plans(clash.wants)) return clash;
    const mine = planController(clash.wants);
    return { ...clash, id: clash.wants, serial: mine.serial, wants: clash.id };
  }
  async function freeAddress(held) {
    const name = shortName(held.serial), target = planController(held.wants), then = target ? ' Then ' + spokenName(show, target) + ' can use it.' : '', cameras = target ? camerasOn(show, target.id).map(row => row.id) : [];
    if (held.id) {
      if (await askChoice({ title: 'Remove ' + held.address + ' from ' + name + '?', message: 'Its cameras stay on it.' + then, actions: [{ id: 'lan', label: 'Remove LAN IP', kind: 'danger' }] }) !== 'lan') return;
      try { await moduleBridge.takeLans(held.id); } catch (error) { failureToast(name + ' could not be read', { detail: error?.message }); return; }
      // It may be in the plan, or only on the controller. Then nothing in the plan changes, and a send takes it off.
      if (!samePlans(dropLan(show, held.id, held.address), show) && editPlan('Removed LAN IP ' + held.address + ' from ' + name, plan => dropLan(plan, held.id, held.address))) return;
      void startSend({ cameras, controllers: [held.id, ...(target ? [target.id] : [])] });
      return;
    }
    const saved = (show.savedDevices ?? []).find(row => String(row.serial).toUpperCase() === held.serial.toUpperCase());
    // The address its serial gives is its own. The one in question can be answered by the other controller.
    let reply, failure;
    for (const address of new Set([baseFromSerial(held.serial), saved?.base, saved?.address, held.address].filter(Boolean))) {
      try { const answer = await moduleBridge.probe(address); if (answer.found.serial.toUpperCase() === held.serial.toUpperCase()) { reply = answer; break; } failure ??= shortName(answer.found.serial) + ' answered in place of it'; }
      catch (error) { failure ??= error?.message; }
    }
    if (!reply) { failureToast(name + ' could not be read', { detail: failure }); return; }
    const there = reply.existing.filter(row => !row.copy), on = there.map(row => row.number + ' · ' + row.name), moved = there.filter(row => show.cameras.some(camera => camera.number === String(row.number) && hostOf(show, camera)?.serial));
    const answer = await askChoice({ title: 'Remove ' + held.address + ' from ' + name + '?', message: (target ? spokenName(show, target) + ' can use it then. ' : '') + name + ' goes into Devices as a spare.' + (on.length ? ' It still has ' + listWords([...on.slice(0, 4), ...(on.length > 4 ? [(on.length - 4) + ' more'] : [])]) + (moved.length ? ', so clear it if ' + (moved.length === 1 ? 'that camera is' : 'those cameras are') + ' on another controller now.' : '.') : ''),
      actions: [...(on.length ? [{ id: 'clear', label: 'Clear ' + name, kind: 'danger' }] : []), { id: 'lan', label: 'Remove LAN IP only', kind: on.length ? 'quiet' : 'danger' }] });
    if (answer !== 'clear' && answer !== 'lan') return;
    const clear = answer === 'clear';
    if (!editPlan(name + ' added as a spare' + (clear ? ', to be cleared' : '. LAN IP ' + held.address + ' removed'), plan => { const next = withSaved(addController(plan, reply.found, { clear }), reply.found); return clear ? next : dropLan(next, reply.found.id, held.address); })) void startSend({ cameras, controllers: [reply.found.id, ...(target ? [target.id] : [])] });
  }
  // A clash is said once, when it is first seen. After that it is on the camera and in Devices.
  const clashesSaid = new Set();
  function noteClashes() {
    const now = new Map((observed.clashes ?? []).map(row => [row.address + ' ' + (row.outside ?? row.controllers.join(' ')), row]));
    for (const key of clashesSaid) if (!now.has(key)) clashesSaid.delete(key);
    for (const [key, row] of now) {
      if (clashesSaid.has(key)) continue;
      const clash = lanClashOf(row.controllers[0]);
      clashesSaid.add(key);
      if (!clash || clash.address !== row.address) continue;
      const free = lanToFree(clash);
      void hubbleToast({ kind: 'failure', title: spokenName(show, planController(row.controllers[0])) + ' and ' + clash.other + ' have the same LAN IP', message: row.address + '. Cameras on both can drop until one gives it up.', actions: [{ label: 'Remove it from ' + shortName(free.serial) + '…', onPress: () => void freeAddress(free) }] });
    }
  }
  function showCamera(id) {
    setTab('setup');
    const cell = root.querySelector('table[data-camera-device="' + cameraSetupSheet + '"] td[data-camera="' + CSS.escape(id) + '"][data-column="source"]');
    cell?.scrollIntoView({ block: 'center', inline: 'nearest' });
    const sheet = cell && cameraSheets.get(cell.closest('table')), at = cell && cameraAddress(cell);
    if (at) sheet?.controls?.select(at, at);
  }
  /** Cells being written pulse, on the sheet only: a veil over the cell, since the cell itself is Hubble's to draw. */
  function paintSending() {
    for (const cell of root.querySelectorAll('table[data-camera-device] td[data-camera]')) {
      const active = sendingNow() && sendState.cameras[cell.dataset.camera]?.active && cell.classList.contains('hc-changed'), veil = cell.querySelector(':scope > .cv-writing');
      if (active && !veil) cell.insertAdjacentHTML('beforeend', '<i class="cv-writing" data-hubble-own="A cell being written to its controller pulses" aria-hidden="true"></i>'); else if (!active) veil?.remove();
    }
  }
  // ── Sync ──
  const syncTones = { sync: 'ok', unchecked: 'ok', 'not-sent': 'wait', queued: 'wait', sending: 'go', pending: 'wait', elsewhere: 'ask', unassigned: 'ask', differs: 'bad', missing: 'bad', unlinked: 'bad', failed: 'bad', problem: 'bad', 'not-working': 'ask' };
  const stepMarks = { done: 'd', active: 'a', next: 'w', failed: 'x' };
  const stepBars = rows => rows?.length ? '<span class="cv-segs" data-hubble-own="One bar for each step of a camera’s send, which the kit’s progress bar can’t show" aria-hidden="true">' + rows.map(row => '<i class="' + stepMarks[row[1]] + '"' + (row[1] === 'active' ? ' style="--cv-part:' + Math.round((row[2] || 0) * 100) + '%"' : '') + '></i>').join('') + '</span>' : '';
  function syncMarkup(row) {
    const camera = planCamera(row.id);
    if (!camera) return '';
    const said = syncText(show, camera, planLive, sendState);
    return '<button type="button" class="cv-sync" tabindex="-1" data-tone="' + syncTones[said.state] + '" data-action="open-sync" data-camera-id="' + esc(row.id) + '"><span>' + esc(said.text) + '</span>' + (sendingNow() ? stepBars(sendState.steps?.[row.id]) : '') + '</button>';
  }
  function paintSync() {
    for (const row of cameras) { const markup = syncMarkup(row); for (const cell of root.querySelectorAll('[data-sync-id="' + CSS.escape(row.id) + '"]')) if (cell.paintedMarkup !== markup) { const held = cell.firstElementChild, made = document.createElement('template'); made.innerHTML = markup; const next = made.content.firstElementChild; if (held?.classList.contains('cv-sync') && next) { held.dataset.tone = next.dataset.tone; held.replaceChildren(...next.childNodes); } else cell.innerHTML = markup; cell.paintedMarkup = markup; } }
    refreshCameraStates();
  }
  const syncResult = () => 'In sync';
  // A press on Sync shows every step of that camera, or what is to be decided about it.
  let syncSteps = null;
  function syncStepsMarkup(id) {
    const camera = planCamera(id), host = camera && hostOf(show, camera), seen = observed.cameras?.[id], failed = sendState.failed[id] ?? (host?.kind === 'RIO' ? sendState.failed[host.id] : undefined), rows = sendState.steps?.[id] ?? [], step = sendState.cameras[id];
    if (!camera) return '';
    const title = words => '<h3 class="cv-pop-title">' + esc(words) + '</h3>', press = (name, label, note = '', danger = false) => '<button type="button" class="cv-pop-item' + (danger ? ' cv-danger' : '') + '" data-hubble-own="A line of a list in Hubble’s popover, as a menu’s" data-hubble-key="sync:' + name + '" data-sync-do="' + name + '"><span>' + esc(label) + '</span>' + (note ? '<small>' + esc(note) + '</small>' : '') + '</button>';
    const line = (mark, words, note, tone) => '<li data-tone="' + tone + '"><span aria-hidden="true">' + mark + '</span><span>' + esc(words) + '</span><small>' + esc(note) + '</small></li>';
    if (sendingNow() && rows.length) return title('Camera ' + camera.number + ', in order') + '<ol class="cv-steps">' + rows.map(([words, at, ms]) => line({ done: '✓', active: '●', next: '○', failed: '!' }[at], words, at === 'done' ? (ms / 1000).toFixed(1) + ' s' : at === 'active' ? 'sending' : at === 'failed' ? 'no response' : step?.waits ? 'waiting' : 'queued', at)).join('') + '</ol>' + (step?.waits ? press('cancel', 'Cancel sending camera ' + camera.number) : '');
    const wrong = syncText(show, camera, planLive, sendState).problem;
    const clash = wrong?.kind === 'lan-clash' && host && lanClashOf(host.id);
    if (clash) { const free = lanToFree(clash); return title(wrong.detail) + '<p class="cv-pop-note">' + esc(wrong.check[0]) + '.' + (clash.cameras.length ? ' ' + esc(clash.other) + ' isn’t in Devices, and has ' + esc(listWords(clash.cameras.slice(0, 4))) + '.' : clash.id ? '' : ' ' + esc(clash.other) + ' isn’t in Devices.') + '</p>' + press('free-clash', 'Remove ' + clash.address + ' from ' + shortName(free.serial) + '…', '', true) + press('settings', 'Settings for ' + spokenName(show, host) + '…'); }
    if (wrong) return title(wrong.detail) + '<p class="cv-pop-note">Check:</p><ol class="cv-steps">' + wrong.check.map(words => line('•', words, '', 'next')).join('') + '</ol>' + (host?.serial ? press('settings', 'Settings for ' + spokenName(show, host) + '…') : '');
    const where = seen && planController(seen.controller) ? spokenName(show, planController(seen.controller)) : 'its controller';
    if (seen?.kind === 'differs') {
      const fields = Object.keys(seen.values ?? {}), said = field => field === 'password' ? 'another password' : String(seen.values[field] ?? ''), now = field => field === 'password' ? '' : String(field === 'number' ? camera.number : field === 'name' ? camera.name : camera.settings[field] ?? ''), one = fields.length === 1 ? fields[0] : '';
      return title(one ? where + ' has ' + settingWord(one).replace(/^[A-Z](?=[a-z])/, letter => letter.toLowerCase()) + ' ' + said(one) : where + ' has other values for ' + listWords(fields.map(settingWord))) + press('keep', 'Keep sheet value' + (one ? '' : 's'), one && now(one)) + press('use', 'Use controller value' + (one ? '' : 's'), one && said(one));
    }
    if (seen?.kind === 'missing') return title('Camera ' + camera.number + ' was deleted from ' + where) + press('restore', 'Restore to controller', 'on Send all') + press('delete', 'Delete from sheet', '', true);
    if (seen) return title('Master cannot reach ' + (host ? spokenName(show, host) : where)) + press('restore', 'Retry', 'on Send all') + (host?.serial ? press('settings', 'Connection settings…') : '');
    const held = failed && heldAddress(failed, host?.id);
    if (held) return title(whyWords(failed)) + '<p class="cv-pop-note">' + esc(shortName(held.serial)) + ' isn’t in Devices, so Hubble leaves it alone until you say so.</p>' + press('free', 'Remove ' + held.address + ' from ' + shortName(held.serial) + '…', '', true) + press('retry', 'Retry');
    if (failed) return title(whyWords(failed)) + (camera.confirmed?.partial ? '<p class="cv-pop-note">Camera ' + esc(camera.number) + ' is partially configured.</p>' : '') + press('retry', camera.confirmed?.partial ? 'Complete configuration' : 'Retry step');
    if (!host?.serial) return title('Camera ' + camera.number + ' has no controller assigned') + press('assign', 'Assign controller…');
    const group = changeGroups(show, planLive).find(item => item.id === id), network = changeGroups(show, planLive).find(item => item.id === 'controller:' + host.id), lines = [...(group?.lines ?? []), ...(host.kind === 'RIO' ? network?.lines ?? [] : [])];
    return lines.length ? title('Camera ' + camera.number + ', not sent') + '<ol class="cv-steps">' + lines.map(item => line('○', item.text, item.now ?? '', 'next')).join('') + '</ol>' + press('send', 'Send camera ' + camera.number) : title('Camera ' + camera.number) + '<ol class="cv-steps">' + line('✓', 'Matches ' + spokenName(show, host), '', 'done') + '</ol>';
  }
  function paintSyncSteps() { if (!syncSteps) return; const markup = syncStepsMarkup(syncSteps.id); if (syncSteps.body.paintedMarkup !== markup) { syncSteps.body.innerHTML = markup; syncSteps.body.paintedMarkup = markup; syncSteps.popover?.update(); } }
  function openSyncSteps(button) {
    if (syncSteps?.button === button) return;
    syncSteps?.popover.dispose();
    const mine = syncSteps = { id: button.dataset.cameraId, button, body: document.createElement('div'), popover: null };
    mine.body.className = 'cv-sync-steps';
    paintSyncSteps();
    mine.popover = mountPopover({ anchor: button, body: mine.body, label: 'Sync', width: 330, onClose: () => setTimeout(() => { if (syncSteps === mine) syncSteps = null; mine.popover.dispose(); }, 0), onError: error => console.error('Cyanview:', error) });
    mine.body.addEventListener('click', event => { const pressed = event.target.closest('[data-sync-do]'); if (pressed) { mine.popover.close(); setTimeout(() => syncDo(pressed.dataset.syncDo, mine.id), 0); } });
    mine.popover.open();
  }
  function syncDo(what, id) {
    const camera = planCamera(id), host = camera && hostOf(show, camera);
    if (!camera) return;
    if (what === 'keep' || what === 'use') void resolveDifference(id, what === 'use');
    else if (what === 'restore') editPlan('Camera ' + camera.number + ' will be reconfigured on Send all', plan => restoreToController(plan, id), { undo: true });
    else if (what === 'delete') void deleteCameraRows(cameras.filter(row => row.id === id));
    else if (what === 'retry' || what === 'send') void startSend({ cameras: [id] });
    else if (what === 'cancel') void moduleBridge.sendCancel(id);
    else if (what === 'settings') openControllerPanel(host.id);
    else if (what === 'assign') openCameraController(id);
    else if (what === 'free-clash') { const clash = host && lanClashOf(host.id); if (clash) void freeAddress(lanToFree(clash)); }
    else if (what === 'free') { const at = hostOf(show, planCamera(id)), held = at && heldAddress(sendState.failed[id] ?? sendState.failed[at.id] ?? '', at.id); if (held) void freeAddress(held); }
  }
  async function resolveDifference(id, useController) {
    try {
      const { values } = await moduleBridge.observedValues(id);
      if (!values) return;
      const number = planCamera(id)?.number;
      editPlan((useController ? 'Took the controller’s values for camera ' : 'Kept the sheet’s values for camera ') + number, plan => useController ? useControllerValues(plan, id, values) : keepSheetValues(plan, id, values), { undo: true });
    } catch (error) { failureToast('The controller’s values could not be read', { detail: error?.message }); }
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button');
    if (!button || button.disabled) return;
    if (extraPendingKinds.some(kind => kind.click(button))) return;
    const group = pendingGroups.find(row => row.id === button.dataset.group);
    switch (button.dataset.action) {
      case 'send-all-pending': void startSend('all'); break;
      case 'stop-send': void moduleBridge.sendStop(); break;
      case 'send-group': if (group) void startSend({ cameras: [group.id] }); break;
      case 'cancel-change': if (group) editPlan('Cancelled a change to ' + group.title, plan => cancelledChange(plan, group, group.lines.find(row => row.id === button.dataset.change)), { undo: true }); break;
      case 'cancel-group': if (group) editPlan('Cancelled the changes to ' + group.title, plan => cancelledChange(plan, group), { undo: true }); break;
      case 'cancel-all-pending': { const groups = pendingGroups; for (const kind of extraPendingKinds) kind.cancelAll(); editPlan('Changes discarded', plan => groups.reduce((next, row) => cancelledChange(next, row), plan), { undo: true }); break; }
      case 'open-sync': openSyncSteps(button); break;
    }
  });
  async function refreshLive() {
    setButtonBusy(refreshAllButton, true);
    try { const reply = await moduleBridge.refresh(); await restoreCameraChoiceCatalogs(); renderCameras(); if (!reply.failed?.length) toast('All controllers refreshed. The plan was not changed.'); else toast(listWords(reply.failed.map(controllerName)) + ' did not respond'); }
    catch (error) { failureToast('The controllers could not be read', { detail: error?.message }); }
    finally { setButtonBusy(refreshAllButton, false); }
  }
  const requestRefreshAll = () => void refreshLive();
