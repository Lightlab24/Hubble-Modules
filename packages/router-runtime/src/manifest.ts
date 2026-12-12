import type { ModuleField, ModuleManifest } from "@hubble/module-sdk";
import type { ModuleManifestSource } from "@hubble/module-sdk/authoring";
import { routerMatrix, routerLabels, type RouterType } from "./matrix.js";
import { directRouteAction } from "./public-api.js";
import { routerPageParts } from "./page-contract.js";
import { LEVEL_NAMES_DOCUMENT_ID } from "./level-names.js";
import { SALVO_DOCUMENT_ID } from "./salvos.js";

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
      description: `Runs a stand-in ${routerLabels[type]} inside Hubble. Nothing goes on the network. Buttons route it and tally lights as on a real router.`,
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

export interface RouterInterfaceOptions {
  /** The Router sidebar page's own icon, a package file under ui/. Needs Hubble 2.1.1. */
  icon?: string;
}

/** The four packages share implementation source, not a private host dependency. */
export function withRouterInterface(
  type: RouterType,
  base: ModuleManifestSource,
  options: RouterInterfaceOptions = {},
): ModuleManifestSource {
  const { icon } = options;
  return {
    ...base,
    lifecycle: { runWhenDisabled: true },
    host: {
      // The page kit first shipped in this Hubble, and nothing here is drawn without it.
      minimumVersion: "2.4.0-beta.14",
      requiredFeatures: [
        ...new Set([
          ...("requiredFeatures" in base.host
            ? (base.host.requiredFeatures ?? [])
            : []),
          "host-service-registry-v1",
          "module-runtime-directory-v1",
          "module-contexts-v1",
          "module-documents-v1",
          "module-document-migrations-v1",
          "module-document-preparation-v1",
          "module-matrix-v1",
          "module-feedback-observers-v1",
          "module-matrix-context-v1",
          "module-matrix-row-fields-v1",
          "module-matrix-fill-rules-v1",
          "module-matrix-choice-presentation-v1",
          "module-matrix-field-presentation-v1",
          "module-matrix-quiet-incomplete-v1",
          "module-matrix-collections-v1",
          "module-choice-bindings-v1",
          "module-pages-v1",
          ...(icon ? ["module-page-icons-v1"] : []),
          "module-custom-pages-v1",
          // The Router page fills the window.
          "module-custom-pages-full-page-v1",
          "module-page-windows-v1",
          "module-spreadsheet-controls-v1",
          "module-spreadsheet-extended-editing-v1",
          // Hubble's pan and zoom on each sheet, with its zoom control and a zoom kept per sheet.
          "module-spreadsheet-workbook-tools-v1",
          // The Router and Routing settings pages are built from Hubble's page kit: every
          // strip, button, field, list, sheet, tag, status, menu, dialog and toast on them is
          // Hubble's piece, placed by this module. There is no copy for a Hubble without it.
          "module-page-kit-v1",
          "module-theme-v1",
          "module-controls-v1",
          "module-controls-inline-v1",
          "module-controls-disabled-reason-v1",
          "module-buttons-v1",
          "module-page-toast-undo-v1",
          "module-spreadsheet-cell-states-v1",
          "module-settings-pages-v1",
          "module-page-navigation-v1",
          "module-disabled-state-v1",
          "module-optional-numbers-v1",
          "module-fields-v2",
          "module-choices-v2",
          "module-settings-v1",
          "module-exchange-v1",
          "module-presentation-v1",
          // A key whose text is `=` a SRC / DST cell shows the router's name, live.
          "module-matrix-cell-text-v1",
          // New columns collapse to SRC / DST, Action and Enabled.
          "module-matrix-collapsed-fields-v1",
          // Sources and Destinations to load read Max when empty.
          ...(type === "evertz-quartz" ? [] : ["module-number-blank-v1"]),
        ]),
      ],
    },
    capabilities: [
      ...base.capabilities.filter((value) => value !== "host.router-groups"),
      "host.documents",
      "host.contexts",
      "service.editRoutingGroups",
      "service.page.routing",
      "service.page.routing-settings",
    ],
    matrix: routerMatrix(type),
    settings: routerSettings(type),
    documents: [
      {
        id: "router-view",
        label: "Router view preferences",
        version: 1,
        // The page's open view and tab, its Automatic Take, the key text's numbers and the
        // Destinations view's Sources lane (folded, and the levels kept when folded). A sheet's
        // zoom is Hubble's, kept on this Mac; a `zoom` an earlier version saved is left unread.
        defaultValue: {},
      },
      {
        id: "routing-groups",
        label: `${routerLabels[type]} groups`,
        version: 1,
        defaultValue: { contexts: [] },
        migrate: true,
        legacyImport: "router-groups",
        prepare: { id: "prepare-routing-groups", version: 1 },
      },
      // Hubble's own names for the levels of a router that has them (level-names.ts).
      ...(type === "ross-ultrix-ogp" || type === "evertz-quartz"
        ? [
            {
              id: LEVEL_NAMES_DOCUMENT_ID,
              label: "Router level names",
              version: 1,
              defaultValue: { levels: [] },
            },
          ]
        : []),
      // Saved salvos travel with the workspace like the groups do.
      ...(type === "ross-ultrix-ogp"
        ? [
            {
              id: SALVO_DOCUMENT_ID,
              label: "Router salvos",
              version: 1,
              defaultValue: { salvos: [] },
            },
          ]
        : []),
    ],
    pages: [
      {
        id: "routing",
        label: "Router",
        ...(icon ? { icon } : {}),
        navigation: { replaces: "router" },
        // The Router page fills the window, however tall it is, rather than stopping at a fixed
        // height (user, Dec 3 2026). Every Hubble from 2.0.18 has module-custom-pages-full-page-v1.
        layout: "full-page",
        sections: [
          {
            type: "custom",
            id: "router",
            label: routerLabels[type],
            entry: "ui/index.html",
            height: 920,
            // Live in every HubDash window at once: each copy has its own session and sees every
            // route, groups follow the published routing revision, and each saved preference is
            // merged into a fresh read (test/router-page-windows.test.ts).
            windows: true,
            // Patch, Spreadsheet, (Ross) Salvos and Names, each in a window of its own from the sidebar:
            // that window shows only its view and does not save the open view.
            parts: routerPageParts(type === "ross-ultrix-ogp").map((part) => ({
              ...part,
            })),
            commands: [
              "open",
              "close",
              "poll",
              "resources",
              "route",
              "interrogate",
              "result-page",
              "refresh",
              "settings",
              "set-view",
              "set-tab",
              "set-destinations-layout",
              "set-automatic-take",
              "groups",
              "edit-group",
              "key-text",
              "set-key-text",
              // Every router has a Names tab, and a router with levels names them there.
              "names",
              "rename-names",
              "level-names",
              "edit-level-names",
              ...(type === "ross-ultrix-ogp"
                ? ["salvos", "edit-salvos", "recall-salvo"]
                : []),
            ].map((id) => ({ id, label: id })),
          },
        ],
      },
      {
        id: "routing-settings",
        label: "Button Matrix",
        placement: "module-settings",
        sections: [
          {
            type: "custom",
            id: "routing-settings",
            label: "Button Matrix",
            entry: "ui/settings.html",
            // Automatic Take and a few groups; a longer list scrolls inside.
            height: 300,
            // The same settings as the Router page's, followed the same way.
            windows: true,
            commands: ["groups", "edit-group", "key-text", "set-key-text"].map((id) => ({
              id,
              label: id,
            })),
          },
        ],
      },
    ],
    actions: [
      ...(base.actions.some(({ id }) => id === directRouteAction.id)
        ? []
        : [directRouteAction]),
      ...base.actions,
      {
        id: "matrix",
        label: "Routing action",
        description: "Run the configured Matrix routing action and group.",
        fields: [],
        legacy: true,
        completion: "submitted",
        timeoutMs: 120000,
      },
    ],
    feedback: [
      ...base.feedback,
      {
        id: "matrix",
        label: "Routing feedback",
        description:
          "Confirmed routes, manual stages, group enablement and selected destination colours.",
        fields: [],
      },
    ],
    exchange: {
      ...base.exchange,
      data: [
        ...(!base.exchange?.data.some(
          ({ id, version }) => id === "router" && version === 1,
        )
          ? [
              {
                id: "router",
                label: "Router readiness",
                version: 1,
                query: true,
              },
            ]
          : []),
        ...(base.exchange?.data ?? []),
        {
          id: "routing-groups",
          label: "Routing groups",
          version: 1,
          query: true,
        },
        // What is on each output: published as a change signal, read by query (route-report.ts).
        {
          id: "routes",
          label: "Current routes",
          version: 1,
          query: true,
        },
        {
          id: "prepare-routing-groups",
          label: "Validate routing group edits",
          version: 1,
          query: true,
        },
      ],
    } as ModuleManifest["exchange"],
  };
}
