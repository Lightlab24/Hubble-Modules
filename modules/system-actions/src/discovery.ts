import { createHash } from "node:crypto";
import { KeyboardBridgeResponseSchema } from "@hubble/module-contracts/keyboard";
import type {
  ModuleChoice,
  ModuleChoiceQuery,
  ModuleChoicePage,
  ModuleHostServices,
} from "@hubble/module-sdk";

const NEEDS_PERMISSION =
  "Hubble needs Accessibility permission on the service Mac. Allow it in System Settings, then open this list again.";
const NO_ANSWER =
  "Hubble on the service Mac did not answer. Check it is running, then open this list again.";
const LIST_CHANGED = "The list changed. Close this list and open it again.";
const TOO_MANY_MENUS =
  "This app has too many menu commands to list. Type the command as File > Open.";

/** Why a native answer cannot be used, in the operator's words. */
function unavailable(response: {
  available: boolean;
  permissionGranted: boolean;
  errorCode?: string | null | undefined;
}): string {
  return !response.permissionGranted ||
    response.errorCode === "keyboard_permission_required"
    ? NEEDS_PERMISSION
    : NO_ANSWER;
}

/** How long an unfiltered list is searched before it is read again. */
const LIST_AGE_MS = 5000;

/** Application filtering and menu interpretation are package policy, not host UI rules. */
export function systemDiscovery(services: ModuleHostServices) {
  // The unfiltered list by what it is a list of. Typing in the search box filters this,
  // so a keystroke does not ask the service Mac again.
  const lists = new Map<string, { readAt: number; choices: ModuleChoice[] }>();
  // What each open list was last shown, for Load more.
  const catalogs = new Map<
    string,
    { revision: string; choices: ModuleChoice[] }
  >();
  return async (
    query: ModuleChoiceQuery,
    { signal }: { signal: AbortSignal },
  ): Promise<ModuleChoicePage> => {
    signal?.throwIfAborted();
    const bundle = String(query.draft.applicationBundleId ?? "");
    const includeInstalled =
      query.provider === "installed-applications" ||
      query.draft.actionType === "open-application";
    const listKey = JSON.stringify([query.provider, bundle, includeInstalled]);
    const key = JSON.stringify([listKey, query.search]);
    let catalog = catalogs.get(key);
    if (!query.cursor) {
      let choices: ModuleChoice[];
      const cached = lists.get(listKey);
      if (cached && Date.now() - cached.readAt < LIST_AGE_MS)
        choices = cached.choices;
      else if (
        query.provider === "applications" ||
        query.provider === "installed-applications"
      ) {
        const response = KeyboardBridgeResponseSchema.parse(
          await services.request(
            "keyboard",
            1,
            { operation: "list-applications" },
            signal,
          ),
        );
        if (!response.available) throw new Error(unavailable(response));
        const apps = [
          ...response.applications,
          ...(includeInstalled ? (response.installedApplications ?? []) : []),
        ];
        choices = [
          ...new Map(
            apps.map((app) => [
              app.bundleId,
              {
                id: app.bundleId,
                label: app.name.slice(0, 160),
                group: app.pid
                  ? "Running applications"
                  : "Installed applications",
              },
            ]),
          ).values(),
        ].filter((item) => item.id.length <= 160);
      } else if (query.provider === "menu-commands") {
        choices = [];
        // Nothing chosen yet is not "nothing matches": say what to do first.
        if (!bundle) throw new Error("Choose an application first.");
        {
          const seen = new Set<string>();
          let cursor: string | undefined;
          // Native snapshots are bounded to 8,000 items. Never silently present an incomplete catalog.
          for (let page = 0; page < 16; page++) {
            signal?.throwIfAborted();
            const response = KeyboardBridgeResponseSchema.parse(
              await services.request(
                "keyboard",
                1,
                {
                  operation: "list-menu-commands",
                  bundleId: bundle,
                  ...(cursor ? { cursor } : {}),
                },
                signal,
              ),
            );
            if (!response.available || response.errorCode)
              throw new Error(
                !response.available ||
                  response.errorCode === "keyboard_permission_required"
                  ? unavailable(response)
                  : "This app's menu commands could not be read. Check that it is running, then open this list again.",
              );
            for (const command of response.menuCommands ?? []) {
              if (!command.enabled) continue;
              const source = JSON.stringify(command.path);
              if (source.length > 4096) continue;
              const id = createHash("sha256").update(source).digest("hex");
              if (seen.has(id)) continue;
              seen.add(id);
              choices.push({
                id,
                label: command.path
                  .map((part) => part.title)
                  .join(" > ")
                  .slice(0, 160),
                values: { menuPath: source },
              });
            }
            if (!response.menuCommandsNextCursor) {
              if (response.menuCommandsTruncated)
                throw new Error(TOO_MANY_MENUS);
              break;
            }
            if (cursor === response.menuCommandsNextCursor || page === 15)
              throw new Error(TOO_MANY_MENUS);
            cursor = response.menuCommandsNextCursor;
          }
        }
        // An app that is not running has no menus to read: that is not a search with no match.
        if (!choices.length)
          throw new Error(
            "This app has no menu commands to list. Check that it is running, then open this list again.",
          );
      } else
        throw new Error(
          "This list is not one System Actions provides. Update Hubble or the System Actions module.",
        );
      if (choices !== cached?.choices) {
        lists.set(listKey, { readAt: Date.now(), choices });
        while (lists.size > 16) lists.delete(lists.keys().next().value!);
      }
      const search = query.search.toLocaleLowerCase();
      choices = choices.filter((item) =>
        `${item.label} ${item.id}`.toLocaleLowerCase().includes(search),
      );
      const revision = createHash("sha256")
        .update(JSON.stringify(choices))
        .digest("hex");
      catalog = { revision, choices };
      catalogs.delete(key);
      catalogs.set(key, catalog);
      while (catalogs.size > 16) catalogs.delete(catalogs.keys().next().value!);
    }
    if (
      !catalog ||
      (query.cursor && query.catalogRevision !== catalog.revision)
    )
      throw new Error(LIST_CHANGED);
    const offset = query.cursor === null ? 0 : Number(query.cursor);
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > catalog.choices.length
    )
      throw new Error(LIST_CHANGED);
    const limit = Math.min(query.limit, 25);
    const choices = catalog.choices.slice(offset, offset + limit);
    const next = offset + choices.length;
    return {
      choices,
      revision: catalog.revision,
      nextCursor: next < catalog.choices.length ? String(next) : null,
    };
  };
}
