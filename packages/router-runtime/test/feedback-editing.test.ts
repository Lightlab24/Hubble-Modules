import { expect, it } from "vitest";
import {
  moduleMatrixMatches,
  resolveModuleMatrixField,
} from "@hubble/module-sdk";
import { routerMatrix } from "../src/matrix.js";
import { matrix as ccc } from "../../../modules/ccc/src/matrix.js";
import { matrix as rcp } from "../../../modules/cyanview-rcp/src/matrix.js";
import { matrix as dit } from "../../../modules/dit-browse/src/matrix.js";
import { matrix as encode } from "../../../modules/lightencode/src/matrix.js";
import { matrix as tsl } from "../../../modules/tsl/src/matrix.js";

const cases = [
  ...(
    [
      "ross-ultrix-ogp",
      "evertz-quartz",
      "blackmagic-videohub",
      "aja-kumo",
    ] as const
  ).flatMap((type) =>
    [
      "select-source",
      "select-destination",
      "toggle-group-enabled",
      "route",
      "take",
    ].map((actionType) => ({
      name: `${type} ${actionType}`,
      matrix: routerMatrix(type),
      actionType,
    })),
  ),
  { name: "CCC", matrix: ccc, actionType: "toggle-camera-enabled" },
  { name: "RCP", matrix: rcp, actionType: "select-camera" },
  ...["focus-camera", "toggle-grid-lock"].map((actionType) => ({
    name: `DIT ${actionType}`,
    matrix: dit,
    actionType,
  })),
  { name: "Light Encode", matrix: encode, actionType: "record-toggle-all" },
  // TSL Tally 1.7.0: the Feedback colour cell edits Red tally, Green tally and Following.
  { name: "TSL Tally Feedback", matrix: tsl, actionType: "tally-feedback" },
  { name: "TSL Button Tally", matrix: tsl, actionType: "button-tally-toggle" },
];

it.each(cases)(
  "$name keeps feedback colors editable with feedback and the action off",
  ({ matrix, actionType }) => {
    const values = {
      actionType,
      enabled: false,
      feedback: false,
      drivesTally: false,
      actionValue: "1,2",
      feedbackColor: "#123456 | #654321",
    };
    const field = resolveModuleMatrixField(
      matrix.fields.find((item) => item.id === "feedbackColor")!,
      values,
    );
    expect(field.type).toBe("color");
    expect(moduleMatrixMatches(field.enabledWhen, values)).toBe(true);
  },
);

// From TSL Tally 1.7.0 a row's colours and glow are not options of its Action cell any more:
// Tally Feedback rows have Red tally and Green tally, control rows Following, all set in the key's
// Feedback column, so they stay editable whatever the row's own state. From 1.9.0 a Button Tally
// row also has Tally only, its middle position, where keys light and nothing is pressed.
it("TSL lights Tally Feedback rows by Red and Green tally and control rows by Following", () => {
  const choice = tsl.fields
    .find((field) => field.id === "actionType")!
    .choiceEditor!.choices.find((item) => item.value === "tally-feedback")!;
  expect(choice.parameters).toEqual([]);
  const triggers = (actionType: string) =>
    (tsl.triggers ?? [])
      .filter((trigger) => moduleMatrixMatches(trigger.when, { actionType }))
      .map((trigger) => trigger.id);
  expect(triggers("tally-feedback")).toEqual(["red", "green"]);
  expect(triggers("button-tally")).toEqual(["following", "tally-only"]);
  expect(triggers("button-tally-follow")).toEqual(["following", "tally-only"]);
  expect(triggers("tally-switch-toggle")).toEqual(["following"]);
  expect(triggers("")).toEqual([]);
});

it("still hides feedback colors for actions that do not use feedback", () => {
  for (const [matrix, actionType] of [
    [ccc, "set-camera-label"],
    [rcp, "record-camera"],
    [dit, "show-grid"],
    [routerMatrix("aja-kumo"), "refresh-names"],
  ] as const) {
    const field = matrix.fields.find((item) => item.id === "feedbackColor")!;
    expect(
      moduleMatrixMatches(field.enabledWhen, {
        actionType,
        feedback: true,
        drivesTally: true,
      }),
    ).toBe(false);
  }
});
