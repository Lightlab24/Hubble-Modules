import { defineModuleManifest } from "@hubble/module-sdk/authoring";

export default defineModuleManifest({
  formatVersion: 1,
  apiVersion: 1,
  host: {
    minimumVersion: "2.1.0",
    requiredFeatures: [
      "module-pages-v1",
      "module-custom-pages-v1",
      "module-custom-pages-full-page-v1",
      "module-workspace-instances-v1",
      "module-controls-v1",
    ],
  },
  configVersion: 1,
  instanceScope: "workspace",
  capabilities: ["service.page.devices"],
  settings: [],
  actions: [],
  feedback: [],
  pages: [
    {
      id: "devices",
      label: "Device list",
      layout: "full-page",
      sections: [
        {
          type: "custom",
          id: "app",
          label: "Device list",
          entry: "ui/index.html",
          commands: [
            { id: "add", label: "Add device" },
            { id: "remove", label: "Remove device" },
            { id: "set-polling", label: "Turn polling on or off" },
          ],
        },
      ],
    },
  ],
});
