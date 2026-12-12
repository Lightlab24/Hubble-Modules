import { expect, it } from "vitest";
import { ModuleManifestSchema, moduleCompatibility } from "@hubble/module-sdk";
import aja from "../../../modules/aja-kumo/src/manifest.js";
import blackmagic from "../../../modules/blackmagic-videohub/src/manifest.js";
import evertz from "../../../modules/evertz-quartz/src/manifest.js";
import ross from "../../../modules/ross-ultrix-ogp/src/manifest.js";

it.each([
  ["aja-kumo", aja],
  ["blackmagic-videohub", blackmagic],
  ["evertz-quartz", evertz],
  ["ross-ultrix-ogp", ross],
] as const)(
  "%s requires the host capabilities used by its shared presentation",
  (type, source) => {
    const manifest = ModuleManifestSchema.parse({
      ...source,
      id: `hubble-${type}`,
      name: type,
      version: "1.1.3",
      entry: "module.mjs",
      files: [
        "module.mjs",
        "ui/index.html",
        "ui/settings.html",
        "ui/app.js",
        "ui/logo.svg",
      ],
    });
    const features =
      "minimumVersion" in manifest.host
        ? (manifest.host.requiredFeatures ?? [])
        : [];
    expect(features).toEqual(
      expect.arrayContaining([
        "module-matrix-field-presentation-v1",
        "module-matrix-quiet-incomplete-v1",
        // New columns collapse to SRC / DST, Action and Enabled.
        "module-matrix-collapsed-fields-v1",
      ]),
    );
    expect(
      moduleCompatibility(manifest, {
        version: "2.4.0-beta.14",
        apiVersions: [1],
        features,
      }),
    ).toBeNull();
    // The pages are built from Hubble's page kit, with no copy for a Hubble without it: an
    // older Hubble is refused, even one that reports every feature.
    expect(
      moduleCompatibility(manifest, {
        version: "2.4.0-beta.13",
        apiVersions: [1],
        features,
      }),
    ).toBe("Requires Hubble 2.4.0-beta.14 or later");
    for (const feature of [
      "module-page-kit-v1",
      "module-matrix-field-presentation-v1",
      "module-matrix-quiet-incomplete-v1",
      "module-spreadsheet-controls-v1",
      // Each sheet's pan and zoom, and Hubble's zoom control in its toolbar.
      "module-spreadsheet-workbook-tools-v1",
      "module-matrix-collapsed-fields-v1",
    ])
      expect(
        moduleCompatibility(manifest, {
          version: "2.4.0-beta.14",
          apiVersions: [1],
          features: features.filter((item) => item !== feature),
        }),
      ).toContain(feature);
    // The Router page fills the window rather than stopping at a fixed height.
    expect(manifest.pages?.find((page) => page.id === "routing")?.layout).toBe(
      "full-page",
    );
    expect(features).toContain("module-custom-pages-full-page-v1");
    // The sidebar's Open in its own window › offers Matrix, Destinations, Salvos and (Ross) Names.
    const routerSection = manifest.pages?.find((page) => page.id === "routing")
      ?.sections[0];
    expect(routerSection).toMatchObject({
      type: "custom",
      windows: true,
      parts: [
        { view: "patch", title: "Matrix" },
        { view: "routes", title: "Destinations" },
        { view: "salvos", title: "Salvos" },
        // Every router has Names: renaming, or a Quartz's names to read.
        { view: "names", title: "Names" },
      ],
    });
    // Hubble passes a page only the commands its manifest declares.
    const commands = (routerSection as { commands: { id: string }[] }).commands.map(
      ({ id }) => id,
    );
    expect(commands).toEqual(
      expect.arrayContaining(["set-tab", "names", "rename-names", "level-names", "edit-level-names"]),
    );
    // Level names are saved with the workspace for a router that has levels.
    expect(manifest.documents?.some(({ id }) => id === "router-level-names")).toBe(
      type === "ross-ultrix-ogp" || type === "evertz-quartz",
    );
    // Every router keeps Hubble's salvos in the workspace, and its page reads, edits and recalls them.
    expect(manifest.documents?.map(({ id }) => id)).toContain("router-salvos");
    expect(commands).toEqual(
      expect.arrayContaining(["salvos", "edit-salvos", "recall-salvo"]),
    );
    // The connection settings screen shows the same saved Automatic Take as the Router page.
    expect(features).toContain("module-settings-pages-v1");
    expect(manifest.capabilities).toContain("service.page.routing-settings");
    const settingsPage = manifest.pages?.find(
      (page) => page.placement === "module-settings",
    );
    expect(settingsPage?.sections).toEqual([
      expect.objectContaining({
        type: "custom",
        id: "routing-settings",
        entry: "ui/settings.html",
      }),
    ]);
    expect(
      moduleCompatibility(manifest, {
        version: "2.4.0-beta.14",
        apiVersions: [1],
        features: features.filter(
          (item) => item !== "module-settings-pages-v1",
        ),
      }),
    ).toContain("module-settings-pages-v1");
    expect(manifest.matrix?.legacy).toMatchObject({
      adapter: type,
      connectionType: type,
      normalize: true,
    });
  },
);

it.each([
  ["aja-kumo", aja, undefined],
  ["blackmagic-videohub", blackmagic, undefined],
  ["evertz-quartz", evertz, undefined],
  ["ross-ultrix-ogp", ross, "ui/logo.svg"],
] as const)(
  "%s declares only its own Router sidebar icon",
  (type, source, icon) => {
    const files = ["module.mjs", "ui/index.html", "ui/settings.html"];
    const manifest = ModuleManifestSchema.parse({
      ...source,
      id: `hubble-${type}`,
      name: type,
      version: "1.1.3",
      entry: "module.mjs",
      files: icon ? [...files, icon] : files,
    });
    const features =
      "minimumVersion" in manifest.host
        ? (manifest.host.requiredFeatures ?? [])
        : [];
    const routing = manifest.pages?.find((page) => page.id === "routing");
    expect(routing?.icon).toBe(icon);
    expect(features.includes("module-page-icons-v1")).toBe(!!icon);
    if (icon)
      // A Hubble without the feature keeps the previous release.
      expect(
        moduleCompatibility(manifest, {
          version: "2.4.0-beta.14",
          apiVersions: [1],
          features: features.filter((item) => item !== "module-page-icons-v1"),
        }),
      ).toContain("module-page-icons-v1");
  },
);
