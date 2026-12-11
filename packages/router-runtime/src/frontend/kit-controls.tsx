import { useEffect, useLayoutEffect, useRef } from "react";
import {
  confirm,
  mountSegmented,
  mountStepper,
  type MountedControl,
} from "@hubble/module-sdk/controls";
import {
  mountMenu,
  type MenuItem,
  type MountedMenu,
} from "@hubble/module-sdk/page-kit";

/**
 * Hubble's pieces that have behaviour of their own, held in React. Each mounts once into an
 * empty element of this page and reads the latest props when it is refreshed: Hubble draws the
 * control, its states and its motion.
 */

/** Two or three choices side by side, one picked: Patch | Spreadsheet, All | In salvo. */
export function KitSegmented<T extends string>({
  label,
  onChange,
  options,
  value,
}: {
  readonly label: string;
  readonly onChange: (value: T) => void;
  readonly options: readonly { readonly id: T; readonly label: string }[];
  readonly value: T;
}): React.JSX.Element {
  const root = useRef<HTMLSpanElement | null>(null);
  const control = useRef<MountedControl | null>(null);
  const latest = useRef({ onChange, options, value });
  useLayoutEffect(() => {
    latest.current = { onChange, options, value };
    control.current?.refresh();
  });
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    let cancelled = false;
    void mountSegmented({
      root: element,
      label,
      layout: "inline",
      getState: () => ({
        value: latest.current.value,
        options: latest.current.options.map((option) => ({
          value: option.id,
          label: option.label,
        })),
      }),
      onValueChange: (next) => {
        if (next === latest.current.value) return;
        // Shown at once, before the caller's own render catches up.
        latest.current = { ...latest.current, value: next as T };
        latest.current.onChange(next as T);
      },
    }).then(
      (mounted) => {
        if (cancelled) mounted.dispose();
        else control.current = mounted;
      },
      (error: unknown) => {
        console.error(`${label} choice unavailable`, error);
      },
    );
    return () => {
      cancelled = true;
      control.current?.dispose();
      control.current = null;
    };
  }, [label]);
  return <span ref={root} className="router-kit-control" />;
}

/** A whole number with − and + beside it. */
export function KitStepper({
  label,
  max,
  min,
  onChange,
  value,
}: {
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly onChange: (value: number) => void;
  readonly value: number;
}): React.JSX.Element {
  const root = useRef<HTMLSpanElement | null>(null);
  const control = useRef<MountedControl | null>(null);
  const latest = useRef({ max, min, onChange, value });
  useLayoutEffect(() => {
    latest.current = { max, min, onChange, value };
    control.current?.refresh();
  });
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    let cancelled = false;
    void mountStepper({
      root: element,
      label,
      getState: () => ({
        value: latest.current.value,
        min: latest.current.min,
        max: latest.current.max,
        step: 1,
      }),
      onValueChange: (next) => {
        latest.current = { ...latest.current, value: next };
        latest.current.onChange(next);
      },
    }).then(
      (mounted) => {
        if (cancelled) mounted.dispose();
        else control.current = mounted;
      },
      (error: unknown) => {
        console.error(`${label} stepper unavailable`, error);
      },
    );
    return () => {
      cancelled = true;
      control.current?.dispose();
      control.current = null;
    };
  }, [label]);
  return <span ref={root} className="router-kit-control" />;
}

/**
 * Hubble's menu on a button of this page. `items` is read each time the menu opens and after
 * a tick box changes, so it always shows the latest state.
 */
export function useKitMenu(
  anchor: React.RefObject<HTMLElement | null>,
  items: () => readonly MenuItem[],
  label: string,
): void {
  const latest = useRef(items);
  const menu = useRef<MountedMenu | null>(null);
  useLayoutEffect(() => {
    latest.current = items;
    if (menu.current?.isOpen() === true) menu.current.update();
  });
  useEffect(() => {
    const element = anchor.current;
    if (element === null) return;
    const mounted = mountMenu({
      anchor: element,
      label,
      items: () => latest.current(),
    });
    menu.current = mounted;
    return () => {
      menu.current = null;
      mounted.dispose();
    };
  }, [anchor, label]);
}

export interface Question {
  readonly title: string;
  readonly message?: string;
  readonly confirmLabel: string;
  readonly danger?: boolean;
}

/**
 * Asks in Hubble's own dialog while `question` is set, and reports the answer once. A question
 * that is withdrawn before it is answered reports nothing.
 */
export function useQuestion(
  question: Question | null,
  onAnswer: (yes: boolean) => void,
): void {
  const latest = useRef(onAnswer);
  const asked = useRef<string | null>(null);
  useLayoutEffect(() => {
    latest.current = onAnswer;
  });
  const key = question === null ? null : JSON.stringify(question);
  useEffect(() => {
    asked.current = key;
    if (question === null || key === null) return;
    void confirm({
      title: question.title,
      ...(question.message === undefined ? {} : { message: question.message }),
      confirmLabel: question.confirmLabel,
      ...(question.danger === true ? { danger: true } : {}),
    }).then(
      (yes) => {
        if (asked.current === key) latest.current(yes);
      },
      (error: unknown) => {
        console.error(question.title, error);
        if (asked.current === key) latest.current(false);
      },
    );
    // The question's words are its identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
