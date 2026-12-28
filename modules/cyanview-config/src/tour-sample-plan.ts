import type { PlanCamera, PlanController, ShowPlan } from './plan/types.js';
import { emptyShow } from './plan/types.js';

/**
 * Read-only sample Cyanview show plan displayed during the in-module Setup tour whenever the
 * workspace has no controllers or no cameras configured yet. Never saved to workspace documents
 * and never sent to any hardware or simulated controller; discarded immediately when the tour ends.
 */

export const TOUR_SAMPLE_NOTICE =
  'Sample data shown during Setup tour. Nothing is saved or sent to any controller.';

export const TOUR_SAMPLE_ONLINE_IDS: readonly string[] = [
  'tour-rcp-1',
  'tour-rcp-2',
  'tour-rio-1',
  'tour-rio-2',
];

function sampleControllers(): PlanController[] {
  return [
    {
      id: 'tour-rcp-1',
      kind: 'RCP',
      serial: 'CY-RCP-1-20',
      number: 1,
      name: 'Master RCP',
      lanIp: '10.20.101.201',
      extraLans: [],
      confirmed: {
        lans: [{ key: 'lan1', address: '10.20.101.201/16', iface: 'LAN1' }],
      },
      info: { base: '10.192.1.20', address: '10.192.1.20' },
    },
    {
      id: 'tour-rcp-2',
      kind: 'RCP',
      serial: 'CY-RCP-1-30',
      number: 2,
      name: 'RCP 2',
      lanIp: '10.20.101.202',
      extraLans: [],
      confirmed: {
        lans: [{ key: 'lan1', address: '10.20.101.202/16', iface: 'LAN1' }],
      },
      info: { base: '10.192.1.30', address: '10.192.1.30' },
    },
    {
      id: 'tour-rio-1',
      kind: 'RIO',
      serial: 'CY-RIO-1-10',
      numberedBy: 'tour-cam-1',
      lanIp: '10.20.101.101',
      extraLans: [],
      confirmed: {
        lans: [{ key: 'lan1', address: '10.20.101.101/16', iface: 'LAN1' }],
      },
      info: { base: '10.192.1.10', address: '10.192.1.10' },
    },
    {
      id: 'tour-rio-2',
      kind: 'RIO',
      serial: 'CY-RIO-1-11',
      numberedBy: 'tour-cam-2',
      lanIp: '10.20.101.102',
      extraLans: [],
      confirmed: {
        lans: [{ key: 'lan1', address: '10.20.101.102/16', iface: 'LAN1' }],
      },
      info: { base: '10.192.1.11', address: '10.192.1.11' },
    },
  ];
}

function sampleCameras(): PlanCamera[] {
  const cam1Settings = {
    model: 'Sony - Venice-IP',
    ip: '10.20.20.1',
    port: '80',
    login: 'admin',
    password: '',
    lens: 'ARRI - cforce',
    lensPort: 'Serial',
  };
  const cam2Settings = {
    model: 'Sony - Burano-IP',
    ip: '10.20.20.2',
    port: '80',
    login: 'admin',
    password: '',
    lens: 'None',
    lensPort: '',
  };
  return [
    {
      id: 'tour-cam-1',
      number: '1',
      name: 'CAM 1',
      settings: cam1Settings,
      type: 'RIO',
      controller: 'tour-rio-1',
      master: true,
      rcps: ['tour-rcp-2'],
      confirmed: {
        controller: 'tour-rio-1',
        key: 'cam1',
        values: { ...cam1Settings, number: '1', name: 'CAM 1' },
        links: { 'tour-rcp-1': '10.192.1.10', 'tour-rcp-2': '10.192.1.10' },
        copies: { 'tour-rcp-1': 'copy1', 'tour-rcp-2': 'copy1' },
      },
    },
    {
      id: 'tour-cam-2',
      number: '2',
      name: 'CAM 2',
      settings: cam2Settings,
      type: 'RIO',
      controller: 'tour-rio-2',
      master: true,
      rcps: ['tour-rcp-2'],
      confirmed: {
        controller: 'tour-rio-2',
        key: 'cam2',
        values: { ...cam2Settings, number: '2', name: 'CAM 2' },
        links: { 'tour-rcp-1': '10.192.1.11', 'tour-rcp-2': '10.192.1.11' },
        copies: { 'tour-rcp-1': 'copy2', 'tour-rcp-2': 'copy2' },
      },
    },
    {
      id: 'tour-cam-3',
      number: '3',
      name: 'Jib',
      settings: {
        model: 'Sony - FX6',
        ip: '10.20.20.3',
        port: '80',
        login: 'admin',
        password: '',
        lens: 'None',
        lensPort: '',
      },
      type: 'Master',
      controller: '',
      master: true,
      rcps: [],
      confirmed: null,
    },
    {
      id: 'tour-cam-4',
      number: '4',
      name: 'Steadicam',
      settings: {
        model: 'ARRI - Alexa Mini LF',
        ip: '10.20.20.4',
        port: '80',
        login: 'admin',
        password: '',
        lens: 'None',
        lensPort: '',
      },
      type: 'RCP',
      controller: 'tour-rcp-2',
      master: true,
      rcps: [],
      confirmed: null,
    },
  ];
}

/** True when the live plan is missing controllers or cameras and needs tour sample rows. */
export function needsTourSampleShow(plan: ShowPlan | null | undefined): boolean {
  if (!plan) return true;
  return plan.controllers.length === 0 || plan.cameras.length === 0;
}

/**
 * Returns a non-mutating tour sample show plan that preserves any real controllers, cameras, or
 * defaults already present while filling empty controllers/cameras with realistic broadcast gear.
 */
export function buildTourSampleShow(base: ShowPlan | null | undefined = emptyShow()): ShowPlan {
  const source = base ?? emptyShow();
  const hasRealControllers = source.controllers.length > 0;
  const hasRealCameras = source.cameras.length > 0;
  const controllers = hasRealControllers ? source.controllers : sampleControllers();
  const cameras = hasRealCameras ? source.cameras : sampleCameras();
  const master =
    source.master?.id
      ? source.master
      : hasRealControllers
        ? source.master
        : { id: 'tour-rcp-1', autoAdd: true };
  return {
    ...source,
    controllers,
    cameras,
    master,
  };
}
