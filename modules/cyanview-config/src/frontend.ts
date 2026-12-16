import { connectModuleFrontend } from '@hubble/module-sdk/frontend';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { icons } from 'lucide-react';
import { isProjectChanged, isStaleDraft, projectChangedMessage } from './save-conflict.js';
import { mergeShows, samePlans, type MergeConflict as PlanConflict } from './plan/merge.js';
import type { ShowPlan as PlanValue } from './plan/types.js';
import './base.css';
import './frame.css';
import './workbook-controls.css';
import './setup-guide.css';
import './guide-layout.css';
import './configuration.css';
import modulePackage from '../package.json' with { type: 'json' };
import { attachPage } from '@hubble/module-sdk/page-kit';

// Hubble's page kit watches the whole page: focus that survives a redraw (data-hubble-key), arrow keys in the tabs,
// toolbars and lists, tips, and the live region for statuses. The page's own script mounts dialogs and menus, which
// answer at once after this.
if (window.parent !== window) await attachPage({ root: document.body });

// The header shows this build's version beside the module's name.
const versionLabel = document.createElement('span');
versionLabel.setAttribute('data-hubble-page-header-version', '');
versionLabel.textContent = `v${modulePackage.version}`;
document.querySelector('#cyanview-design [data-hubble-page-header-version]')?.replaceWith(versionLabel);

// The page's icons are Lucide's, drawn in place of each <i data-lucide>.
Reflect.set(globalThis, 'lucide', {
  createIcons({ attrs = {} } = {}) {
    document.querySelectorAll<HTMLElement>('i[data-lucide]').forEach(element => {
      const name = String(element.dataset.lucide).split('-').map(part => part[0]?.toUpperCase() + part.slice(1)).join('');
      const component = Reflect.get(icons, name);
      if (!component) return;
      const template = document.createElement('template');
      template.innerHTML = renderToStaticMarkup(React.createElement(component, { ...attrs, className: element.className, 'aria-hidden': true, strokeWidth: 1.7 }));
      element.replaceWith(template.content);
    });
  },
});

if (window.parent !== window) {
  const client = await connectModuleFrontend(window);
  let revision: string | null = null;
  // How many times a whole project has been put in place of the plan, as of the plan this copy holds. A plan read at
  // another count belongs to a different project, so nothing of this copy's is saved or merged onto it.
  let projectLoad = 0;
  // The saved plan as this copy last read or wrote it, at `revision`. Another copy of the page may save after it.
  let base: PlanValue | null = null;
  const setBase = (plan: PlanValue | null) => { base = plan ? copy(plan) : null; };
  let tail: Promise<unknown> = Promise.resolve();
  const merges = new Set<(from: PlanValue, to: PlanValue, conflicts: PlanConflict[]) => void>();
  // Saves queued or being written, and requests that may change the saved plan while they run. While any is out,
  // the page doesn't read the plan again: what they bring back is applied by the page itself.
  let saving = 0, working = 0;
  const tracked = <T>(request: Promise<T>) => { working++; return request.finally(() => { working--; }); };
  const copy = (value: unknown) => JSON.parse(JSON.stringify(value)) as PlanValue;
  // A save takes the page's plan after the edit is on screen, so the edit isn't held up by it. A hidden window paints
  // nothing, so it waits no more than 50 ms. Whatever is queued behind the save, such as a send, still waits for it.
  const afterPaint = () => new Promise<void>(resolve => {
    let done = false;
    const go = () => { if (!done) { done = true; resolve(); } };
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, 50);
  });
  async function readPlan() {
    const result = await client.call('read-plan') as { revision: string | null; sample: boolean; simulated?: boolean; projectLoad?: number; plan: PlanValue | null; token?: string; length?: number };
    if (result.token) {
      let text = '';
      for (let offset = 0; offset < result.length!; offset += 60000) text += (await client.call('read-part', { token: result.token, offset }) as { text: string }).text;
      result.plan = JSON.parse(text);
    }
    return result;
  }
  const payload = (value: unknown): NonNullable<Parameters<typeof client.call>[1]> => JSON.parse(JSON.stringify(value));
  const enqueue = <T>(operation: () => Promise<T>) => {
    const next = tail.catch(() => undefined).then(operation); tail = next; return next;
  };
  async function readBounded(result: Record<string, any>) {
    if (typeof result.token !== 'string') return result;
    let text = '';
    for (let offset = 0; offset < result.length; offset += 60000) {
      text += (await client.call('read-part', { token: result.token, offset }) as { text: string }).text;
    }
    return JSON.parse(text);
  }
  const bridge = {
    preview: false,
    // The module is running against its simulated controllers, which the save status says.
    simulated: false,
    /** The part of the page this window shows, as Hubble's sidebar opened it, or null for the whole page. */
    view: typeof client.view === 'string' ? client.view : null,
    canOpenWindows: client.canOpenWindows === true,
    /** Opens one part of the page in a HubDash window of its own, or brings that window forward. Only on a click. */
    openWindow(view: string, title: string) { return client.openWindow(view, title); },
    async read() {
      const result = await readPlan();
      revision = result.revision; setBase(result.plan); projectLoad = Number(result.projectLoad) || 0;
      bridge.preview = result.sample; bridge.simulated = result.simulated === true; return result.plan;
    },
    /** The saved revision this copy holds, and the plan it read or wrote at it. */
    get revision() { return revision; },
    get base() { return base; },
    /** The page holds what is saved, as far as anyone's work goes. */
    isSaved(plan: PlanValue) { return base !== null && samePlans(plan, base); },
    /** A save is queued or being written, or a request that may change the saved plan is out. */
    busy() { return saving > 0 || working > 0; },
    /** The saved plan now, without taking it as this copy's. */
    async latest() {
      const result = await readPlan();
      if ((Number(result.projectLoad) || 0) !== projectLoad) throw new Error(projectChangedMessage);
      return { revision: result.revision, plan: result.plan };
    },
    /** The project load this copy's plan was read at. The worker publishes the one in place now. */
    get projectLoad() { return projectLoad; },
    isProjectChanged,
    /** The page has drawn this saved plan, so its next save is made on top of it. */
    accept(plan: PlanValue | null, at: string | null) { revision = at; setBase(plan); },
    /** Told when a save was put onto a plan another copy had saved since: what this copy held, what was saved and what both changed. */
    onMerge(listener: (from: PlanValue, to: PlanValue, conflicts: PlanConflict[]) => void) { merges.add(listener); },
    /**
     * `plan` is the page's whole plan, or a function that makes it, which is called when the save's turn comes, so a
     * save always writes what the page holds then. A plan that is the saved one as far as anyone's work goes isn't
     * written at all: a tab, sort or filter is the page's own and no longer in the plan. `writing` hears when a write
     * starts.
     */
    save(plan: unknown | (() => unknown), saved?: () => void, failed?: (error: unknown) => void, writing?: () => void) {
      saving++;
      return enqueue(async () => {
        try {
        if (typeof plan === 'function') await afterPaint();
        const mine = copy(typeof plan === 'function' ? plan() : plan);
        if (bridge.isSaved(mine)) { saved?.(); return; }
        writing?.();
        const write = async (value: PlanValue, at: string | null): Promise<{ revision: string }> => {
          const text = JSON.stringify(value);
          if (text.length < 180000) return await client.call('save-plan', payload({ revision: at, plan: value, load: projectLoad })) as unknown as { revision: string };
          const transfer = await client.call('save-begin', { revision: at, load: projectLoad }) as { id: string };
          for (let offset = 0, index = 0; offset < text.length; offset += 60000, index++) await client.call('save-part', { id: transfer.id, index, text: text.slice(offset, offset + 60000) });
          return await client.call('save-commit', { id: transfer.id }) as { revision: string };
        };
        let result: { revision: string }, written = mine, conflicts: PlanConflict[] = [];
        try { result = await write(mine, revision); }
        catch (error) {
          // Another copy of this page saved after this one read the plan: another HubDash window, or HubDash on another
          // computer. Its whole plan used to go on top, which silently undid what the other copy had saved (Nov 25, 2026).
          // Now what this copy changed since it read goes onto the saved plan, and anything both changed keeps what this
          // copy typed. What controllers reported back (element keys, creates) is kept by the worker.
          if (!isStaleDraft(error)) throw error;
          for (let attempt = 1; ; attempt++) {
            const fresh = await readPlan();
            if ((Number(fresh.projectLoad) || 0) !== projectLoad) throw new Error(projectChangedMessage);
            const merged = mergeShows(base ?? mine, mine, fresh.plan ?? mine);
            // What this copy changed is in the saved plan already, as when two copies read the same controller change.
            if (fresh.revision !== null && fresh.plan && samePlans(merged.plan, fresh.plan)) { result = { revision: fresh.revision }; written = fresh.plan; conflicts = merged.conflicts; break; }
            try { result = await write(merged.plan, fresh.revision); written = merged.plan; conflicts = merged.conflicts; break; }
            catch (again) { if (!isStaleDraft(again) || attempt >= 4) throw again; }
          }
        }
        revision = result.revision; setBase(written);
        if (written !== mine) for (const listener of merges) listener(mine, written, conflicts);
        saved?.();
        } catch (error) { failed?.(error); throw error; }
        finally { saving--; }
      });
    },
    /** Sends what is saved, after any save already queued. It goes on in the worker, and how it goes is in the state. */
    async sendStart(value: unknown) { await tail.catch(() => undefined); return client.call('send-start', payload(value)); },
    sendStop() { return client.call('send-stop'); },
    sendCancel(camera: string) { return client.call('send-cancel', payload({ camera })); },
    /** What a controller says its LAN IPs are goes on record. */
    async takeLans(controller: string) { return client.call('take-lans', payload({ controller })); },
    sendSeen() { return client.call('send-seen'); },
    /** What a camera's controller says it has, with its sign-in, which the state leaves out. */
    async observedValues(camera: string) { return readBounded(await client.call('observed-values', payload({ camera })) as Record<string, any>); },
    async existingValues(controller: string, key: string) { return readBounded(await client.call('observed-values', payload({ controller, key })) as Record<string, any>); },
    scan(range: string, method = 'ping') { return client.call('scan', { range, method }); },
    stopScan() { return client.call('stop-scan'); },
    probe(address: string) { return client.call('probe', { address }); },
    /** The serial of what answers at an address, or ''. Only a look. */
    async serialAt(address: string) { return String((await client.call('probe', { address, look: true }) as { serial?: string }).serial ?? ''); },
    async findRig(value: unknown) { return readBounded(await tracked(client.call('find-rig', payload(value))) as Record<string, any>); },
    /** A controller as the plan takes it in, with the cameras on it already. */
    async importDevice(device: Record<string, unknown>) { return readBounded(await client.call('import-device', payload({ id: device.id, address: device.address || device.base })) as Record<string, any>); },
    async choiceCatalogs() { return readBounded(await client.call('choice-catalogs') as Record<string, any>); },
    async options(value: unknown) { return readBounded(await client.call('options', payload(value)) as Record<string, any>); },
    /** Reads every controller, or some, once. What they say is in the state, and changes nothing. */
    async refresh(devices?: string[]) { return client.call('refresh', devices ? payload({ devices }) : undefined); },
    /** Cyanview's own Enabled on a camera. Its REMI copies follow it. */
    async cameraEnabled(device: string, key: string, enabled: boolean) { return tracked(client.call('camera-enabled', payload({ device, key, enabled }))); },
    /** Switches a camera off and on again, then each REMI copy made from it. */
    async cameraRefresh(device: string, key: string) { return tracked(client.call('camera-refresh', payload({ device, key }))); },
    /** A controller's own web page, opened in the browser on the computer Hubble runs on. */
    async openDevicePage(address: string) { return client.call('open-device-page', payload({ address })); },
    async controlState() { return client.call('camera-control-state'); },
    /** Camera Priority: each camera's priority over its post processor, sent at once; each result says if it took. */
    async cameraPriority(items: { cameraId: string; cameraFirst: boolean }[]) { return client.call('camera-priority-send', payload({ items })); },
    /** Panel settings: one RCP's edits, written to its panel. The panel confirms each by reporting it again. */
    async panelSettingsSend(deviceId: string, edits: unknown[]) { return client.call('panel-settings-send', payload({ deviceId, edits })); },
    /** Support capture on a unit: whether each has one, what it is doing, and its commands. */
    async captureProbe(deviceIds: string[]) { return client.call('capture-probe', payload({ deviceIds })); },
    async captureStatus(deviceId: string) { return client.call('capture-status', payload({ deviceId })); },
    async captureStart(value: unknown) { return client.call('capture-start', payload(value)); },
    async captureStop(deviceId: string) { return client.call('capture-stop', payload({ deviceId })); },
    async captureDiscard(deviceId: string) { return client.call('capture-discard', payload({ deviceId })); },
    /** Saves the unit's capture on the Mac Hubble runs on. */
    async captureDownload(deviceId: string) { return client.call('capture-download', payload({ deviceId })); },
    /** Shows a saved capture in Finder, on the Mac Hubble runs on. */
    async captureReveal(path: string) { return client.call('capture-reveal', payload({ path })); },
    /** Firmware: the file is sent in parts, then checked and installed on the RIOs or RCPs chosen with it. */
    async firmwareBegin(value: unknown) { return client.call('firmware-begin', payload(value ?? {})); },
    async firmwarePart(value: unknown) { return client.call('firmware-part', payload(value)); },
    async firmwareCommit(value: unknown) { return client.call('firmware-commit', payload(value)); },
    async firmwareTargets(value: unknown) { return client.call('firmware-targets', payload(value)); },
    async firmwareInstall(value: unknown) { return client.call('firmware-install', payload(value)); },
    async firmwareStatus(value: unknown) { return client.call('firmware-status', payload(value)); },
    /** The setup tour's progress on this Mac: null reads it, a value saves it. */
    async setupGuide(progress: unknown) { return client.call('setup-guide', progress === null ? null : payload(progress)); },
    /** Where the page was last left, on the computer Hubble runs on: null reads it, a value saves it. */
    async pageView(view: unknown) { return client.call('page-view', view === null ? null : payload(view)); },
    /** Projects: the list, or one change to it. Saves already queued go first, so the open project is stored as the page has it. */
    async projects(value: unknown) {
      await tail.catch(() => undefined);
      return readBounded(await tracked(client.call('projects', payload(value))) as Record<string, any>);
    },
    async controlMutate(value: unknown) {
      await tail.catch(() => undefined);
      return tracked(client.call('camera-control-mutate', payload(value)));
    },
    subscribe(listener: (value: unknown) => void) { return client.subscribe(state => listener(state && typeof state === 'object' && !Array.isArray(state) ? state.values ?? {} : {})); },
    /** Hubble keeps feedback defaults for Cyanview keys (module-feedback-defaults-v1, required by the manifest). */
    feedbackDefaults: () => client.feedbackDefaults(),
    onFeedbackDefaults: (listener: (value: unknown) => void) => client.onFeedbackDefaults(listener),
    changeFeedbackDefaults: (changes: Parameters<typeof client.changeFeedbackDefaults>[0]) => client.changeFeedbackDefaults(changes),
    editFeedbackDefault: (id: string, anchor: { left: number; top: number; width: number; height: number }) => client.editFeedbackDefault(id, anchor),
  };
  Reflect.set(globalThis, 'cyanviewModuleBridge', bridge);
  window.addEventListener('pagehide', () => client.dispose(), { once: true });
}
await import('./ui-controller.js');
