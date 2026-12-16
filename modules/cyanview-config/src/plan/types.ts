import type { CyanviewDefaults } from '../defaults-model.js';
import type { PanelPreset, RecordValue } from '../model.js';

// The plan (format 2, the rewrite approved Dec 15, 2026). Three records are kept apart, and what a cell says is always
// worked out from them, never stored:
// - the plan, which only an edit changes;
// - `confirmed`, what a controller last accepted, which only a send or the owner's own choice changes;
// - the last read, which the worker holds and nothing saves.
// Until format 2 a camera carried about seven kinds of marks (dirty, pending, routeDraft, takenOff and so on) and nothing
// said what its controller had, so a read could rewrite the sheet and a typed-back value still counted as not sent.

export type ControllerKind = 'RIO' | 'RCP' | 'Gateway';
/** What a camera is set to be on. It can be set before there is a controller for it. */
export type CameraType = 'RIO' | 'RCP' | 'Master' | '';
/** Where each copy of a camera comes from, by the controller that holds the copy. */
export type Links = Record<string, string>;

export interface ConfirmedCamera {
  /** The controller the camera is set up on, and the element it is there. */
  controller: string;
  key: string;
  /** Each setting as that controller took it. One that isn't here was never confirmed, so nothing is said of it. */
  values: RecordValue;
  links: Links;
  /** The element each copy is on its controller. */
  copies: Record<string, string>;
  /** The address each copy was linked to. Where that address is another one now, the copy is made again. */
  linkedAt?: Record<string, string>;
  /** It exists on the controller but not everything it needs was confirmed. Everything is sent again. */
  partial?: true;
}
export interface PlanCamera {
  id: string;
  number: string;
  name: string;
  /** Model, address, sign-in, lens and the rest, as the sheet holds them. */
  settings: RecordValue;
  type: CameraType;
  /** The controller's id, or '' while it has none. A camera on the Master holds none: it is wherever the Master is. */
  controller: string;
  /** The camera whose RIO it will share, while that camera has none yet. */
  shareWith?: string;
  /** A LAN IP typed for its RIO before there is one. */
  lanIp?: string;
  master: boolean;
  rcps: string[];
  /**
   * Its copies exactly as an older workspace had them, where they went another way than camera, Master, other RCPs. It
   * stands until the camera's copies or controller are changed.
   */
  customLinks?: Links;
  /** It was removed from its controller on purpose, so it comes off there on the next send instead of working on. */
  released?: true;
  confirmed: ConfirmedCamera | null;
}
export interface LanAddress { id: string; address: string; iface?: string }
export interface WanSettings { dhcp: boolean; address: string; gateway: string; dns1: string; dns2: string }
export interface ConfirmedLan { key: string; address: string; iface: string }
export interface PlanController {
  id: string;
  kind: ControllerKind;
  /** '' for an RCP that is planned and isn't here. A RIO always has one: a RIO that isn't here is a camera's Type. */
  serial: string;
  /** An RCP's or a Gateway's own number. A RIO's comes from its camera (derive.ts) and isn't kept here. */
  number?: number;
  /** The camera a RIO is numbered after while it is still on it. */
  numberedBy?: string;
  /** A name typed over the automatic one. */
  name?: string;
  /** A main LAN IP typed over the automatic one. '' is no LAN IP. Left out, it is the one Defaults makes. */
  lanIp?: string;
  extraLans: LanAddress[];
  wan?: WanSettings;
  /** Addresses to use instead of the one its serial gives: Hubble's, and the one REMI links to. */
  hubbleIp?: string;
  remiIp?: string;
  /** A spare: added, and not one of the show's RCPs. A RIO is one when no camera is on it. */
  spare?: true;
  /** It was added with LAN IPs of its own and hasn't been used: they are left until it is. */
  untouched?: true;
  /** Everything on it is cleared before anything is set up on it. */
  clearFirst?: true;
  /** What was last confirmed of its addresses, or null while it has never been read. */
  confirmed: { lans: ConfirmedLan[]; wan?: WanSettings } | null;
  /** What the rest of the module keeps about it: base, address, interfaces, capacity, when it was last seen. */
  info: RecordValue;
}
/** A camera that has left the plan, or moved, and is still to be deleted from a controller. */
export interface Removal { controller: string; key: string; number: string; name: string; copies: Record<string, string> }
export interface HistoryEntry { at: string; text: string; by: 'person' | string }
export interface ShowPlan {
  formatVersion: 2;
  cameras: PlanCamera[];
  controllers: PlanController[];
  removals: Removal[];
  master: { id: string; autoAdd: boolean };
  /** Cameras whose send was asked for and waits for a controller to come online. */
  waiting: string[];
  history: HistoryEntry[];
  /** Ids older keys hold, and the controller each means now. */
  aliases: Record<string, string>;
  /** How far the worker's journal of confirmed steps is already in this plan (send/journal.ts). */
  journal?: { id: string; through: number };
  defaults?: CyanviewDefaults;
  cameraLogins?: RecordValue[];
  savedDevices?: RecordValue[];
  panelPresets?: PanelPreset[];
  uiState: RecordValue | null;
}
export const historyLimit = 500;
export const emptyShow = (): ShowPlan => ({ formatVersion: 2, cameras: [], controllers: [], removals: [], master: { id: '', autoAdd: false }, waiting: [], history: [], aliases: {}, uiState: null });
