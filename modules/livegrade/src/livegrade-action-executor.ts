import type { LiveGradeSelectSlotActionDefinition } from "./config.js";
import { liveGradeApplicationLabel } from "./matrix.js";

import type {
  ActionExecutionContext,
  AdapterActionResult,
  TypedActionExecutor,
} from "@hubble/module-contracts/execution";
import {
  LiveGradeConnectionError,
  type LiveGradeConnectionManagerContract,
} from "./livegrade-connection-manager.js";

export class LiveGradeActionExecutor implements TypedActionExecutor<LiveGradeSelectSlotActionDefinition> {
  constructor(
    private readonly connections: LiveGradeConnectionManagerContract,
  ) {}

  async execute(
    action: LiveGradeSelectSlotActionDefinition,
    context: ActionExecutionContext,
  ): Promise<AdapterActionResult> {
    if (context.signal.aborted) {
      return failure("action_exception", "The press was cancelled before LiveGrade was asked.");
    }
    try {
      await this.connections.selectSlot(action.connectionId, {
        ...(action.application === undefined
          ? {}
          : { application: action.application }),
        position: action.sequence,
        query: action.slotId,
        signal: context.signal,
      });
      return { outcome: "success" };
    } catch (error) {
      return mapLiveGradeError(error, action);
    }
  }
}

function mapLiveGradeError(
  error: unknown,
  action: LiveGradeSelectSlotActionDefinition,
): AdapterActionResult {
  const label = liveGradeApplicationLabel(action.application);
  // What the row asked for, as the operator typed it: the slot text, or the menu position.
  const asked = action.slotId.trim()
    ? `"${action.slotId.trim().slice(0, 60)}"`
    : `position ${String(action.sequence)}`;
  if (!(error instanceof LiveGradeConnectionError)) {
    return failure(
      "livegrade_protocol_error",
      `${label} did not finish the slot command. Press again; if it repeats, restart ${label}.`,
    );
  }
  switch (error.code) {
    case "livegrade_not_running":
      return failure("livegrade_not_running", `${label} is not running. Open it.`);
    case "livegrade_application_ambiguous":
      return failure(
        "livegrade_unconfigured",
        `More than one copy of ${label} is running. Quit all but one.`,
      );
    case "accessibility_permission_required":
      return failure(
        "livegrade_permission_required",
        "Hubble needs Accessibility access. Allow it in System Settings > Privacy & Security > Accessibility.",
      );
    case "livegrade_menu_unavailable":
    case "livegrade_slots_unavailable":
      return failure(
        "livegrade_menu_unavailable",
        `${label} has no slot menu right now. Open a project in it, then press again.`,
      );
    case "livegrade_slot_invalid":
      return failure(
        "livegrade_slot_unavailable",
        `${asked} is not a slot name ${label} can use. Check the row's Slot / Query.`,
      );
    case "livegrade_slot_not_found":
      return failure(
        "livegrade_slot_unavailable",
        `No slot ${asked} in ${label}. Check the row's Slot / Query.`,
      );
    case "livegrade_slot_ambiguous":
      return failure(
        "livegrade_slot_unavailable",
        `${asked} matches more than one slot in ${label}. Type the full name or the menu position.`,
      );
    case "livegrade_slot_mismatch":
      return failure(
        "livegrade_slot_unavailable",
        `${label} changed its slots. Press again.`,
      );
    case "livegrade_focus_violation":
      return failure(
        "livegrade_focus_violation",
        `${label} came to the front, so Hubble stopped. Press again.`,
      );
    case "livegrade_timeout":
      return failure(
        "livegrade_timeout",
        `${label} did not answer in time. Press again, or raise Request timeout.`,
      );
    case "livegrade_unconfigured":
      return failure(
        "livegrade_unconfigured",
        "LiveGrade is not connected. Open Module Connections.",
      );
    default:
      return failure(
        "livegrade_protocol_error",
        `${label} did not take the slot command. Press again.`,
      );
  }
}

function failure(
  errorCode: Extract<AdapterActionResult, { outcome: "failure" }>["errorCode"],
  errorMessage: string,
): AdapterActionResult {
  return { outcome: "failure", errorCode, errorMessage };
}
