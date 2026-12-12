  // ── Hubble's pieces ──────────────────────────────────────────────────────────────────────────────
  // Every general piece of this page is Hubble's (the page kit, module-page-kit-v1): its buttons, fields, strips,
  // switches, segmented choices, steppers, sliders, dialogs, menus, tips and toasts. The page writes the marks in its
  // markup and calls the mounts here; it draws none of them itself and has no copy for a Hubble without the kit.
  const dropdownChevron = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  // The tick beside a chosen camera in the Devices sheet's Cameras list (the page's own list, a declared exception).
  const dropdownCheck = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  /** Writes text only where it differs, so a state message leaves what hasn't changed alone. */
  function setText(element, text) { if (element && element.textContent !== String(text)) element.textContent = text; }
  /** Sets or takes away an attribute only where it differs. `null` or `false` takes it away. */
  function setAttr(element, name, value) {
    if (!element) return;
    if (value === null || value === undefined || value === false) { if (element.hasAttribute(name)) element.removeAttribute(name); }
    else if (element.getAttribute(name) !== String(value)) element.setAttribute(name, String(value));
  }
  /** Hubble's tip on a control: what it does, or why it is off. '' takes it away. */
  function setTip(element, words) { setAttr(element, 'data-hubble-tip', words || null); }
  /**
   * A tab one part of the page adds to Hubble's row of tabs. Where the row has no room for every tab, and on a page
   * 480px wide or less, it leaves the row (data-hubble-tab-fold, the kit's narrow rule) and More in the header lists it
   * (ui-tab-fold.js), so Devices, Camera Configuration and REMI Matrix stay whole on one line down to 420px.
   */
  function pageTab(name, label, panelId) {
    const tab = document.createElement('button');
    Object.assign(tab, { type: 'button', id: 'hc-tab-' + name, textContent: label });
    for (const [attribute, value] of [['role', 'tab'], ['aria-controls', panelId], ['aria-selected', 'false'], ['data-tab', name], ['data-label', label], ['data-hubble-key', 'tab-' + name], ['data-hubble-tab-fold', '']]) tab.setAttribute(attribute, value);
    return tab;
  }
  /** A tab's count, drawn by Hubble after its words, and read out with them. */
  function setTabCount(tab, count) {
    if (!tab) return;
    setAttr(tab, 'data-hubble-count', count);
    setAttr(tab, 'aria-label', tab.dataset.label + ', ' + count);
  }
  /**
   * A button that is working keeps its look and shows Hubble's spinner and its verb (data-busy-verb, written in its
   * markup). It isn't greyed out, since nothing is wrong with it; presses on it are ignored until it is done.
   */
  function setButtonBusy(button, busy) { setAttr(button, 'aria-busy', busy ? 'true' : null); }
  root.addEventListener('click', event => { if (event.target.closest?.('button[aria-busy="true"]')) { event.preventDefault(); event.stopImmediatePropagation(); } }, true);
  /** A control that is off says why in its tip, for as long as it is off. `reason()` gives the words, or '' for none. */
  function explainDisabled(control, reason) {
    if (!control) return;
    const paint = () => setTip(control, control.disabled ? reason() : control.dataset.hubbleTipWhenOn ?? '');
    new MutationObserver(paint).observe(control, { attributes: true, attributeFilter: ['disabled'] });
    paint();
    return paint;
  }
  /** A choice of two or three. `state()` gives `{ value, options, disabled }`; `onChange(value)` is called once per pick. */
  const segmentedControl = (root, label, state, onChange, layout = 'inline') => root ? hubbleSegmented({ root, label, layout, getState: state, onValueChange: onChange }) : Promise.resolve(null);
  /** An On/Off switch. `state()` gives `{ checked, disabled }`. */
  const switchControl = (root, label, state, onChange) => root ? hubbleSwitch({ root, label, layout: 'inline', getState: state, onCheckedChange: onChange }) : Promise.resolve(null);
  // A Hubble control in a strip the page draws again (a controller's own sheet): the strip's markup names the place,
  // and the control mounted there the first time is put back each time, so it never blinks out and in.
  const controlMounts = {}, placedControls = new Map();
  const controlSlot = (kind, id, classes = '') => '<span class="cv-control-slot' + (classes ? ' ' + classes : '') + '" data-control="' + kind + '" data-control-id="' + esc(id) + '"></span>';
  function placeControls() {
    for (const place of root.querySelectorAll('[data-control]')) {
      const key = place.dataset.control + ':' + place.dataset.controlId, kept = placedControls.get(key);
      if (kept) { if (kept.slot !== place) place.replaceWith(kept.slot); continue; }
      const entry = { slot: place, control: null };
      placedControls.set(key, entry);
      void controlMounts[place.dataset.control](place, place.dataset.controlId).then(mounted => { entry.control = mounted; });
    }
    for (const [key, entry] of placedControls) {
      if (entry.slot.isConnected) entry.control?.refresh();
      else if (entry.control) { entry.control.dispose(); placedControls.delete(key); }
    }
  }
  /** Asks before something that can't simply be undone. */
  const askFirst = ({ title, message = '', confirmLabel = 'Continue', cancelLabel = 'Cancel', danger = false, details }) => hubbleConfirm({ title, message, confirmLabel, cancelLabel, danger, ...(details ? { details } : {}) });

  // ── A dialog is Hubble's ─────────────────────────────────────────────────────────────────────────
  // The page writes a dialog's content into its one dialog element: a heading and a line under it (.hc-modal-head), the
  // body (.hc-modal-body) and its commands (.hc-modal-foot). Hubble draws the dialog around that body (mountDialog):
  // the title, Cancel and the commands as its own buttons, the veil, the keyboard held inside and focus given back.
  // The commands the page wrote stay in the body, out of sight, and a press on Hubble's button presses its one, so
  // each command still runs from the page's one click handler.
  const modalLayer = $('modal-layer'), modalHome = modalLayer.parentElement;
  let pageDialog = null;
  const pageDialogOpen = () => pageDialog !== null;
  function endPageDialog() {
    if (!pageDialog) return;
    const { dialog, watcher } = pageDialog;
    pageDialog = null;
    watcher.disconnect();
    dialog.dispose();
  }
  function closePageDialog() {
    if (!pageDialog) return;
    endPageDialog();
    modalLayer.hidden = true;
    modalLayer.replaceChildren();
    modalHome.append(modalLayer);
  }
  /** Shows what the page has just written into its dialog element. One that is still open gives way to it. */
  function openPageDialog() {
    endPageDialog();
    const card = modalLayer.firstElementChild, head = card?.querySelector('.hc-modal-head'), foot = card?.querySelector('.hc-modal-foot');
    if (!card || !head) return;
    const title = head.querySelector('h3').textContent.trim(), note = head.querySelector('p');
    // The head's close button names what cancelling does. Hubble's Cancel and Escape then press it.
    // Without a close button in the head, the foot's own cancel command (data-action="cancel-…") is the one.
    const cancelButton = head.querySelector('button[data-action]') ?? foot?.querySelector('button[data-action^="cancel"]');
    const cancelAction = cancelButton?.dataset.action ?? 'close-modal';
    const cancelProxy = cancelAction === 'close-modal' ? null : cancelButton;
    if (note?.textContent.trim()) { note.setAttribute('data-hubble-dialog-text', ''); card.prepend(note); }
    head.hidden = true;
    if (foot) foot.hidden = true;
    const proxies = () => [...(foot?.querySelectorAll('button') ?? [])].filter(button => !button.hidden);
    const cancelLabel = proxies().find(button => button.dataset.action === cancelAction)?.textContent.trim() || 'Cancel';
    const commands = () => proxies().filter(button => button.dataset.action !== cancelAction);
    const danger = commands().some(button => button.matches('.hc-danger, .hc-danger-solid'));
    // A review the operator reads before pressing (each device or camera on its own lines) is Hubble's wide dialog, and so
    // is Not here yet's form, whose three fields in a row each keep a line for their message (cut short at 380px).
    const size = card.matches('.hc-setup-review, .hc-takeover-review, .hc-rename-review, .hc-blank-add-modal') ? 'wide' : 'normal';
    modalLayer.hidden = false;
    let entry = null;
    const dialog = mountDialog({
      title, body: modalLayer, cancelLabel, danger, size,
      actions: () => commands().map((button, index, all) => ({
        id: 'command-' + index, label: button.textContent.trim() || button.getAttribute('aria-label') || 'Continue',
        kind: button.matches('.hc-danger, .hc-danger-solid') ? 'danger' : button.matches('.hc-primary') || index === all.length - 1 ? 'main' : 'other',
        disabledReason: button.disabled ? button.dataset.hubbleTip || 'Not ready yet' : undefined,
        // The page's handler closes the dialog itself when the command goes ahead, and leaves it open when it doesn't.
        onPress: () => { button.click(); return false; },
      })),
      // Cancel and Escape press the page's own cancel command, with the dialog's body back in the page so the page's
      // click handler hears it. That command may open the next dialog itself; otherwise the body is emptied.
      onClose: () => {
        if (pageDialog !== entry) return;
        endPageDialog();
        modalHome.append(modalLayer);
        if (cancelProxy?.isConnected) cancelProxy.click();
        if (!pageDialog) { modalLayer.hidden = true; modalLayer.replaceChildren(); }
      },
      onError: error => console.error(error),
    });
    // A command's words or whether it can be pressed change as the body is filled in.
    const watcher = new MutationObserver(() => { if (pageDialog === entry) dialog.update(); });
    if (foot) watcher.observe(foot, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'data-hubble-tip', 'class'] });
    pageDialog = entry = { dialog, watcher };
  }
