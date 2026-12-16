import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ShowPlan } from '../plan/types.js';
import { confirm, type Confirmation } from './confirm.js';

// Hubble lets a module save its documents only during a page call or a key press, and a send goes on without either. So each
// thing a controller confirms is written here first, in a file in the module's own runtime folder, which outlives a
// restart and a module update. The next page call or key press puts it into the saved plan, which says how far it got,
// so nothing is put in twice however the two are cut off.

/**
 * A camera or a copy that was about to be made, with what was on the controller. When no answer came, or the worker
 * stopped before it was written down, it is looked for there the next time: the plan may not want it any more.
 */
export interface Creating { camera: string; controller: string; before: string[]; number: string; name: string; /** For a copy, the serial of the controller it comes from. */ from?: string; /** A LAN IP, which has no camera. */ lan?: true }
export const makingId = (row: { camera: string; controller: string; copy: boolean }) => [row.camera, row.controller, row.copy ? 'copy' : 'camera'].join(' ');
type Entry = { n: number } & ({ what: 'confirmed'; event: Confirmation } | ({ what: 'creating' } & Creating) | { what: 'began' | 'ended' });

export class SendJournal {
  private id = '';
  private entries: Entry[] = [];
  private last = 0;
  /** How far a saved plan is known to go. */
  private kept = 0;
  private handle: FileHandle | undefined;
  private tail: Promise<unknown> = Promise.resolve();
  /** A send was going on when the worker last stopped. Nothing goes on by itself: the owner is told. */
  interrupted = false;
  private constructor(private path: string) {}
  /** With no folder it is kept only while this worker runs, as for a module Hubble gives none. */
  static async open(directory: string | undefined, name = 'cyanview-sent'): Promise<SendJournal> {
    const journal = new SendJournal(directory ? join(directory, name + '.jsonl') : '');
    if (!directory) { journal.id = randomUUID(); return journal; }
    await mkdir(directory, { recursive: true });
    let text = '';
    try { text = await readFile(journal.path, 'utf8'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const lines = text.split('\n');
    try { const head = JSON.parse(lines[0]!); journal.id = String(head.id ?? ''); journal.last = Number(head.last) || 0; } catch { /* A new one starts below. */ }
    if (journal.id) for (const line of lines.slice(1)) {
      // The last line can be cut short by a power loss. Nothing after it was written.
      try { const entry = JSON.parse(line) as Entry; if (!Number.isInteger(entry.n)) break; journal.entries.push(entry); journal.last = entry.n; } catch { break; }
    } else journal.id = randomUUID();
    journal.interrupted = journal.entries.reduce((going, entry) => entry.what === 'began' ? true : entry.what === 'ended' ? false : going, false);
    await journal.rewrite();
    return journal;
  }
  /** It can hold camera sign-ins, as the plan itself does, so only this user can read it. */
  private async rewrite() {
    if (!this.path) return;
    await this.handle?.close(); this.handle = undefined;
    const next = this.path + '.new';
    await writeFile(next, [JSON.stringify({ id: this.id, last: this.last }), ...this.entries.map(entry => JSON.stringify(entry)), ''].join('\n'), { mode: 0o600 });
    await rename(next, this.path);
    this.handle = await open(this.path, 'a', 0o600);
  }
  private queue<T>(run: () => Promise<T>): Promise<T> { const task = this.tail.catch(() => undefined).then(run); this.tail = task; return task; }
  private append(entry: Entry) {
    this.entries.push(entry);
    return this.queue(async () => { if (!this.path) return; await this.handle!.appendFile(JSON.stringify(entry) + '\n'); await this.handle!.datasync(); });
  }
  confirmed(event: Confirmation) { return this.append({ n: ++this.last, what: 'confirmed', event }); }
  creating(row: Creating) { return this.append({ n: ++this.last, what: 'creating', ...row }); }
  began() { this.interrupted = false; return this.append({ n: ++this.last, what: 'began' }); }
  ended() { return this.append({ n: ++this.last, what: 'ended' }); }
  /** Cameras being made whose element was never confirmed. */
  unfinished(): Creating[] {
    const open = new Map<string, Creating>();
    for (const entry of this.entries) {
      if (entry.what === 'creating') { const { n, what, ...row } = entry; void n; void what; open.set(makingId({ ...row, copy: !!row.from }), row); }
      else if (entry.what === 'confirmed') { const { event } = entry; if (event.kind === 'placed') open.delete(makingId({ ...event, copy: false })); else if (event.kind === 'copied') open.delete(makingId({ camera: event.camera, controller: event.to, copy: true })); else if (event.kind === 'looked') open.delete(makingId(event)); }
    }
    return [...open.values()];
  }
  /** The plan with everything confirmed since it was saved, and how far that goes. An edit is made on this, never on the saved plan. */
  into(plan: ShowPlan): ShowPlan {
    // A plan can have been saved with something that never reached this file before the worker stopped.
    if (plan.journal?.id === this.id && plan.journal.through > this.last) this.last = plan.journal.through;
    const from = plan.journal?.id === this.id ? plan.journal.through : 0, events = this.entries.filter(entry => entry.n > from);
    if (!events.length) return plan;
    return { ...events.reduce((next, entry) => entry.what === 'confirmed' ? confirm(next, entry.event) : next, plan), journal: { id: this.id, through: events.at(-1)!.n } };
  }
  /** Something has been confirmed that no saved plan has. */
  get ahead() { return this.entries.some(entry => entry.n > this.kept && entry.what === 'confirmed'); }
  /** A plan that is saved says how far it got. */
  seen(plan: ShowPlan) { if (plan.journal?.id === this.id) this.kept = Math.max(this.kept, plan.journal.through); }
  /** How far this goes, for a page to see there is something new. */
  get position() { return { id: this.id, through: this.last }; }
  /** Another project's plan: nothing confirmed so far belongs to it. */
  mark(plan: ShowPlan): ShowPlan { return { ...plan, journal: { id: this.id, through: this.last } }; }
  /** Lets go of what is in a plan that has been saved. */
  async saved(plan: ShowPlan): Promise<void> {
    if (plan.journal?.id !== this.id) return;
    this.kept = Math.max(this.kept, plan.journal.through);
    const through = plan.journal.through, creating = new Set(this.unfinished().map(row => makingId({ ...row, copy: !!row.from })));
    const keep = this.entries.filter(entry => entry.n > through || entry.what === 'creating' && creating.has(makingId({ ...entry, copy: !!entry.from })) || entry.what === 'began');
    // Only whether a send is going on matters of the older marks.
    const going = this.entries.reduce((on, entry) => entry.what === 'began' ? true : entry.what === 'ended' ? false : on, false);
    const next = keep.filter(entry => entry.what !== 'began' || going || entry.n > through);
    if (next.length === this.entries.length) return;
    this.entries = next;
    // Numbers never go back, also in a file with nothing left in it, so a plan saved against this journal always says the same thing.
    await this.queue(() => this.rewrite());
  }
  async close() { await this.tail.catch(() => undefined); await this.handle?.close(); this.handle = undefined; }
  async remove() { await this.close(); if (this.path) await unlink(this.path).catch(() => undefined); }
  get folder() { return dirname(this.path); }
}
