/** The module's own data and rules. No browser code and no Hubble code. */
export interface Device {
  readonly id: string;
  readonly name: string;
  readonly address: string;
}
export interface DeviceList {
  readonly devices: readonly Device[];
  readonly polling: boolean;
  readonly nextNumber: number;
}

export const MAX_DEVICES = 5;
export const emptyList = (): DeviceList => ({
  devices: [],
  polling: true,
  nextNumber: 1,
});

/** Adds a device, or refuses when the list is full, so the page has a failure to show. */
export function addDevice(list: DeviceList): DeviceList {
  if (list.devices.length >= MAX_DEVICES)
    throw new Error(`This example holds at most ${MAX_DEVICES} devices`);
  const number = list.nextNumber;
  return {
    ...list,
    nextNumber: number + 1,
    devices: [
      ...list.devices,
      {
        id: `device-${number}`,
        name: `Device ${number}`,
        address: `10.0.0.${number}`,
      },
    ],
  };
}

export function removeDevice(list: DeviceList, id: unknown): DeviceList {
  if (!list.devices.some((device) => device.id === id))
    throw new Error("That device is no longer in the list");
  return {
    ...list,
    devices: list.devices.filter((device) => device.id !== id),
  };
}

export function setPolling(list: DeviceList, on: unknown): DeviceList {
  if (typeof on !== "boolean") throw new Error("Polling is on or off");
  return { ...list, polling: on };
}
