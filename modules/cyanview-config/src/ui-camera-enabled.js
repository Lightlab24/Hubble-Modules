  // Camera Enabled is Cyanview's own Enabled setting on each camera, not Hubble's Camera Control Enabled
  // checkmark. A REMI copy follows the camera it comes from, so its switch is locked. Refresh switches a
  // camera off and on again, then each copy made from it, which brings back a copy its RCP stopped selecting.
  let cameraEnabledJobs = [];
  const cameraEnabledSent = new Set();
  // The cameras whose Refresh is running: their Refresh is busy (Hubble's spinner and Refreshing), not greyed out.
  const cameraRefreshing = new Set();
  const cameraEnabledJob = camera => cameraEnabledJobs.find(job => job.device === camera.device && job.key === camera.elementKey);
  // The cell holds Hubble's On | Off switch (a segmented cell of the page kit's sheet, cameraEnabledSheetCell), then
  // Refresh, then a note while a job runs or when the camera follows another: Hubble's note in a cell, drawn at the
  // sheet's size in its grey and cut with its own ellipsis, which says itself whole to a resting pointer. All three
  // stand straight in the cell, as Hubble's contract writes them: Hubble keeps the switch and Refresh at their own
  // width, places Refresh 4px after the switch in the row's middle, and cuts only the note. In a box of the page's
  // own the note was cut mid-letter at 16 and 24px. Refresh is Hubble's quiet button; busy, Hubble draws its spinner
  // where its icon is. The keyboard reaches it through the row's menu (Refresh camera), since nothing inside the
  // sheet is a Tab stop.
  function cameraEnabledCell(camera) {
    if (!camera.elementKey || !camera.device) return '<span data-hubble-cell-empty></span>';
    const copy = importedCamera(camera), job = cameraEnabledJob(camera);
    const busy = !!job || cameraEnabledSent.has(camera.id) || !!camera.deleting || !!camera.jobs;
    const refreshing = cameraRefreshing.has(camera.id);
    const where = 'camera ' + camera.number + ' on ' + (device(camera.device)?.name || camera.device);
    const source = copy ? remiDeviceName(camera.remi?.peer || camera.remiPeer) : '';
    const refresh = '<button data-hubble-button="quiet" data-icon-only="true" tabindex="-1" data-hubble-key="refresh-camera:' + esc(camera.id) +
      '" type="button" class="hc-row-refresh-button" data-busy-verb="Refreshing"' + (refreshing ? ' aria-busy="true"' : '') + ' data-action="refresh-camera" data-refresh-row="' + esc(camera.id) +
      '" aria-label="Refresh ' + esc(where) + '" data-hubble-tip="' + esc(copy ? 'Off and on again on this RCP, then any copies made from it' : 'Off and on again, then its REMI copies') + '"' + (busy && !refreshing ? ' disabled' : '') + '>' + icon('refresh-cw') + '</button>';
    const note = job ? job.text : copy ? 'follows ' + source : '';
    return '<span data-hubble-cell-control></span>' + refresh + (note ? '<span data-hubble-cell-note data-camera-enabled-note data-hubble-tip="' + esc(note) + '">' + esc(note) + '</span>' : '');
  }
  /** What Hubble draws in the cell: the switch, off while a job runs on the camera, or locked on a REMI copy. */
  function cameraEnabledSheetCell(camera) {
    if (!camera.elementKey || !camera.device) return { value: '', readOnly: true };
    const copy = importedCamera(camera), job = cameraEnabledJob(camera);
    const busy = !!job || cameraEnabledSent.has(camera.id) || !!camera.deleting || !!camera.jobs;
    const cell = { kind: 'segmented', value: camera.cameraEnabled === true ? 'on' : camera.cameraEnabled === false ? 'off' : '', choices: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }] };
    if (copy) return { ...cell, disabledReason: 'Follows ' + remiDeviceName(camera.remi?.peer || camera.remiPeer) };
    if (busy) return { ...cell, disabledReason: job ? job.text : camera.deleting ? 'This camera is being deleted' : 'Camera Enabled is being changed' };
    return cell;
  }
  // What Hubble's switch shows for each camera, as last told to Hubble. The switch's side and its lock come from the
  // camera and not from the cell, so a report can change them without a cell being written.
  const cameraEnabledShown = new Map();
  function paintCameraEnabled(rows = cameras) {
    let painted = false, changed = false;
    for (const camera of rows) for (const cell of root.querySelectorAll('td[data-column="cameraEnabled"][data-camera="' + CSS.escape(camera.id) + '"]')) {
      // Compared with what was last written: Hubble draws its switch into the slot, so the cell itself always differs.
      const markup = cameraEnabledCell(camera);
      if ((cell.paintedEnabled ?? cell.dataset.paintedEnabled) !== markup) { cell.innerHTML = markup; cell.paintedEnabled = markup; painted = true; }
    }
    for (const camera of rows) {
      const shown = JSON.stringify(cameraEnabledSheetCell(camera));
      if (cameraEnabledShown.get(camera.id) !== shown) { cameraEnabledShown.set(camera.id, shown); changed = true; }
    }
    if (painted) icons();
    // Hubble reads every cell of every camera sheet again when told to (12,096 cells on 288 cameras), so it is told
    // only after a paint that changed a cell or a switch, not at each report from the controllers (Dec 13, 2026).
    if (painted || changed) refreshCameraStates();
  }
  function applyCameraEnabledJobs(jobs) {
    if (!Array.isArray(jobs)) return;
    const text = JSON.stringify(jobs);
    if (text === JSON.stringify(cameraEnabledJobs)) return;
    cameraEnabledJobs = jobs;
    paintCameraEnabled();
  }
  async function runCameraEnabled(camera, mode) {
    if (!moduleBridge || moduleBridge.preview) { toast('Sample data does not send commands to equipment'); return; }
    if (!camera?.elementKey || cameraEnabledSent.has(camera.id)) return;
    const before = camera.cameraEnabled, where = 'Camera ' + camera.number + ' on ' + (device(camera.device)?.name || camera.device);
    cameraEnabledSent.add(camera.id);
    if (mode === 'refresh') cameraRefreshing.add(camera.id);
    // The switch moves at once. The controller's own report then confirms it, and a failure puts it back.
    if (mode !== 'refresh') camera.cameraEnabled = mode;
    paintCameraEnabled([camera]);
    try {
      const reply = mode === 'refresh' ? await moduleBridge.cameraRefresh(camera.device, camera.elementKey) : await moduleBridge.cameraEnabled(camera.device, camera.elementKey, mode);
      const copies = Number(reply?.copies) || 0, unread = (reply?.unread || []).map(id => device(id)?.name || id);
      const done = mode === 'refresh' ? where + ' refreshed' : where + ' switched ' + (mode ? 'on' : 'off');
      // The camera itself took it. A copy that was missed is the one thing that did not happen, and the card says
      // which, and what to do.
      if (unread.length) failureToast(where + (mode === 'refresh' ? ' was refreshed. ' : ' is switched ' + (mode ? 'on' : 'off') + '. ') + (unread.length === 1 ? 'Its copy on ' + unread[0] + ' was' : 'Its copies on ' + unread.join(', ') + ' were') + ' not reached; press Refresh camera when ' + (unread.length === 1 ? unread[0] + ' is' : 'they are') + ' back.');
      else toast(done + (copies ? ' with ' + copies + (copies === 1 ? ' copy' : ' copies') : ''));
    } catch (error) {
      if (mode !== 'refresh') camera.cameraEnabled = before;
      failureToast(error.message || 'Camera Enabled could not be changed');
    } finally {
      cameraEnabledSent.delete(camera.id);
      cameraRefreshing.delete(camera.id);
      paintCameraEnabled([camera]);
    }
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('button[data-action="camera-enabled"],button[data-action="refresh-camera"]');
    if (!button || button.disabled || button.getAttribute('aria-busy') === 'true') return;
    const camera = cameras.find(row => row.id === (button.dataset.enabledRow || button.dataset.refreshRow));
    if (!camera) return;
    if (button.dataset.action === 'refresh-camera') { void runCameraEnabled(camera, 'refresh'); return; }
    const on = button.dataset.cameraEnabled === 'on';
    if (camera.cameraEnabled !== on) void runCameraEnabled(camera, on);
  });
