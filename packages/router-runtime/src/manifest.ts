import type { ModuleManifest } from "@hubble/module-sdk";
import type { ModuleManifestSource } from "@hubble/module-sdk/authoring";
import { routerMatrix, routerLabels, type RouterType } from "./matrix.js";
import { directRouteAction } from "./public-api.js";
import { routerPageParts } from "./page-contract.js";
import { LEVEL_NAMES_DOCUMENT_ID } from "./level-names.js";
import { SALVO_DOCUMENT_ID } from "./salvos.js";
import { routerSettings } from "./router-settings.js";

// The settings live in their own file, which the Router page's Settings tab reads too.
export { routerSettings, WHOLE_ROUTER_SIZE } from "./router-settings.js";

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
          // The Settings tab reads and saves the connection's settings, which stay in Module
          // Connections too, and opens Module Connections for the KUMO password.
          "module-frontend-settings-v1",
          "module-frontend-connection-settings-v1",
          // The Router page stays open while the module restarts after Save and reconnect.
          "module-frontend-restart-v1",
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
        // The page's open view and tab, its Automatic Take, the key text's numbers, the
        // Destinations view's Sources lane (folded, and the levels kept when folded) and the
        // Matrix's Levels panel on Routes and Salvos (folded, and the levels ticked). A sheet's
        // zoom is Hubble's, kept on this Mac; a `zoom` an earlier version saved seeds each sheet
        // once and is then taken out (router-zoom-seed.ts).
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
      // Saved salvos travel with the workspace like the groups do, on every router.
      {
        id: SALVO_DOCUMENT_ID,
        label: "Router salvos",
        version: 1,
        defaultValue: { salvos: [] },
      },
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
            // The Settings tab is a second way to set the connection: it reads and saves these,
            // and Module Connections keeps showing them. A secret (the KUMO password) never
            // reaches a page, so it stays in Module Connections alone.
            settings: routerSettings(type)
              .filter((field) => !("secret" in field && field.secret === true))
              .map(({ id }) => id),
            settingsInConnections: true,
            // Open through a restart (Save and reconnect, or a save in Module Connections): the
            // page keeps its tab, scroll and typing, and reads the new run again on onRestart.
            restart: "keep-open",
            // Matrix, Destinations, Salvos and Names, each in a window of its own from the sidebar:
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
              "set-matrix-layout",
              "set-automatic-take",
              // The page has taken the Router zoom an earlier version saved (router-zoom-seed.ts).
              "zoom-seeded",
              "groups",
              "edit-group",
              "key-text",
              "set-key-text",
              // Every router has a Names tab, and a router with levels names them there.
              "names",
              "rename-names",
              "level-names",
              "edit-level-names",
              // Every router keeps Hubble's salvos, and recalls its own where it has any.
              "salvos",
              "edit-salvos",
              "recall-salvo",
              "store-salvo",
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
            commands: ["groups", "edit-group", "key-text", "set-key-text"].map(
              (id) => ({
                id,
                label: id,
              }),
            ),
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
