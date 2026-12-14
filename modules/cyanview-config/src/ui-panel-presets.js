  // ── Panel settings presets (Dec 4, 2026) ───────────────────────────────────────────────────────────
  // An RCP's panel settings saved under a name, then applied to any RCPs. A preset keeps each setting by what it is,
  // so a button lands on the number each RCP's own firmware gives it, as Copy to other RCPs does. Presets are kept
  // with the workspace, so they go into its exports, and belong to every project, as Saved devices do. Applying one
  // stages its changes like any other edit: they wait under Not sent, or go at once in Auto send.
  /** The presets as this copy holds them, or null when the saved plan has none yet. */
  let panelPresets = null;
  const presetList = () => panelPresets ?? [];
  const presetKey = name => String(name ?? '').trim().toLocaleLowerCase();
  const presetId = () => 'preset-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const presetCount = preset => Object.keys(preset.values ?? {}).filter(id => PANEL_SETTING_BY_ID.has(id)).length;

  function restorePanelPresets(plan) {
    const saved = plan?.panelPresets;
    panelPresets = Array.isArray(saved) ? saved.filter(item => typeof item?.id === 'string' && typeof item.name === 'string' && item.values && typeof item.values === 'object').map(item => ({ ...item, values: { ...item.values } })) : null;
  }
  const savedPanelPresets = () => panelPresets ? panelPresets.map(item => ({ ...item, values: { ...item.values } })) : null;
  const restoreSavedListsBeforePresets = restoreSavedLists;
  restoreSavedLists = function(plan) { restoreSavedListsBeforePresets(plan); restorePanelPresets(plan); };
  const snapshotPlanBeforePresets = snapshotPlan;
  snapshotPlan = function(uiState) { const list = savedPanelPresets(); return { ...snapshotPlanBeforePresets(uiState), ...(list ? { panelPresets: list } : {}) }; };
  // Another copy's presets are drawn into this one unless this copy has changed its own since the plan it held.
  const adoptSavedPlanBeforePresets = adoptSavedPlan;
  adoptSavedPlan = function(from, to) {
    const of = plan => JSON.stringify(Array.isArray(plan?.panelPresets) ? plan.panelPresets : []);
    const held = savedPanelPresets(), changedHere = !!from && JSON.stringify(held ?? []) !== of(from);
    const result = adoptSavedPlanBeforePresets(from, to);
    // Drawing in the other saved lists reads the presets too, so this copy's own are put back when it changed them.
    if (changedHere) panelPresets = held;
    else if (of(from) !== of(to)) restorePanelPresets(to);
    paintPresetButton();
    return result;
  };

  function changePresets(next) {
    panelPresets = next;
    paintPresetButton();
    remember();
  }
  function paintPresetButton() {
    setAttr(panelSection?.querySelector('[data-action="panel-presets"]'), 'data-hubble-count', presetList().length || null);
  }

  /**
   * The Presets window: save an RCP's settings under a name, and apply, rename or delete a saved preset. `rcp` is the
   * RCP to save from and to apply to first, as when it is opened from an RCP's heading.
   */
  function openPanelPresets({ rcp = panelSelectionSource()?.id ?? panelCopySource?.id ?? null, only = false } = {}) {
    const reporting = () => panelRcps().filter(d => panelTopicsOf(d.id));
    const state = {
      view: 'list', preset: null,
      source: reporting().some(d => d.id === rcp) ? rcp : reporting()[0]?.id ?? null,
      name: '', sections: new Set(PANEL_SECTIONS), renaming: null, deleting: null, error: '',
      // Opened from one RCP's heading to apply a preset, it applies to that RCP; otherwise to every RCP that reports.
      targets: new Set(only && rcp && panelTopicsOf(rcp) ? [rcp] : reporting().map(d => d.id)),
    };
    // Hubble's dialog (mountDialog) draws the title, Close or Cancel and the commands, holds the keyboard inside and gives
    // focus back. The page fills its body. Going from the list to applying one preset and back is a new dialog, since a
    // dialog's title is fixed. Both are Hubble's wide dialog: the list's table of presets needs 430px or more (at 380px
    // its Delete ran past the dialog's edge), and applying one is the same review as Copy to other RCPs.
    const body = document.createElement('div');
    body.className = 'cv-copy-dialog cv-preset-dialog';
    let dialog = null, dialogView = null;
    const tick = (kind, value, on, label, small, disabled = false) => '<label class="cv-tick"><input type="checkbox" data-hubble-check data-hubble-key="preset-' + kind + ':' + esc(value) + '" data-preset-' + kind + '="' + esc(value) + '"' + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' + esc(label) + (small ? ' <small>' + esc(small) + '</small>' : '') + '</label>';
    const sourceIds = () => PANEL_SETTINGS.filter(def => state.sections.has(def.section)).map(def => def.id);
    const sourceValues = () => state.source ? panelPresetValues(panelTopicsOf(state.source), sourceIds()) : {};
    const existing = () => presetList().find(item => presetKey(item.name) === presetKey(state.name));
    const when = iso => { const date = iso ? new Date(iso) : null; return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };

    const listView = () => {
      const source = state.source ? panelDevice(state.source) : null, values = sourceValues(), count = Object.keys(values).length, replace = existing();
      const save = '<div class="cv-preset-save"><h3>Save an RCP’s settings</h3>' + (reporting().length ?
        '<div class="cv-copy-fields"><span>From</span><div class="cv-ticks"><select class="cv-preset-source" data-hubble-field data-hubble-key="preset-source" data-preset-source aria-label="RCP to save from">' + reporting().map(d => '<option value="' + esc(d.id) + '"' + (d.id === state.source ? ' selected' : '') + '>' + esc(d.name) + ' · ' + esc(panelLive[d.id]?.version ?? 'firmware not reported') + '</option>').join('') + '</select></div>' +
        '<span>Settings</span><div class="cv-ticks">' + PANEL_SECTIONS.map(section => { const ids = PANEL_SETTINGS.filter(def => def.section === section).map(def => def.id), known = Object.keys(source ? panelPresetValues(panelTopicsOf(source.id), ids) : {}).length; return tick('section', section, state.sections.has(section), section.split(' › ')[1], known + ' of ' + ids.length); }).join('') + '</div>' +
        '<span>Name</span><div class="cv-preset-name-row"><input type="text" class="cv-preset-name" data-hubble-field data-hubble-key="preset-name" data-preset-name maxlength="64" placeholder="Preset name" aria-label="Preset name" value="' + esc(state.name) + '">' +
        '<button type="button" class="cv-dialog-accept" data-hubble-button="main" data-hubble-key="preset-save" data-preset-save' + (state.name.trim() && count ? '' : ' disabled') + '>' + (replace ? 'Replace ' + esc(replace.name) : 'Save preset') + '</button></div></div>' +
        '<p class="cv-note">' + count + (count === 1 ? ' setting' : ' settings') + ' from ' + esc(source?.name ?? 'this RCP') + '. Encoders and buttons the RCP hasn’t reported aren’t saved.' + (replace ? ' This replaces the preset called ' + esc(replace.name) + '.' : '') + '</p>'
        : '<p class="cv-note">No RCP has reported its panel settings yet.</p>') + '</div>';
      const rows = presetList().map(preset => {
        const name = state.renaming === preset.id
          ? '<input type="text" class="cv-preset-name" data-hubble-field data-hubble-key="preset-rename:' + esc(preset.id) + '" data-preset-rename="' + esc(preset.id) + '" maxlength="64" value="' + esc(preset.name) + '" aria-label="New name for ' + esc(preset.name) + '">'
          : '<strong>' + esc(preset.name) + '</strong>';
        const from = [preset.from, preset.version, when(preset.savedAt)].filter(Boolean).join(' · ');
        const actions = state.deleting === preset.id
          ? '<span class="cv-preset-confirm">Delete ' + esc(preset.name) + '?</span><button type="button" class="cv-dialog-accept" data-hubble-button="danger" data-hubble-key="preset-delete-confirm:' + esc(preset.id) + '" data-preset-delete-confirm="' + esc(preset.id) + '">Delete</button><button type="button" class="cv-dialog-cancel" data-hubble-button="quiet" data-hubble-key="preset-delete-keep" data-preset-delete-keep>Keep</button>'
          : '<button type="button" class="cv-dialog-accept" data-hubble-button="main" data-hubble-key="preset-apply:' + esc(preset.id) + '" data-preset-apply="' + esc(preset.id) + '"' + (reporting().length ? '' : ' disabled') + '>Apply…</button><button type="button" class="cv-dialog-cancel" data-hubble-button="quiet" data-hubble-key="preset-rename-start:' + esc(preset.id) + '" data-preset-rename-start="' + esc(preset.id) + '">Rename</button><button type="button" class="cv-dialog-cancel" data-hubble-button="quiet" data-hubble-key="preset-delete:' + esc(preset.id) + '" data-preset-delete="' + esc(preset.id) + '">Delete</button>';
        return '<tr data-preset-row="' + esc(preset.id) + '"><td>' + name + '</td><td>' + presetCount(preset) + '</td><td>' + esc(from) + '</td><td class="cv-preset-actions">' + actions + '</td></tr>';
      }).join('');
      return save +
        '<div class="cv-preset-saved"><h3>Saved presets</h3>' + (rows ? '<table data-hubble-table class="hc-list-table cv-preset-table" aria-label="Saved presets"><thead><tr><th>Name</th><th>Settings</th><th>Saved from</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' : '<div class="hc-list-empty">No presets yet. Save an RCP’s settings above to make one.</div>') + '</div>' +
        (state.error ? '<div class="cv-preset-error" data-hubble-notice data-tone="failure" role="status"><p data-hubble-notice-body>' + esc(state.error) + '</p></div>' : '') +
        '<p class="cv-note">Presets are kept with the workspace and every project.</p>';
    };
    const line = (change, refused) => {
      const def = PANEL_SETTING_BY_ID.get(change.id);
      return '<div class="cv-copy-line' + (refused ? ' cv-copy-refused' : '') + '"><span class="cv-copy-name">' + esc(def.label) + '</span><span class="cv-copy-diff"><span class="cv-copy-before">' + esc(change.to.label || (change.to.reported ? '—' : 'Not reported')) + '</span> → <span class="cv-copy-after">' + esc(change.from.label) + '</span>' + (refused ? ' <span class="cv-copy-why">' + esc(change.error) + '</span>' : '') + '</span></div>';
    };
    const presetSections = preset => PANEL_SECTIONS.filter(section => PANEL_SETTINGS.some(def => def.section === section && def.id in preset.values));
    const applyIds = preset => PANEL_SETTINGS.filter(def => state.sections.has(def.section) && def.id in preset.values).map(def => def.id);
    const applyPlans = preset => [...state.targets].filter(id => panelTopicsOf(id)).map(id => ({ d: panelDevice(id), plan: panelPresetPlan(preset.values, panelTopicsOf(id), applyIds(preset)) })).filter(item => item.d);
    const applyView = () => {
      const preset = presetList().find(item => item.id === state.preset);
      if (!preset) { state.view = 'list'; return listView(); }
      const plans = applyPlans(preset);
      const changes = plans.reduce((sum, item) => sum + item.plan.changes.length, 0), refused = plans.reduce((sum, item) => sum + item.plan.refused.length, 0);
      state.applyChanges = changes;
      return '<p data-hubble-dialog-text>' + presetCount(preset) + ' settings' + (preset.from ? ', saved from ' + esc(preset.from) + (preset.version ? ' on ' + esc(preset.version) : '') : '') + '. Buttons are matched by what they do on each RCP’s firmware. ' + (ui.sendMode === 'Auto send' ? 'Auto send is on, so they go to the panels at once.' : 'The changes wait under Not sent until you press Send.') + '</p>' +
        '<div class="cv-copy-fields"><span>Apply</span><div class="cv-ticks">' + presetSections(preset).map(section => tick('section', section, state.sections.has(section), section.split(' › ')[1], String(PANEL_SETTINGS.filter(def => def.section === section && def.id in preset.values).length))).join('') + '</div>' +
        '<span>To</span><div class="cv-ticks">' + panelRcps().map(d => tick('target', d.id, state.targets.has(d.id) && !!panelTopicsOf(d.id), d.name, (panelLive[d.id]?.version ?? 'not reported') + (d.online === false ? ' · Offline' : ''), !panelTopicsOf(d.id))).join('') + '</div></div>' +
        '<div class="cv-copy-list">' + plans.map(({ d, plan }) => '<div class="cv-copy-target" data-preset-review="' + esc(d.id) + '"><div class="cv-copy-head"><strong>' + esc(d.name) + '</strong> <span>' + esc(panelLive[d.id]?.version ?? '') + '</span><span class="cv-copy-sum"><b>' + plan.changes.length + (plan.changes.length === 1 ? ' change' : ' changes') + '</b> · ' + plan.refused.length + ' can’t be applied · ' + plan.same + ' already match</span></div>' +
          (d.online === false ? '<div class="cv-copy-note">Offline: its changes wait under Not sent until it is back</div>' : '') +
          plan.changes.map(change => line(change, false)).join('') + plan.refused.map(change => line(change, true)).join('') + '</div>').join('') + '</div>' +
        '<p class="cv-note">' + changes + (changes === 1 ? ' change' : ' changes') + ' to ' + plans.length + (plans.length === 1 ? ' RCP' : ' RCPs') + (refused ? ' · ' + refused + ' can’t be applied' : '') + '</p>';
    };
    const showList = () => { state.view = 'list'; state.sections = new Set(PANEL_SECTIONS); };
    const mount = () => {
      dialog?.dispose();
      dialogView = state.view;
      const preset = presetList().find(item => item.id === state.preset);
      dialog = mountDialog({
        title: state.view === 'apply' && preset ? 'Apply ' + preset.name + ' to RCPs' : 'Panel presets', body, size: 'wide',
        cancelLabel: state.view === 'apply' ? 'Cancel' : 'Close',
        actions: () => state.view !== 'apply' ? [] : [
          { id: 'back', label: 'Back', kind: 'quiet', onPress: () => { queueMicrotask(() => { showList(); draw(); }); return false; } },
          { id: 'apply', label: 'Apply preset', kind: 'main', disabledReason: state.applyChanges ? undefined : 'Nothing to apply: tick a section and an RCP that differs', onPress: applyPreset },
        ],
        onError: error => console.error(error),
      });
    };
    const draw = (focus) => {
      body.innerHTML = state.view === 'apply' ? applyView() : listView();
      if (dialogView !== state.view) mount(); else dialog.update();
      const target = focus && body.querySelector(focus);
      if (target) { target.focus(); if (target.select && focus.includes('rename')) target.select(); else if (target.setSelectionRange) target.setSelectionRange(target.value.length, target.value.length); }
    };
    const close = () => dialog?.close();
    const savePreset = () => {
      const name = state.name.trim(), values = sourceValues(), source = panelDevice(state.source);
      if (!name || !Object.keys(values).length || !source) return;
      const replace = existing(), entry = { id: replace?.id ?? presetId(), name, values, from: source.name, ...(panelLive[source.id]?.version ? { version: panelLive[source.id].version } : {}), savedAt: new Date().toISOString() };
      if (!replace && presetList().length >= 64) { state.error = 'There are 64 presets already. Delete one to save another.'; draw(); return; }
      changePresets(replace ? presetList().map(item => item.id === replace.id ? entry : item) : [...presetList(), entry]);
      toast((replace ? 'Replaced ' : 'Saved ') + name + ' · ' + Object.keys(values).length + ' settings');
      state.name = ''; state.error = '';
      draw('[data-preset-name]');
    };
    const finishRename = (id, value, keep = true) => {
      const preset = presetList().find(item => item.id === id), name = String(value ?? '').trim();
      state.renaming = null;
      if (keep && preset && name && name !== preset.name) {
        if (presetList().some(item => item.id !== id && presetKey(item.name) === presetKey(name))) { state.error = 'There is already a preset called ' + name; draw(); return; }
        changePresets(presetList().map(item => item.id === id ? { ...item, name } : item));
      }
      state.error = '';
      draw();
    };
    const applyPreset = () => {
      const preset = presetList().find(item => item.id === state.preset);
      if (!preset) return;
      const touched = [];
      for (const { d, plan } of applyPlans(preset)) {
        for (const change of plan.changes) stagePanelEdit(d.id, PANEL_SETTING_BY_ID.get(change.id), change.from.value);
        if (plan.changes.length) touched.push(d.id);
      }
      redrawPanelSettings();
      schedulePendingSends();
      toast('Applied ' + preset.name + ' to ' + touched.length + (touched.length === 1 ? ' RCP' : ' RCPs'));
      if (ui.sendMode === 'Auto send') for (const id of touched) void sendPanelDrafts(id);
    };
    body.addEventListener('input', event => {
      if (event.target.matches('[data-preset-name]')) {
        state.name = event.target.value;
        const button = body.querySelector('[data-preset-save]'), replace = existing(), count = Object.keys(sourceValues()).length;
        if (button) { button.disabled = !state.name.trim() || !count; button.textContent = replace ? 'Replace ' + replace.name : 'Save preset'; }
        const note = body.querySelector('.cv-preset-save .cv-note');
        if (note) note.textContent = count + (count === 1 ? ' setting' : ' settings') + ' from ' + (panelDevice(state.source)?.name ?? 'this RCP') + '. Encoders and buttons the RCP hasn’t reported aren’t saved.' + (replace ? ' This replaces the preset called ' + replace.name + '.' : '');
      }
    });
    body.addEventListener('change', event => {
      const box = event.target;
      if (box.matches('[data-preset-source]')) { state.source = box.value; draw(); return; }
      const set = box.dataset.presetSection ? state.sections : box.dataset.presetTarget ? state.targets : null, value = box.dataset.presetSection ?? box.dataset.presetTarget;
      if (!set) return;
      if (box.checked) set.add(value); else set.delete(value);
      draw();
    });
    body.addEventListener('click', event => {
      const target = event.target;
      if (target.closest('[data-preset-save]')) { savePreset(); return; }
      const applyButton = target.closest('[data-preset-apply]');
      if (applyButton) { state.view = 'apply'; state.preset = applyButton.dataset.presetApply; state.sections = new Set(PANEL_SECTIONS); draw(); return; }
      const renameButton = target.closest('[data-preset-rename-start]');
      if (renameButton) { state.renaming = renameButton.dataset.presetRenameStart; state.deleting = null; draw('[data-preset-rename]'); return; }
      const deleteButton = target.closest('[data-preset-delete]');
      if (deleteButton) { state.deleting = deleteButton.dataset.presetDelete; state.renaming = null; draw('[data-preset-delete-keep]'); return; }
      if (target.closest('[data-preset-delete-keep]')) { state.deleting = null; draw(); return; }
      const confirm = target.closest('[data-preset-delete-confirm]');
      if (confirm) {
        const gone = presetList().find(item => item.id === confirm.dataset.presetDeleteConfirm);
        state.deleting = null;
        changePresets(presetList().filter(item => item.id !== confirm.dataset.presetDeleteConfirm));
        if (gone) toast('Deleted ' + gone.name);
        draw();
      }
    });
    body.addEventListener('keydown', event => {
      const rename = event.target.closest?.('[data-preset-rename]');
      if (rename && (event.key === 'Enter' || event.key === 'Escape')) { event.preventDefault(); event.stopPropagation(); finishRename(rename.dataset.presetRename, rename.value, event.key === 'Enter'); return; }
      if (event.target.matches?.('[data-preset-name]') && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); savePreset(); }
    });
    body.addEventListener('focusout', event => {
      const rename = event.target.closest?.('[data-preset-rename]');
      if (rename && state.renaming === rename.dataset.presetRename && !body.contains(event.relatedTarget)) finishRename(rename.dataset.presetRename, rename.value);
    });
    draw('[data-preset-name]');
  }
