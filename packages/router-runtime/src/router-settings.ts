import type { ModuleField } from "@hubble/module-sdk";
import type { RouterConnectionDefinition } from "./types.js";

/**
 * The router's connection settings, as Module Connections and the Router page's Settings tab
 * show and check them. Nothing here reaches past plain data, so the page's bundle can hold it.
 */
type RouterType = RouterConnectionDefinition["type"];

/** The router's name in words, as `routerLabels` in matrix.ts says it. */
export const ROUTER_NAMES: Record<RouterType, string> = {
  "ross-ultrix-ogp": "Ross Ultrix OGP",
  "evertz-quartz": "Evertz Quartz",
  "blackmagic-videohub": "Blackmagic Videohub",
  "aja-kumo": "AJA KUMO",
};

/**
 * The largest size a router setting takes. An Ultrix loads no more than it has, so this size
 * means the whole router, and the settings form draws it as an empty box reading Max.
 */
export const WHOLE_ROUTER_SIZE = 65_536;

/** Device-address and timing settings that a simulated router doesn't use. */
const hiddenWhenSimulated = {
  visibleWhen: [{ field: "simulated", equals: true, negate: true }],
} satisfies Pick<ModuleField, "visibleWhen">;

export function routerSettings(type: RouterType): ModuleField[] {
  const automaticDimensions =
    type === "blackmagic-videohub" || type === "aja-kumo";
  // An Ultrix says how many sources and destinations it has, virtual ones included, and never
  // loads more than that. Its largest size is drawn as an empty box reading Max.
  const wholeRouter = type === "ross-ultrix-ogp";
  // A Videohub or KUMO saves an empty size as no size, and its box reads Max too. A Quartz does
  // not say how large it is, so its sizes stay numbers.
  const detectedSize = automaticDimensions ? { blank: { label: "Max" } } : {};
  const wholeRouterSize = (kind: "source" | "destination"): ModuleField => ({
    id: `${kind}Limit`,
    label: kind === "source" ? "Sources to load" : "Destinations to load",
    type: "number",
    default: WHOLE_ROUTER_SIZE,
    required: true,
    integer: true,
    min: 1,
    max: WHOLE_ROUTER_SIZE,
    description: `Blank uses every ${kind} the router has, virtual ones included`,
    blank: { value: WHOLE_ROUTER_SIZE, label: "Max" },
  });
  const number = (
    id: string,
    label: string,
    value: number | null,
    min: number,
    max: number,
    description?: string,
  ): Extract<ModuleField, { type: "number" }> => ({
    id,
    label,
    type: "number",
    default: value,
    required: value !== null,
    integer: true,
    min,
    max,
    ...(description ? { description } : {}),
  });
  return [
    {
      id: "simulated",
      label: "Simulated",
      type: "boolean",
      default: false,
      required: false,
      description: `Runs a stand-in ${ROUTER_NAMES[type]} inside Hubble. Nothing goes on the network. Buttons route it and tally lights as on a real router.`,
    },
    {
      id: "host",
      label: "Host or IP address",
      type: "text",
      default: "",
      required: true,
      ...hiddenWhenSimulated,
      validation: {
        minLength: 1,
        maxLength: 253,
        message: "Enter the router hostname or IP address",
      },
    },
    {
      ...number(
        "port",
        "Port",
        {
          "ross-ultrix-ogp": 5254,
          "evertz-quartz": 23,
          "blackmagic-videohub": 9990,
          "aja-kumo": 80,
        }[type],
        1,
        65535,
      ),
      ...hiddenWhenSimulated,
    },
    wholeRouter
      ? wholeRouterSize("source")
      : {
          ...number(
            "sourceLimit",
            "Sources to load",
            automaticDimensions ? null : 32,
            1,
            type === "aja-kumo" ? 64 : 65536,
            automaticDimensions ? "Blank uses every detected input" : undefined,
          ),
          ...detectedSize,
        },
    wholeRouter
      ? wholeRouterSize("destination")
      : {
          ...number(
            "destinationLimit",
            "Destinations to load",
            automaticDimensions ? null : 32,
            1,
            type === "aja-kumo" ? 64 : 65536,
            automaticDimensions
              ? "Blank uses every detected output"
              : undefined,
          ),
          ...detectedSize,
        },
    ...(type === "evertz-quartz"
      ? [
          {
            id: "levelSystem",
            label: "Quartz level system",
            type: "choice" as const,
            default: "16-level",
            required: true,
            choices: [
              { id: "8-level", label: "8 levels (V, A–G)" },
              { id: "16-level", label: "16 levels (V, A–O)" },
              { id: "magnum", label: "MAGNUM (V, A–U, W–Z)" },
            ],
          },
        ]
      : []),
    ...(!automaticDimensions
      ? [
          number(
            "levels",
            "Levels",
            type === "evertz-quartz" ? 1 : 17,
            1,
            type === "evertz-quartz" ? 26 : 256,
          ),
        ]
      : []),
    ...(type === "aja-kumo"
      ? [
          {
            id: "password",
            label: "Password",
            type: "text" as const,
            default: "",
            required: false,
            secret: true,
            ...hiddenWhenSimulated,
          },
        ]
      : []),
    {
      ...number(
        "requestTimeoutMs",
        "Request timeout (ms)",
        {
          "ross-ultrix-ogp": 1000,
          "evertz-quartz": 2000,
          "blackmagic-videohub": 1000,
          "aja-kumo": 3000,
        }[type],
        100,
        10000,
      ),
      ...hiddenWhenSimulated,
    },
    {
      ...number(
        "reconnectDelayMs",
        "Reconnect delay (ms)",
        type === "ross-ultrix-ogp" || type === "blackmagic-videohub"
          ? 2000
          : 5000,
        100,
        60000,
      ),
      ...hiddenWhenSimulated,
    },
    ...(type === "evertz-quartz"
      ? [
          {
            ...number(
              "refreshIntervalSeconds",
              "Refresh interval (seconds)",
              60,
              0,
              3600,
              "0 disables the timer; otherwise use at least 10 seconds.",
            ),
            ...hiddenWhenSimulated,
          },
        ]
      : []),
  ];
}
