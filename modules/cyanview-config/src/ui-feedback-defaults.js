  // ── Feedback defaults ──────────────────────────────────────────────────────
  // A Feedback section at the end of Defaults (asked for Nov 29, 2026): named looks for Cyanview keys,
  // as many per action as the operator likes. Hubble keeps them with the workspace, because keys use
  // them from the Button Matrix as =Studio and follow them, so this page reads and changes them through
  // Hubble (module-feedback-defaults-v1) rather than saving them in the plan. The page requires
  // that feature. A default's looks are changed in Hubble's own feedback editor.
  let feedbackDefaults = null, feedbackAdding = null;
  const feedbackOwn = moduleLabel => esc(moduleLabel) + '’s own';
  const feedbackInk = hex => {
    const [r, g, b] = [1, 3, 5].map(index => parseInt(String(hex).slice(index, index + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? '#111' : '#fff';
  };
  // One block per trigger, in the module's order, as the Button Matrix's Feedback Color cell shows them.
  function feedbackSegments(action, looks) {
    return '<span class="hc-feedback-segments">' + action.triggers.map(trigger => {
      const change = looks?.[trigger.id] ?? {};
      if (change.off) return '<span class="hc-feedback-segment hc-feedback-off">' + esc(trigger.label) + ' · off</span>';
      const color = String(change.color ?? trigger.color).toUpperCase();
      return '<span class="hc-feedback-segment" style="background:' + color + ';color:' + feedbackInk(color) + '">' + esc(trigger.label) + '</span>';
    }).join('') + '</span>';
  }
  function feedbackDefaultsMarkup() {
    const value = feedbackDefaults;
    if (!value) return '';
    const shown = value.actions.filter(action => action.defaults.length > 0);
    const rows = shown.flatMap(action => {
      const anyNew = action.defaults.some(entry => entry.newKeys);
      const radio = (id, on, label) => '<input data-hubble-radio type="radio" class="hc-feedback-new" name="feedback-new:' + esc(action.actionType) + '" data-feedback-new="' + esc(action.actionType) + '" value="' + esc(id) + '"' + (on ? ' checked' : '') + ' aria-label="New ' + esc(action.label) + ' keys get ' + esc(label) + '">';
      const span = action.defaults.length + 1;
      return [
        '<tr data-feedback-action="' + esc(action.actionType) + '"><th scope="row" rowspan="' + span + '" class="hc-feedback-action">' + esc(action.label) + '</th>' +
          '<td><span class="hc-feedback-name">' + esc(value.moduleLabel) + '<small>' + feedbackOwn(value.moduleLabel) + '</small></span></td>' +
          '<td class="hc-feedback-face"><img alt="" src="' + esc(action.moduleFace) + '"></td>' +
          '<td>' + feedbackSegments(action, {}) + '</td>' +
          '<td class="hc-feedback-count" data-hubble-table-cell="number">' + action.moduleKeys + '</td>' +
          '<td class="hc-feedback-radio">' + radio('module', !anyNew, value.moduleLabel) + '</td><td></td></tr>',
        ...action.defaults.map(entry =>
          '<tr data-feedback-default="' + esc(entry.id) + '">' +
            '<td><input data-hubble-field data-hubble-key="feedback-name:' + esc(entry.id) + '" data-feedback-name="' + esc(entry.id) + '" value="' + esc(entry.name) + '" aria-label="Name of the ' + esc(action.label) + ' default ' + esc(entry.name) + '" maxlength="40" spellcheck="false" autocomplete="off"></td>' +
            '<td class="hc-feedback-face"><img alt="" src="' + esc(entry.face) + '"></td>' +
            '<td><button type="button" class="hc-feedback-looks" data-hubble-button="quiet" data-hubble-own="The looks of a default: the colours of its key are the button" data-action="edit-feedback-default" data-id="' + esc(entry.id) + '" aria-label="Change the looks of ' + esc(entry.name) + '" data-hubble-tip="Change these looks in Hubble’s feedback editor">' + feedbackSegments(action, entry.looks) + '</button></td>' +
            '<td class="hc-feedback-count" data-hubble-table-cell="number">' + entry.keys + '</td>' +
            '<td class="hc-feedback-radio">' + radio(entry.id, entry.newKeys, entry.name) + '</td>' +
            '<td class="hc-defaults-remove"><button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="remove-feedback-default:' + esc(entry.id) + '" type="button" class="hc-row-remove-button" data-action="remove-feedback-default" data-id="' + esc(entry.id) + '" aria-label="Remove ' + esc(entry.name) + '" data-hubble-tip="Remove this default. Keys that use it keep its looks as their own.">' + icon('x') + '</button></td></tr>'),
      ];
    }).join('');
    const choices = value.actions.map(action => '<option value="' + esc(action.actionType) + '"' + (feedbackAdding?.actionType === action.actionType ? ' selected' : '') + '>' + esc(action.label) + '</option>').join('');
    const adding = feedbackAdding
      ? '<div class="hc-feedback-add" data-hubble-strip="actions" data-role="feedback-add"><div data-hubble-group><select data-hubble-field data-hubble-key="feedback-add:action" data-feedback-add="action" aria-label="Action for the new default">' + choices + '</select>' +
        '<input data-hubble-field data-hubble-key="feedback-add:name" data-feedback-add="name" value="' + esc(feedbackAdding.name) + '" placeholder="Name, such as Studio" aria-label="Name of the new default" maxlength="40" spellcheck="false" autocomplete="off">' +
        '<button data-hubble-button="quiet" data-hubble-key="confirm-feedback-default" type="button" data-action="confirm-feedback-default">Add</button><button data-hubble-button="quiet" data-hubble-key="cancel-feedback-default" type="button" data-action="cancel-feedback-default">Cancel</button>' +
        '</div><span data-hubble-strip-text>Letters, digits and _, starting with a letter. Keys use it as =Name.</span></div>'
      : '';
    // A part of the tab as Devices and Cameras are (defaultsPartHead, ui-defaults.js): its line with Add a default, then
    // the list, which scrolls in its own box.
    return '<section class="cv-defaults-part" data-defaults-part="feedback" data-role="feedback-defaults" aria-labelledby="hc-defaults-feedback">' +
      defaultsPartHead('feedback', 'Feedback', '<div data-hubble-group data-strip="start">' + (feedbackAdding ? '' : '<button data-hubble-button="quiet" data-hubble-key="add-feedback-default" type="button" data-action="add-feedback-default" data-hubble-tip="Click a Looks cell to change it in the feedback editor. Actions with no row here use ' + feedbackOwn(value.moduleLabel) + ' looks.">' + icon('plus') + 'Add a default</button>') + '</div>' +
        '<span data-hubble-strip-text>How ' + esc(value.moduleLabel) + ' keys light, by action. A key that uses a default follows it, so changing a look here changes every key that uses it.</span><span data-hubble-spacer></span>') +
      adding +
      (rows
        ? '<div class="hc-feedback-scroll"><table class="hc-feedback-table" data-hubble-table data-defaults-table="feedback" aria-label="Feedback defaults"><colgroup><col style="width:200px"><col style="width:190px"><col style="width:62px"><col><col style="width:70px"><col style="width:92px"><col style="width:44px"></colgroup>' +
          '<thead><tr><th scope="col">Action</th><th scope="col">Default</th><th scope="col">Key</th><th scope="col">Looks</th><th scope="col" data-hubble-table-cell="number">Keys</th><th scope="col">New keys</th><th scope="col"><span class="hc-visually-hidden">Remove</span></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="hc-muted hc-feedback-empty">No feedback defaults yet. Add one, or save a key’s look as a default from its Feedback Color cell in the Button Matrix.</p>') +
      '</section>';
  }
  // Redraws the section alone. A box being typed in keeps its text, caret and focus, so a change
  // arriving from another window never takes the cell in use.
  function renderFeedbackDefaults() {
    const section = defaultsPanel?.querySelector('[data-role="feedback-defaults"]');
    const markup = feedbackDefaultsMarkup();
    if (!defaultsPanel) return;
    const focused = section?.contains(document.activeElement) ? document.activeElement : null;
    const key = focused?.dataset?.feedbackName ? '[data-feedback-name="' + CSS.escape(focused.dataset.feedbackName) + '"]' : focused?.dataset?.feedbackAdd ? '[data-feedback-add="' + focused.dataset.feedbackAdd + '"]' : focused?.dataset?.action ? '[data-action="' + focused.dataset.action + '"]' + (focused.dataset.id ? '[data-id="' + CSS.escape(focused.dataset.id) + '"]' : '') : '';
    const typed = focused?.tagName === 'INPUT' ? { value: focused.value, start: focused.selectionStart, end: focused.selectionEnd } : null;
    if (section) section.outerHTML = markup;
    else if (markup) defaultsPanel.querySelector('.hc-defaults')?.insertAdjacentHTML('beforeend', markup);
    const next = defaultsPanel.querySelector('[data-role="feedback-defaults"]');
    if (next) {
      icons();
    }
    if (!key || !next) return;
    const element = next.querySelector(key);
    if (!element) return;
    if (typed) { element.value = typed.value; try { element.setSelectionRange(typed.start, typed.end); } catch { /* Not a text box. */ } }
    (element.tagName === 'SELECT' ? defaultsDropdown(element) : element)?.focus?.({ preventScroll: true });
  }
  const feedbackDefaultsAvailable = () => !!moduleBridge && !moduleBridge.preview;
  async function initializeFeedbackDefaults() {
    if (!feedbackDefaultsAvailable()) return;
    moduleBridge.onFeedbackDefaults(value => { feedbackDefaults = value; renderFeedbackDefaults(); });
    try { feedbackDefaults = await moduleBridge.feedbackDefaults(); renderFeedbackDefaults(); }
    catch (error) { failureToast(error.message || 'Feedback defaults could not be read'); }
  }
  // A change shows at once; Hubble's answer, here or from another window, then replaces it.
  function changeFeedbackDefaults(changes, local) {
    const before = feedbackDefaults;
    if (local) { feedbackDefaults = local(JSON.parse(JSON.stringify(feedbackDefaults))); renderFeedbackDefaults(); }
    return moduleBridge.changeFeedbackDefaults(changes).catch(error => {
      if (feedbackDefaults !== before && local) { feedbackDefaults = before; renderFeedbackDefaults(); }
      // A name Hubble refuses is said on its box by the caller (refuseField), not in a toast: a refused typed value.
      if (!feedbackNameRefused(error)) failureToast(error.message || 'The feedback defaults were not changed');
      throw error;
    });
  }
  const feedbackNameRefused = error => /is already called/.test(String(error?.message ?? ''));
  const findFeedbackDefault = id => {
    for (const action of feedbackDefaults?.actions ?? []) { const entry = action.defaults.find(item => item.id === id); if (entry) return { action, entry }; }
    return null;
  };
  function commitFeedbackName(input) {
    const found = findFeedbackDefault(input.dataset.feedbackName), name = input.value.trim();
    if (!found || name === found.entry.name) return;
    // An emptied name goes back to the one it had: no toast.
    if (!name) { input.value = found.entry.name; return; }
    void changeFeedbackDefaults([{ kind: 'rename', id: found.entry.id, name }], value => {
      for (const action of value.actions) for (const entry of action.defaults) if (entry.id === found.entry.id) entry.name = name;
      return value;
    }).catch(error => {
      // The box was drawn again meanwhile. A name Hubble refused stays as typed, red, with why; after any other failure
      // the old name goes back.
      const box = defaultsPanel?.querySelector('[data-feedback-name="' + CSS.escape(found.entry.id) + '"]');
      if (!box) return;
      if (feedbackNameRefused(error)) { box.value = name; refuseField(box, error.message); }
      else box.value = found.entry.name;
    });
  }
  function confirmFeedbackAdd() {
    const box = defaultsPanel.querySelector('[data-feedback-add="name"]'), select = defaultsPanel.querySelector('[data-feedback-add="action"]');
    const name = box?.value.trim() ?? '', actionType = select?.value ?? feedbackAdding?.actionType ?? '';
    if (!name) { refuseField(box, 'Give the default a name, such as Studio'); box?.focus(); return; }
    feedbackAdding = null;
    renderFeedbackDefaults();
    void changeFeedbackDefaults([{ kind: 'add', actionType, name }]).catch(error => { feedbackAdding = { actionType, name }; renderFeedbackDefaults(); if (feedbackNameRefused(error)) refuseField(defaultsPanel.querySelector('[data-feedback-add="name"]'), error.message); });
  }
  function bindFeedbackDefaults(panel) {
    panel.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (!button || button.disabled || !panel.querySelector('[data-role="feedback-defaults"]')?.contains(button)) return;
      const action = button.dataset.action;
      if (action === 'add-feedback-default') {
        feedbackAdding = { actionType: feedbackDefaults?.actions[0]?.actionType ?? '', name: '' };
        renderFeedbackDefaults();
        panel.querySelector('[data-feedback-add="name"]')?.focus();
      } else if (action === 'cancel-feedback-default') { feedbackAdding = null; renderFeedbackDefaults(); }
      else if (action === 'confirm-feedback-default') confirmFeedbackAdd();
      else if (action === 'remove-feedback-default') {
        const id = button.dataset.id;
        void changeFeedbackDefaults([{ kind: 'remove', id }], value => {
          for (const entry of value.actions) entry.defaults = entry.defaults.filter(item => item.id !== id);
          return value;
        }).catch(() => undefined);
      } else if (action === 'edit-feedback-default') {
        const box = button.getBoundingClientRect();
        void moduleBridge.editFeedbackDefault(button.dataset.id, { left: box.left, top: box.top, width: box.width, height: box.height }).catch(error => failureToast(error.message || 'The feedback editor could not open'));
      }
    });
    panel.addEventListener('change', event => {
      const target = event.target;
      if (target.dataset?.feedbackName) commitFeedbackName(target);
      else if (target.dataset?.feedbackNew) {
        const actionType = target.dataset.feedbackNew, id = target.value === 'module' ? null : target.value;
        void changeFeedbackDefaults([{ kind: 'new-keys', actionType, id }], value => {
          for (const entry of value.actions) if (entry.actionType === actionType) for (const item of entry.defaults) item.newKeys = item.id === id;
          return value;
        }).catch(() => undefined);
      } else if (target.dataset?.feedbackAdd === 'action' && feedbackAdding) feedbackAdding.actionType = target.value;
    });
    panel.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      const target = event.target;
      if (target.dataset?.feedbackName) {
        event.preventDefault();
        if (event.key === 'Escape') target.value = findFeedbackDefault(target.dataset.feedbackName)?.entry.name ?? target.value;
        else commitFeedbackName(target);
      } else if (target.dataset?.feedbackAdd === 'name') {
        event.preventDefault();
        if (event.key === 'Escape') { feedbackAdding = null; renderFeedbackDefaults(); } else confirmFeedbackAdd();
      }
    });
    panel.addEventListener('input', event => { if (event.target.dataset?.feedbackAdd === 'name' && feedbackAdding) feedbackAdding.name = event.target.value; });
  }
  // The section is drawn after the rest of Defaults, each time Defaults is drawn.
  const renderDefaultsBeforeFeedback = renderDefaults;
  renderDefaults = function() { renderDefaultsBeforeFeedback(); renderFeedbackDefaults(); };
  const initializeDefaultsTabBeforeFeedback = initializeDefaultsTab;
  initializeDefaultsTab = function() {
    const first = !defaultsPanel;
    initializeDefaultsTabBeforeFeedback();
    if (first && defaultsPanel) { bindFeedbackDefaults(defaultsPanel); void initializeFeedbackDefaults(); }
  };
