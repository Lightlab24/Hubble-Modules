import { useState } from "react";
import { ChevronDown, Server } from "lucide-react";
import { confirm } from "@hubble/module-sdk/controls";
import type { RouterOwnSalvo } from "../salvo-page.js";
import {
  salvoOnRouter,
  salvoRoutesKey,
  type Salvo,
  type SalvoDocument,
  type SalvoEdit,
} from "../salvos.js";
import { KitMenuButton } from "./router-kit-adapter.js";

/**
 * "Also on router" (the KUMO board's picker on the last line): keep a Hubble salvo in the router's
 * own salvo memory too. Only on a router whose protocol documents storing a salvo (Quartz). A
 * pick from the menu is the only thing that writes to the router: editing the salvo never does,
 * and "Not kept" only stops Hubble noting it. Storing over a router salvo asks first.
 */
export function AlsoOnRouter({
  compact = false,
  document,
  edit,
  onAnnounce,
  onFailure,
  own,
  routerName,
  salvo,
  store,
  unavailable,
}: {
  /** A narrow window: the icon alone, its words as its name and tip, so the last line stays one row. */
  readonly compact?: boolean;
  readonly document: SalvoDocument;
  readonly edit: (edits: readonly SalvoEdit[]) => boolean;
  readonly onAnnounce: (words: string) => void;
  readonly onFailure: (message: string) => void;
  /** The router's own salvos, by number: where a Hubble salvo can be stored. */
  readonly own: readonly RouterOwnSalvo[];
  readonly routerName: string;
  readonly salvo: Salvo;
  readonly store: (salvoId: string, routerSalvo: number) => Promise<string | null>;
  /** Why nothing can be stored now (the router isn't connected), or null. */
  readonly unavailable: string | null;
}): React.JSX.Element {
  const [storing, setStoring] = useState<number | null>(null);
  const kept = salvoOnRouter(document, salvo.id);
  const changed = kept !== undefined && kept.routes !== salvoRoutesKey(salvo);
  const empty = salvo.rows.every(({ destination, routes }) => destination === null || routes.length === 0);
  const byNumber = new Map(
    (document.onRouter ?? []).flatMap((item) => {
      const holder = document.salvos.find(({ id }) => id === item.salvoId);
      return holder === undefined ? [] : [[item.routerSalvo, holder] as const];
    }),
  );

  const storeAs = async (number: number): Promise<void> => {
    if (storing !== null) return;
    const name = salvo.name;
    // Putting the same salvo back where it is kept replaces only its own older copy.
    if (kept?.routerSalvo !== number) {
      const holder = byNumber.get(number);
      const yes = await confirm({
        title: `Store ${name} as router salvo ${String(number)}?`,
        message:
          holder !== undefined
            ? `${routerName}'s salvo ${String(number)} holds ${holder.name} now. ${name} replaces it on the router; ${holder.name} stays in Hubble.`
            : `Whatever ${routerName} keeps as salvo ${String(number)} is replaced, including a salvo set up on the router itself.`,
        confirmLabel: "Store on router",
        danger: true,
      });
      if (!yes) return;
    }
    setStoring(number);
    const failure = await store(salvo.id, number);
    setStoring(null);
    // One message for a refusal, with the router's reason; the Hubble salvo is as it was.
    if (failure !== null) onFailure(failure);
    else onAnnounce(`${name} stored as router salvo ${String(number)} on ${routerName}`);
  };

  const words =
    storing !== null
      ? `Storing as salvo ${String(storing)}…`
      : kept === undefined
        ? "Not kept"
        : `Salvo ${String(kept.routerSalvo)}${changed ? " · older" : ""}`;
  const why =
    unavailable ?? (empty ? "This salvo has no routes yet" : null);
  return (
    <span className="router-also-on-router" data-tour-target="also-on-router">
      <KitMenuButton
        label={compact ? `Also on router: ${words}` : "Also on router"}
        keyName="salvo-also-on-router"
        iconOnly={compact}
        disabled={storing !== null}
        groupLabels={{ router: `Store on ${routerName} as` }}
        items={() => [
          ...(kept === undefined
            ? []
            : [
                {
                  id: "again",
                  label: `Store again as salvo ${String(kept.routerSalvo)}`,
                  group: "keep",
                  note: changed ? "The router's copy is older" : "The router's copy is up to date",
                  ...(why === null ? {} : { disabledReason: why }),
                  onSelect: () => void storeAs(kept.routerSalvo),
                },
                {
                  id: "forget",
                  label: "Not kept",
                  group: "keep",
                  note: `Router salvo ${String(kept.routerSalvo)} stays as stored`,
                  onSelect: () => {
                    if (edit([{ type: "forget-on-router", salvoId: salvo.id }]))
                      onAnnounce(`${salvo.name} is no longer kept on ${routerName}`);
                  },
                },
              ]),
          ...own.map(({ number }) => {
            const holder = byNumber.get(number);
            return {
              id: `salvo-${String(number)}`,
              label: `Salvo ${String(number)}`,
              group: "router",
              ...(holder === undefined
                ? {}
                : { note: holder.id === salvo.id ? (changed ? "This salvo · older" : "This salvo") : holder.name }),
              ...(why === null ? {} : { disabledReason: why }),
              onSelect: () => void storeAs(number),
            };
          }),
        ]}
      >
        {compact ? (
          <Server aria-hidden="true" size={15} strokeWidth={1.8} />
        ) : (
          <>
            <span>Also on router: {words}</span>
            <ChevronDown aria-hidden="true" size={13} strokeWidth={1.8} />
          </>
        )}
      </KitMenuButton>
    </span>
  );
}
