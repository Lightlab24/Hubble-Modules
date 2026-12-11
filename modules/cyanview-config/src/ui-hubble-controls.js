  // ── Hubble's own controls ────────────────────────────────────────────────────────────────────────
  // The page draws its switches, segmented choices, steppers, meters, sliders, toasts and "Are you
  // sure?" questions with Hubble's shared controls (module-controls-v1, module-sliders-v1), as the
  // module page guide asks. A Hubble that doesn't serve them gets the page's own stand-ins, so nothing
  // goes missing on an older one.
  /** Writes text only where it differs, so a state message leaves what hasn't changed alone. */
  function setText(element, text) { if (element && element.textContent !== String(text)) element.textContent = text; }
  /**
   * A button that is working says what it is doing and keeps its look: `verb` ("Refreshing…") takes its label's place
   * and aria-busy turns its icon (workbook-controls.css), and '' puts the label back. It isn't greyed out, since
   * nothing is wrong with it; presses on it are ignored until it is done.
   */
  function setButtonBusy(button, verb) {
    if (!button) return;
    const busy = button.getAttribute('aria-busy') === 'true', label = [...button.childNodes].reverse().find(node => node.nodeType === 3 && node.data.trim());
    if (verb && !busy) {
      reserveBusyWidth(button, verb);
      button.setAttribute('aria-busy', 'true');
      if (label) { button.dataset.idleLabel = label.data; label.data = verb; }
    } else if (!verb && busy) {
      button.removeAttribute('aria-busy');
      if (label && button.dataset.idleLabel !== undefined) label.data = button.dataset.idleLabel;
      delete button.dataset.idleLabel;
    }
  }
  /** Gives a button the width of the wider of its label and its busy word, so the strip doesn't move when one takes the other's place. */
  function reserveBusyWidth(button, verb) {
    const label = button && [...button.childNodes].reverse().find(node => node.nodeType === 3 && node.data.trim());
    if (!label || button.dataset.busyWidth === verb || button.getAttribute('aria-busy') === 'true' || !button.offsetWidth) return;
    const words = label.data;
    button.style.minWidth = '';
    const idle = button.getBoundingClientRect().width;
    label.data = verb;
    const working = button.getBoundingClientRect().width;
    label.data = words;
    // Only where the busy word is the wider one. A button that is already wide enough keeps its own width, to the pixel.
    if (working > idle + 0.01) button.style.minWidth = Math.ceil(working) + 'px';
    else if (!button.getAttribute('style')) button.removeAttribute('style');
    button.dataset.busyWidth = verb;
  }
  root.addEventListener('click', event => { if (event.target.closest?.('button[aria-busy="true"]')) { event.preventDefault(); event.stopImmediatePropagation(); } }, true);
  /** A control that is off says why in its title, for as long as it is off. `reason()` gives the words, or '' for none. */
  function explainDisabled(control, reason) {
    if (!control) return;
    const paint = () => {
      const text = control.disabled ? reason() : '';
      if (text) { if (control.title !== text) { control.title = text; control.dataset.offReason = 'true'; } }
      else if (control.dataset.offReason) { control.removeAttribute('title'); delete control.dataset.offReason; }
    };
    new MutationObserver(paint).observe(control, { attributes: true, attributeFilter: ['disabled'] });
    paint();
    return paint;
  }
  const hubbleFeatures = new Set(moduleBridge?.hostFeatures ?? []);
  // Every list is a plain select, which opens Hubble's list (theme-v1.css), as the guide asks. The page's own
  // pop-up list stands down before any select is drawn; a select keeps the name its pop-up button had.
  upgradeSelect = function(select) {
    if (select.multiple || select.getAttribute('aria-label')) return;
    const name = select.closest('label')?.querySelector('span')?.textContent?.trim();
    if (name) select.setAttribute('aria-label', name);
  };
  const hubbleControlsAvailable = () => hubbleFeatures.has('module-controls-v1');
  const hubbleInline = () => hubbleFeatures.has('module-controls-inline-v1');
  /** Mounts one of Hubble's controls into `root`, or returns null when this Hubble has none. */
  async function mountHubbleControl(kind, options) {
    const mount = { switch: hubbleSwitch, segmented: hubbleSegmented, stepper: hubbleStepper, meter: hubbleMeter, slider: hubbleSlider }[kind];
    if (!mount || (kind === 'slider' ? !hubbleFeatures.has('module-sliders-v1') : !hubbleControlsAvailable())) return null;
    const layout = options.layout === 'inline' && !hubbleInline() ? undefined : options.layout === 'cell' && kind !== 'slider' ? (hubbleInline() ? 'inline' : undefined) : options.layout;
    try { return await mount({ ...options, ...(layout ? { layout } : { layout: undefined }) }); }
    catch { return null; }
  }
  /**
   * A choice of two or three, as Hubble's segmented control, or the page's own buttons where this Hubble
   * has none. `state()` gives `{ value, options, disabled }`; `onChange(value)` is called once per pick.
   */
  async function segmentedControl(root, label, state, onChange, layout = 'inline') {
    if (!root) return null;
    const mounted = await mountHubbleControl('segmented', { root, label, layout, getState: state, onValueChange: onChange });
    if (mounted) return mounted;
    const draw = () => {
      const { value, options, disabled } = state();
      root.innerHTML = '<span class="cv-count-label">' + esc(label) + '</span> <span class="hc-segment" role="group" aria-label="' + esc(label) + '">' +
        options.map(option => '<button type="button" data-segment-value="' + esc(option.value) + '" aria-pressed="' + String(option.value === value) + '"' + (disabled ? ' disabled' : '') + '>' + esc(option.label) + '</button>').join('') + '</span>';
    };
    root.addEventListener('click', event => { const button = event.target.closest('[data-segment-value]'); if (button && !button.disabled) { onChange(button.dataset.segmentValue); draw(); } });
    draw();
    return { refresh: draw, dispose() { root.replaceChildren(); } };
  }
  /** An On/Off switch, as Hubble's, or a tick where this Hubble has none. */
  async function switchControl(root, label, state, onChange) {
    if (!root) return null;
    const mounted = await mountHubbleControl('switch', { root, label, layout: 'inline', getState: state, onCheckedChange: onChange });
    if (mounted) return mounted;
    const draw = () => { const { checked, disabled } = state(); root.innerHTML = '<label class="cv-tick"><input type="checkbox" class="cv-check" aria-label="' + esc(label) + '"' + (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' + esc(label) + '</label>'; };
    root.addEventListener('change', event => { if (event.target.matches('input')) onChange(event.target.checked); });
    draw();
    return { refresh: draw, dispose() { root.replaceChildren(); } };
  }
  /** Asks before something that can't simply be undone. Hubble's question where it has one, the page's dialog card otherwise. */
  async function askFirst({ title, message = '', confirmLabel = 'Continue', cancelLabel = 'Cancel', danger = false }) {
    if (hubbleControlsAvailable()) { try { return await hubbleConfirm({ title, message, confirmLabel, cancelLabel, danger }); } catch { /* Falls back below. */ } }
    return new Promise(resolve => {
      const layer = document.createElement('div');
      layer.className = 'cv-dialog-layer';
      layer.innerHTML = '<section class="cv-dialog" role="alertdialog" aria-modal="true" aria-label="' + esc(title) + '" style="width:min(420px,100%)"><h2>' + esc(title) + '</h2>' + (message ? '<p>' + esc(message) + '</p>' : '') +
        '<div class="cv-dialog-actions"><button type="button" class="cv-dialog-cancel" data-hubble-button="quiet">' + esc(cancelLabel) + '</button><button type="button" class="cv-dialog-accept" data-hubble-button="main">' + esc(confirmLabel) + '</button></div></section>';
      const done = answer => { layer.remove(); resolve(answer); };
      layer.addEventListener('click', event => { if (event.target.closest('.cv-dialog-accept')) done(true); else if (event.target.closest('.cv-dialog-cancel') || event.target === layer) done(false); });
      layer.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); done(false); } });
      root.append(layer);
      layer.querySelector('.cv-dialog-cancel').focus();
    });
  }
