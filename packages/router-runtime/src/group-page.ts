import { z } from "zod";
import type { RouterGroupController } from "./group-controller.js";

export const GroupEditSchema = z.discriminatedUnion("operation", [
  z.strictObject({
    operation: z.literal("add"),
    contextId: z.uuid(),
    id: z.uuid(),
    name: z.string().max(256),
    /** Where the group goes, for putting a deleted group back in its place. The end when absent. */
    index: z.number().int().min(0).optional(),
    /** A deleted group's own Automatic Take, put back with it. Its context's when absent. */
    automaticTake: z.boolean().optional(),
  }),
  z.strictObject({
    operation: z.literal("rename"),
    contextId: z.uuid(),
    id: z.uuid(),
    name: z.string().max(256),
  }),
  z.strictObject({
    operation: z.literal("delete"),
    contextId: z.uuid(),
    id: z.uuid(),
  }),
  z.strictObject({
    operation: z.literal("automatic-take"),
    contextId: z.uuid(),
    enabled: z.boolean(),
  }),
  /** One group's own Automatic Take: its SRC keys route at once, or wait for its Take key. */
  z.strictObject({
    operation: z.literal("group-automatic-take"),
    contextId: z.uuid(),
    id: z.uuid(),
    enabled: z.boolean(),
  }),
]);
export type GroupEdit = z.infer<typeof GroupEditSchema>;
export const GroupPageSchema = z.object({
  contexts: z.array(z.object({ contextId: z.uuid(), name: z.string() })),
  contextId: z.uuid().nullable(),
  automaticTake: z.boolean(),
  groups: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      /** The group's Automatic Take: its own, or its context's when it has none of its own. */
      automaticTake: z.boolean(),
    }),
  ),
});
export type GroupPage = z.infer<typeof GroupPageSchema>;
export function groupPage(
  controller: RouterGroupController,
  contextId: string | null,
): GroupPage {
  const snapshot = controller.snapshot();
  const selected =
    snapshot.contexts.find((item) => item.reference.contextId === contextId) ??
    (contextId === null ? snapshot.contexts[0] : undefined);
  return {
    contexts: snapshot.contexts.map((item) => ({
      contextId: item.reference.contextId,
      name: item.name,
    })),
    contextId: selected?.reference.contextId ?? null,
    automaticTake: selected?.settings.automaticTake ?? true,
    groups:
      selected?.settings.groups.map((item) => ({
        id: item.id,
        name: item.name,
        automaticTake: item.automaticTake ?? selected.settings.automaticTake,
      })) ?? [],
  };
}

export async function editRouterGroups(
  controller: RouterGroupController,
  raw: unknown,
  signal: AbortSignal,
) {
  const input = GroupEditSchema.parse(raw);
  await controller.edit(
    input.contextId,
    (settings) => {
      switch (input.operation) {
        case "add": {
          // Undo of a delete that another window already undid: the group is back, once.
          if (settings.groups.some((item) => item.id === input.id))
            return settings;
          const groups = [...settings.groups];
          groups.splice(
            Math.min(input.index ?? groups.length, groups.length),
            0,
            {
              id: input.id,
              name: input.name,
              ...(input.automaticTake === undefined
                ? {}
                : { automaticTake: input.automaticTake }),
            },
          );
          return { ...settings, groups };
        }
        case "rename":
          if (!settings.groups.some((item) => item.id === input.id))
            throw new Error("Routing group no longer exists");
          return {
            ...settings,
            groups: settings.groups.map((item) =>
              item.id === input.id ? { ...item, name: input.name } : item,
            ),
          };
        case "delete": {
          const removed = settings.groups.find((item) => item.id === input.id);
          if (!removed) throw new Error("Routing group no longer exists");
          const groups = settings.groups.filter((item) => item.id !== input.id);
          // The last group's keys go back to the context's own Automatic Take: they keep the
          // group's, so they route as they did a moment ago.
          return {
            ...settings,
            groups,
            ...(groups.length === 0 && removed.automaticTake !== undefined
              ? { automaticTake: removed.automaticTake }
              : {}),
          };
        }
        case "automatic-take":
          return { ...settings, automaticTake: input.enabled };
        case "group-automatic-take":
          if (!settings.groups.some((item) => item.id === input.id))
            throw new Error("Routing group no longer exists");
          return {
            ...settings,
            groups: settings.groups.map((item) =>
              item.id === input.id
                ? { ...item, automaticTake: input.enabled }
                : item,
            ),
          };
      }
    },
    signal,
  );
  return groupPage(controller, input.contextId);
}
