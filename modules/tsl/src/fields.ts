import type { ModuleField } from "@hubble/module-sdk";
export const text = (id: string, label: string, value = ""): ModuleField => ({
  id,
  label,
  type: "text",
  required: true,
  default: value,
});
export const number = (
  id: string,
  label: string,
  value = 0,
  min = 0,
  max = 65534,
): ModuleField => ({
  id,
  label,
  type: "number",
  required: true,
  default: value,
  min,
  max,
  integer: true,
});
export const choice = (
  id: string,
  label: string,
  values: readonly string[],
  value: string,
): ModuleField => ({
  id,
  label,
  type: "choice",
  required: true,
  default: value,
  choices: values.map((id) => ({ id, label: id })),
});
// No "TALLY Switch module" setting: TALLY Switch became the Routing tab at 1.4.0 and Hubble
// has since removed it from every workspace, so the choice could never find one. A saved value
// is left alone and still read (matrix-feedback.ts), so older settings load as they were.
export const listenerFields: ModuleField[] = [
  choice("protocol", "TSL version", ["3.1", "5.0"], "3.1"),
  choice("transport", "Transport", ["tcp", "udp"], "tcp"),
  {
    ...text("bindAddress", "Listen address", "0.0.0.0"),
    description:
      "A local IPv4 address, or 0.0.0.0 for all interfaces. The switcher sends to this computer.",
  },
  number("port", "Listen port", 5727, 1, 65535),
  {
    ...text("sourceAddress", "Allowed sender"),
    required: false,
    description:
      "Optional switcher IPv4 address. Leave blank to accept any sender.",
  },
  {
    ...number("staleAfterMs", "Stale timeout (ms)", 0, 0, 3600000),
    description:
      "Use 0 for switchers that send only on change. TCP disconnect always clears tally.",
  },
];
