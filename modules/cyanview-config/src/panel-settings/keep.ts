// An RCP's panel settings kept across a firmware install (asked for Dec 4, 2026). Installing 26.11.1rc4 on RCP 1
// from the Firmware tab brought it back with its panel settings started afresh: the panel keeps them as retained
// topics on its own broker, and the install began a new store, so its encoders and buttons were gone. Now the
// settings the panel reported are read before the file is sent, and once the RCP is back on its new firmware and has
// connected again they are written back by what they are, as Copy to other RCPs does, so a button keeps its function
// where the new firmware numbers it differently. Only what the panel itself reported is put back; nothing is guessed.
import { copyPlan, planWrites, SETTINGS, type PanelTopics, type PanelWrite } from './model.js';

export interface SavedPanel {
  /** What the panel reported before the install. */
  topics: PanelTopics;
  /** The connection the settings were read on. They are read again only on a later one. */
  connection: number;
  /** The settings that were saved, by id, in the panel settings order. */
  ids: string[];
}

export interface PanelRestoreResult {
  /** Settings that were written back and that the panel reported again. */
  restored: number;
  /** Settings that already matched after the install. */
  same: number;
  /** Labels of settings that were written but that the panel hadn't reported again in time. */
  missing: string[];
  /** Labels of settings the new firmware can't take, with why. */
  refused: string[];
}

const labelOf = (id: string) => SETTINGS.find(def => def.id === id)?.label ?? id;

/** The settings worth putting back: each one the panel itself reported, in the panel settings order. */
export function savedIds(topics: PanelTopics): string[] {
  return SETTINGS.filter(def => topics.values[def.key] !== undefined && topics.values[def.key] !== '').map(def => def.id);
}

/** Saves what one panel reported, or null when it has reported nothing to keep. */
export function savePanel(report: { topics: PanelTopics; connection: number } | null): SavedPanel | null {
  if (!report) return null;
  const ids = savedIds(report.topics);
  return ids.length ? { topics: { ...report.topics, values: { ...report.topics.values } }, connection: report.connection, ids } : null;
}

/** The writes that put the saved settings back on the panel as it is now, with what can't go and what already matches. */
export function restorePlan(saved: SavedPanel, now: PanelTopics): { writes: PanelWrite[]; ids: string[]; refused: string[]; same: number } {
  const copy = copyPlan(saved.topics, now, saved.ids);
  const edits = copy.changes.map(line => ({ id: line.id, value: line.from.value as string | boolean | number }));
  const plan = planWrites(now, edits);
  const refusedIds = new Set(plan.refused.map(item => item.id));
  return {
    writes: plan.writes,
    ids: copy.changes.map(line => line.id).filter(id => !refusedIds.has(id)),
    refused: [...copy.refused.map(line => labelOf(line.id) + ' (' + (line.error ?? 'not on this firmware') + ')'), ...plan.refused.map(item => labelOf(item.id) + ' (' + item.error + ')')],
    same: copy.same,
  };
}

export interface PanelRestoreDeps {
  /** One RCP's panel settings now, with the connection they were read on, or null while it hasn't reported. */
  report(): { topics: PanelTopics; connection: number } | null;
  /** Writes panel settings, each confirmed by the RCP's broker. */
  write(writes: readonly PanelWrite[], signal: AbortSignal): Promise<void>;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  now(): number;
}

/**
 * Waits for the RCP to connect again after its install and report its panel, then writes back what was saved and
 * waits for the panel to report it. Throws when the RCP doesn't connect again in time; the install itself stands.
 */
export async function restorePanel(saved: SavedPanel, deps: PanelRestoreDeps, signal: AbortSignal, { connectMs = 120_000, settleMs = 2_500, confirmMs = 15_000, pollMs = 250 } = {}): Promise<PanelRestoreResult> {
  const until = deps.now() + connectMs;
  let report = deps.report();
  while (!report || report.connection <= saved.connection) {
    if (deps.now() > until) throw new Error('It didn’t connect again within ' + Math.round(connectMs / 1000) + ' seconds');
    await deps.sleep(pollMs, signal);
    report = deps.report();
  }
  // A panel publishes its retained settings right after a new connection; give them a moment to arrive.
  await deps.sleep(settleMs, signal);
  report = deps.report() ?? report;
  const plan = restorePlan(saved, report.topics);
  if (plan.writes.length) await deps.write(plan.writes, signal);
  const confirmUntil = deps.now() + confirmMs;
  let missing = plan.ids;
  while (missing.length) {
    const latest = deps.report();
    if (latest) {
      const left = new Set(copyPlan(saved.topics, latest.topics, plan.ids).changes.map(line => line.id));
      missing = plan.ids.filter(id => left.has(id));
    }
    if (!missing.length || deps.now() > confirmUntil) break;
    await deps.sleep(pollMs, signal);
  }
  return { restored: plan.ids.length - missing.length, same: plan.same, missing: missing.map(labelOf), refused: plan.refused };
}

/** What the Firmware tab says about it. */
export function restoreSummary(result: PanelRestoreResult): string {
  const parts: string[] = [];
  const back = result.restored + result.same;
  parts.push(back + (back === 1 ? ' panel setting' : ' panel settings') + ' kept');
  if (result.missing.length) parts.push(result.missing.length + ' not confirmed: ' + result.missing.join(', '));
  if (result.refused.length) parts.push(result.refused.length + ' not on this firmware: ' + result.refused.join(', '));
  return parts.join(' · ');
}
