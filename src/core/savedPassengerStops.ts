import services from "./savedPassengerStops.json";
import type { GuideStep, Location } from "./types";

type Terminal = typeof services[number]["a"];
const directions = services.flatMap(service => [
  { kind: service.kind, start: service.a, end: service.b, via: undefined },
  { kind: service.kind, start: service.b, end: service.a, via: service.returnVia },
]);

function at(point: Pick<GuideStep, "zone" | "x" | "y" | "z"> | undefined, pin: Location) {
  return point?.zone === pin.zone && point.x === pin.x && point.y === pin.y &&
    (point.z == null || pin.z == null || point.z === pin.z);
}

function generatedDetail(step: GuideStep, start: Terminal, end: Terminal, via?: string) {
  const parts = typeof step.detail === "string" ? step.detail.split(" · ") : [];
  const detail: string[] = [];
  if (parts[0]?.startsWith("Walk to ")) {
    if (parts.shift() !== `Walk to ${start.oldName} in ${step.zoneName} (${step.x!.toFixed(1)}, ${step.y!.toFixed(1)})`) return;
    detail.push(`Walk to ${start.name} in ${start.zoneName} (${start.pin.x.toFixed(1)}, ${start.pin.y.toFixed(1)})`);
  }
  if (step.detail != null && parts.shift() !== `From ${start.oldName}`) return;
  detail.push(`From ${start.name}`);
  if (parts.length && /^about [\d.]+ min$/.test(parts[0])) {
    const time = parts.shift()!;
    if (!via) detail.push(time);
  }
  if (via) detail.push(`Stay aboard at ${via}. Regenerate this guide for updated travel times.`);
  if (parts.length === 1 && parts[0].startsWith(`Walk from ${end.oldName} to `) && / \([\d.]+, [\d.]+\)$/.test(parts[0])) {
    detail.push(parts.shift()!.replace(`Walk from ${end.oldName} to `, `Walk from ${end.name} to `));
  }
  if (!parts.length) return detail.join(" · ");
}

export function repairSavedPassengerStops(steps: GuideStep[]): GuideStep[] {
  let fixed: GuideStep[] | undefined;
  for (let i = 0; i < steps.length; i++) {
    const step = (fixed ?? steps)[i];
    if (step.kind !== "transport" || !step.arrival || step.manualTransfer) continue;
    const route = directions.find(d => step.title === `Take the ${d.kind} to ${d.end.oldName}` &&
      d.start.oldPins.some(p => at(step, p)) && d.end.oldPins.some(p => at(step.arrival, p)));
    if (!route) continue;
    const { start, end, kind, via } = route;
    const detail = generatedDetail(step, start, end, via);
    if (!detail) continue;

    fixed ??= steps.slice();
    const before = fixed[i - 1], after = fixed[i + 1];
    let walkFrom = step.walkFrom;
    if (before?.kind === "travel" && before.title === `Walk to ${start.oldName}` &&
        start.oldPins.some(p => at(before, p) && (!before.arrival || at(before.arrival, p)) &&
          (!before.journeyDestination || at(before.journeyDestination, p)))) {
      fixed[i - 1] = { ...before, ...start.pin, zoneName: start.zoneName, title: `Walk to ${start.name}`,
        arrival: start.pin, journeyDestination: before.journeyDestination && start.pin, walkPath: undefined, arrivalPath: undefined };
      walkFrom = start.pin;
    } else if (before?.arrival && !walkFrom && start.oldPins.some(p => at(before.arrival, p))) {
      // This may be a real flight to the old taxi master. Keep its landing and
      // walk from there to the dock instead of moving the flight.
      walkFrom = before.arrival;
    }
    fixed[i] = { ...step, ...start.pin, zoneName: start.zoneName, arrival: { ...end.pin, mapID: end.mapID },
      title: `Take the ${kind} to ${end.name}${via ? " via " + via : ""}`, detail,
      walkFrom, walkPath: undefined, arrivalPath: undefined };
    if (after && !after.manualTransfer && Number.isFinite(after.x) && Number.isFinite(after.y) &&
        (end.oldPins.some(p => at(after.walkFrom, p)) || (!after.walkFrom && !step.journeyDestination))) {
      fixed[i + 1] = { ...after, walkFrom: end.pin, walkPath: undefined,
        ...(after.kind === "travel" && after.detail === `From ${end.oldName}` && { detail: `From ${end.name}` }) };
    }
  }
  return fixed ?? steps;
}
