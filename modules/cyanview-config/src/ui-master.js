  // The project's Master RCP: the one RCP or Gateway that keys set to Master RCP go to. It is picked here, in the
  // header of every tab, and saved with the plan. Nothing picks it for you. A master that has left the Devices list
  // reads Not set, and is the master again if the device comes back. Declared with var because the Devices sheet,
  // set up before this, asks which row is the master each time it draws.
  var masterRcp = { id: '', autoAdd: false };
  // Whether the saved plan holds a master setting at all. Until it does, or one is picked here, this copy writes none:
  // a copy that never touched the master must not put Not set over the one another window just picked.
  let masterKnown = false;
  const masterCandidates = () => devices.filter(d => ['RCP', 'Gateway'].includes(kindOf(d)));
  function masterController() { return masterRcp ? masterCandidates().find(d => d.id === masterRcp.id) ?? null : null; }
  function isMasterController(id) { return !!id && masterController()?.id === id; }
  function savedMaster() { return masterKnown ? { id: masterRcp.id, autoAdd: masterRcp.autoAdd } : undefined; }
  const masterControl = document.createElement('div');
  masterControl.className = 'hc-send-control hc-master-control';
  masterControl.innerHTML = '<span class="hc-muted">Master RCP</span><select data-role="master-rcp" aria-label="Master RCP"></select>';
  root.querySelector('.hc-module-title').after(masterControl);
  const masterSelect = masterControl.querySelector('select');
  let masterOptions = '';
  function paintMaster() {
    const kinds = [['RCP', 'RCPs'], ['Gateway', 'Gateways']], candidates = masterCandidates();
    const markup = '<option value="">Not set</option>' + kinds.map(([kind, label]) => {
      const list = candidates.filter(d => kindOf(d) === kind);
      return list.length ? '<optgroup label="' + label + '">' + list.map(d => '<option value="' + esc(d.id) + '">' + esc(d.name || d.serial) + '</option>').join('') + '</optgroup>' : '';
    }).join('');
    if (markup !== masterOptions) { masterSelect.innerHTML = markup; masterOptions = markup; }
    const value = masterController()?.id ?? '';
    if (masterSelect.value !== value) masterSelect.value = value;
    paintDropdown(masterSelect);
  }
  masterSelect.addEventListener('change', () => {
    if (masterSelect.value === (masterController()?.id ?? '')) return;
    masterRcp = { ...masterRcp, id: masterSelect.value };
    masterKnown = true;
    // The Devices sheet marks the master's row, so it is drawn again with the choice.
    renderLans();
    remember();
  });
  // The list follows the Devices list: a renamed, added or removed controller shows at once.
  const renderLansBeforeMaster = renderLans;
  renderLans = function() { renderLansBeforeMaster(); paintMaster(); };
  const restoreSavedListsBeforeMaster = restoreSavedLists;
  function restoreMaster(plan) {
    const saved = plan?.master;
    masterKnown = !!saved && typeof saved === 'object';
    masterRcp = { id: typeof saved?.id === 'string' ? saved.id : '', autoAdd: saved?.autoAdd === true };
    paintMaster();
  }
  restoreSavedLists = function(plan) { restoreSavedListsBeforeMaster(plan); restoreMaster(plan); };
  // Another copy's saved master is drawn into this one unless this copy has changed its own since the plan it held.
  function adoptSavedMaster(from, to) {
    const of = plan => JSON.stringify({ id: typeof plan?.master?.id === 'string' ? plan.master.id : '', autoAdd: plan?.master?.autoAdd === true });
    if (of(from) === of(to) || from && JSON.stringify({ id: masterRcp.id, autoAdd: masterRcp.autoAdd }) !== of(from)) return;
    restoreMaster(to);
  }
  const snapshotPlanBeforeMaster = snapshotPlan;
  snapshotPlan = function(uiState) { const master = savedMaster(); return { ...snapshotPlanBeforeMaster(uiState), ...(master ? { master } : {}) }; };
  paintMaster();
