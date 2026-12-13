import { useEffect, useLayoutEffect, useRef } from "react";
import { mountSwitch, type MountedControl } from "@hubble/module-sdk/controls";

/**
 * Hubble's own On/Off switch (module-controls-v1). It reports the next value and the caller
 * shows it at once. Hubble draws it, with its hover, pressed, focus, disabled and
 * reduced-motion behaviour; this page draws no switch of its own.
 */
export function SettingSwitch({
  label,
  checked,
  disabled = false,
  disabledReason,
  onChange,
  tip,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  /** Why it cannot be flipped now, for the tooltip. */
  readonly disabledReason?: string;
  readonly onChange: (checked: boolean) => void;
  /** What the switch does, when its label cannot say it. Hubble shows it as a tooltip. */
  readonly tip?: string;
}) {
  const root = useRef<HTMLSpanElement | null>(null);
  const control = useRef<MountedControl | null>(null);
  const latest = useRef({ checked, disabled, disabledReason, onChange });
  useLayoutEffect(() => {
    latest.current = { checked, disabled, disabledReason, onChange };
    control.current?.refresh();
  });
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    let cancelled = false;
    void mountSwitch({
      root: element,
      label,
      layout: "inline",
      getState: () => ({
        checked: latest.current.checked,
        disabled: latest.current.disabled,
        ...(latest.current.disabled &&
        latest.current.disabledReason !== undefined
          ? { disabledReason: latest.current.disabledReason }
          : {}),
        onLabel: "On",
        offLabel: "Off",
      }),
      onCheckedChange: (next) => {
        // Shown at once, before the caller's own render catches up.
        latest.current = { ...latest.current, checked: next };
        latest.current.onChange(next);
      },
    }).then(
      (mounted) => {
        if (cancelled) mounted.dispose();
        else control.current = mounted;
      },
      (error: unknown) => {
        console.error(`${label} switch unavailable`, error);
      },
    );
    return () => {
      cancelled = true;
      control.current?.dispose();
      control.current = null;
    };
  }, [label]);
  return (
    <span
      ref={root}
      className="setting-switch"
      data-hubble-tip={disabled ? undefined : tip}
    />
  );
}
