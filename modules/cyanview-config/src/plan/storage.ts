import { object, type Plan, type RecordValue } from '../model.js';
import { convertPlan } from './convert.js';
import type { PlanCamera, PlanController, ShowPlan } from './types.js';
import { validateShow } from './validate.js';

// How a plan is kept in the module's documents. Hubble lets a module declare 64 documents and this one had all of them,
// so format 2 uses the ones a plan already had: its main document, four camera parts and eight that held network rows.
// A part is at most 262,144 characters. Controllers take the first four of the eight, 32 to each, and the history the fifth.
export const cameraParts = 4, networkParts = 8, perCameraPart = 128, perControllerPart = 32, historyPart = 4;
export interface StoredPlan { main: RecordValue; cameras: unknown[][]; network: unknown[][] }
const split = <T>(rows: T[], size: number, parts: number) => Array.from({ length: parts }, (_, part) => rows.slice(part * size, (part + 1) * size));
export function storeShow(plan: ShowPlan): StoredPlan {
  const { cameras, controllers, history, ...main } = validateShow(plan);
  return { main: { ...main, cameraCount: cameras.length, lanCount: controllers.length, historyCount: history.length }, cameras: split(cameras, perCameraPart, cameraParts), network: [...split(controllers, perControllerPart, historyPart), history, ...Array.from({ length: networkParts - historyPart - 1 }, () => [])] };
}
/** A plan from its documents, in either format. One saved before format 2 is converted, and nothing is written by that. */
export function readShow(stored: StoredPlan, at?: string): ShowPlan {
  const { cameraCount, lanCount, historyCount, cameraBank, ...main } = stored.main;
  void cameraBank;
  const cameras = stored.cameras.flat() as PlanCamera[];
  if (cameras.length !== (cameraCount ?? 0)) throw new Error('Saved camera rows are incomplete');
  if (main.formatVersion !== 2) {
    const lans = stored.network.flat() as RecordValue[];
    if (lans.length !== (lanCount ?? 0)) throw new Error('Saved network rows are incomplete');
    return validateShow(convertPlan({ ...object(main), cameras, lans } as unknown as Plan, at));
  }
  const controllers = stored.network.slice(0, historyPart).flat() as PlanController[], history = stored.network[historyPart] ?? [];
  if (controllers.length !== (lanCount ?? 0) || history.length !== (historyCount ?? 0)) throw new Error('Saved controllers are incomplete');
  return validateShow({ ...main, cameras, controllers, history });
}
