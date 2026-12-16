import { object } from './model.js';

// A RIO names a lens port by its own serial and the port, as in RIO-33-153 : 1, and connects one through IDs
// only it knows. Hubble keeps a port on the camera's own controller as Port 1, so it can be picked before that
// controller has ever been reached, or before the box is even here (a device that isn't here yet), and Send turns it into the
// controller's own connection. The user, Nov 19, 2026: "just set one or two on the port, and then when it
// connects, it sets it correctly"; again Dec 3, 2026: "get the rio lens connection to 1 or 2 and THEN find the
// exact setting once its online so you're able to preset it".

/** How a controller names itself in its lens connections: RIO-33-153 for CY-RIO-33-153. */
export const controllerName = (serial: unknown) => String(serial ?? '').trim().replace(/^CY-/i, '').toUpperCase();

/** A numbered port reads Port 1. Any other port, such as a USB adapter, keeps the name its controller gives it. */
export const portLabel = (port: unknown) => {
  const text = String(port ?? '').trim();
  return /^\d+$/.test(text) ? 'Port ' + text : text;
};

/** The Lens connection a row keeps for what a controller reports: Port 1 on its own controller, RIO-33-153 : 1 on another. */
export function lensConnectionValue(serial: unknown, device: unknown, port: unknown) {
  const name = String(device ?? '').trim(), slot = String(port ?? '').trim();
  if (!name || !slot) return 'None';
  return name.toUpperCase() === controllerName(serial) ? portLabel(slot) : `${name} : ${slot}`;
}

/**
 * What a saved Lens connection asks for. Earlier versions kept RIO-33-153 : 1 for the camera's own RIO, which is
 * read the same as Port 1. With no serial yet (a RIO that isn't here), Port 1 still names port 1 of whatever RIO
 * the camera ends up on.
 */
export function lensConnectionTarget(serial: unknown, value: unknown): { device: string; port: string } | null {
  const text = String(value ?? '').trim();
  if (!text || text.toLowerCase() === 'none') return null;
  const named = /^(.+?)\s+:\s+(.+)$/.exec(text);
  if (named) return { device: named[1]!.trim().toUpperCase(), port: named[2]!.trim() };
  const numbered = /^port\s+(\d+)$/i.exec(text);
  return { device: controllerName(serial), port: numbered ? numbered[1]! : text };
}

/** A saved Lens connection as this version writes it: RIO-33-153 : 1 on RIO-33-153 itself is Port 1. */
export function lensConnectionShown(serial: unknown, value: unknown) {
  const text = String(value ?? '').trim();
  if (!controllerName(serial)) return text;
  const target = lensConnectionTarget(serial, text);
  return target ? lensConnectionValue(serial, target.device, target.port) : text;
}

/** The same Lens connection however it was written: RIO-33-153 : 1 on that RIO is Port 1. */
export const sameLensConnection = (serial: unknown, a: unknown, b: unknown) => {
  const left = lensConnectionTarget(serial, a), right = lensConnectionTarget(serial, b);
  return !left || !right ? !left && !right : left.device === right.device && left.port.toLowerCase() === right.port.toLowerCase();
};

/**
 * The controller's own choice for a saved Lens connection, matched on the device and port it describes rather
 * than on its label, since the IDs it connects through are only known once it answers.
 */
export function findLensChoice<T extends { label: string; description?: Record<string, unknown> }>(serial: unknown, value: unknown, choices: T[]) {
  const wanted = lensConnectionTarget(serial, value);
  if (!wanted) return undefined;
  const described = (choice: T) => {
    const description = object(choice.description);
    if (description.port != null && description.device != null) return { device: String(description.device).trim().toUpperCase(), port: String(description.port).trim() };
    return lensConnectionTarget(serial, choice.label);
  };
  return choices.find(choice => {
    const offered = described(choice);
    return !!offered && offered.device === wanted.device && offered.port.toLowerCase() === wanted.port.toLowerCase();
  });
}
