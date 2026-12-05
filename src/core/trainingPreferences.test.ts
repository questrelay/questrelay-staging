import { expect, it } from "vitest";
import type { CharacterProfile, GuideStep, PlanPreferences } from "./types";
import { trainingCoverage, validProfessionProgress, validTrainingPreferences } from "./trainingPreferences";

it("accepts existing guides and bounded distinct skill targets", () => {
  expect(validTrainingPreferences({})).toBe(true);
  expect(validTrainingPreferences({ routineClassTraining: true, professionTargets: [{ id: 393, target: 300 }] })).toBe(true);
  for (const goals of [[{ id: 393, target: 301 }], [{ id: 393, target: 1 }, { id: 393, target: 75 }], ["300"]]) {
    expect(validTrainingPreferences({ professionTargets: goals })).toBe(false);
  }
});

it("distinguishes trained rank from base skill when interpreting a guide step", () => {
  expect(validProfessionProgress({ id: 393, cap: 150 })).toBe(true);
  expect(validProfessionProgress({ id: 393, skill: 125 })).toBe(true);
  expect(validProfessionProgress({ id: 393, skill: 0 })).toBe(false);
  expect(validProfessionProgress({ id: 393 })).toBe(false);
});

it("counts learning Apprentice as one base skill point and never treats a cap as earned skill", () => {
  const prefs = {professionTargets: [{id: 164, target: 150}]} as PlanPreferences;
  const initial = {} as CharacterProfile;
  const steps = [{professionProgress: {id: 164, cap: 75}}] as GuideStep[];
  expect(trainingCoverage(prefs, initial, steps)[0].planned).toBe(1);
  expect(trainingCoverage(prefs, initial, [...steps, {professionProgress: {id: 164, skill: 50}},
    {professionProgress: {id: 164, cap: 150}}] as GuideStep[])[0].planned).toBe(50);
});
