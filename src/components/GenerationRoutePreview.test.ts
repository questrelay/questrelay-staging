import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { GuideStep } from "../core/types";
import { GenerationRoutePreview } from "./GenerationRoutePreview";

vi.mock("../state", () => ({
  useApp: () => ({ dataset: { zoneById: new Map([
    [1, { name: "Mulgore", map: { file: "mulgore.webp" } }],
    [2, { name: "Tanaris", map: { file: "tanaris.webp" } }],
  ]) } }),
}));

const route: GuideStep[] = Array.from({ length: 61 }, (_, i) => ({
  id: String(i + 1), title: "Action " + (i + 1), zone: i === 0 ? 1 : 2,
  zoneName: i === 0 ? "Mulgore" : "Tanaris", x: 40, y: 50, kind: "accept",
}));

describe("route generation preview", () => {
  it("opens a best route at the first action and its zone even when live progress is elsewhere", () => {
    const html = renderToStaticMarkup(createElement(GenerationRoutePreview, { bestSteps: route, partialSteps: route.slice(-12) }));
    expect(html).toContain('aria-label="Best route steps"');
    expect(html.match(/<strong>Action \d+<\/strong>/g)).toEqual(
      route.slice(0, 40).map(step => "<strong>" + step.title + "</strong>"),
    );
    expect(html).toContain('aria-label="Map of Mulgore"');
    expect(html).toContain('aria-current="step"');
    expect(html).toContain("1–40 of 61");
  });

  it("keeps the latest work visible before a first complete route arrives", () => {
    const html = renderToStaticMarkup(createElement(GenerationRoutePreview, { partialSteps: route }));
    expect(html).toContain('aria-label="Recent route steps"');
    expect(html).toContain('aria-label="Map of Tanaris"');
    expect(html.match(/<strong>Action \d+<\/strong>/g)).toEqual(
      route.slice(-24).reverse().map(step => "<strong>" + step.title + "</strong>"),
    );
  });
});
