import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { CharacterProfile, GuideStep, Zone } from "../core/types";
import { panMapViewport, zoomMapViewport, type MapViewport } from "../core/mapViewport";
import { useApp } from "../state";
import { Segmented } from "./ui";
import { Map as MapIcon, Minus, Plus, RotateCcw } from "lucide-react";

const MAP_ROOT = `${import.meta.env.BASE_URL}data/forever/maps`;

/**
 * Wheel/drag navigation for an SVG map, in the same spirit as the WoW world map:
 * the cursor is the zoom focus, and dragging pans while zoomed in.
 */
function useMapViewport(baseW: number, baseH: number) {
  const [view, setView] = useState<MapViewport>({ x: 0, y: 0, w: baseW, h: baseH });
  const [dragging, setDragging] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    rectW: number;
    rectH: number;
    view: MapViewport;
    moved: boolean;
  } | null>(null);
  const dragged = useRef(false);

  const reset = useCallback(() => setView({ x: 0, y: 0, w: baseW, h: baseH }), [baseW, baseH]);
  const reveal = useCallback((x: number, y: number) => {
    setView(current => {
      if (x >= current.x && x <= current.x + current.w && y >= current.y && y <= current.y + current.h) return current;
      return {
        ...current,
        x: Math.max(0, Math.min(baseW - current.w, x - current.w / 2)),
        y: Math.max(0, Math.min(baseH - current.h, y - current.h / 2)),
      };
    });
  }, [baseW, baseH]);

  const zoomAt = useCallback(
    (factor: number, px = 0.5, py = 0.5) => {
      setView((current) => zoomMapViewport(current, baseW, baseH, factor, px, py));
    },
    [baseW, baseH],
  );

  useEffect(() => {
    reset();
  }, [reset]);

  useEffect(() => {
    const element = svgRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      zoomAt(
        Math.exp(-event.deltaY * 0.0015),
        (event.clientX - rect.left) / rect.width,
        (event.clientY - rect.top) / rect.height,
      );
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // A native image or text drag cancels the pointer stream mid-pan.
    event.preventDefault();
    dragged.current = false;
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      rectW: rect.width,
      rectH: rect.height,
      view,
      moved: false,
    };
    setDragging(true);
    // Capture on the hit shape so a stationary click still selects its zone.
    if (event.target instanceof Element) event.target.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (!current.moved && Math.abs(dx) + Math.abs(dy) > 3) current.moved = true;
    if (!current.moved) return;
    setView(panMapViewport(current.view, baseW, baseH, dx, dy, current.rectW, current.rectH));
  };

  const finishPointer = (event: ReactPointerEvent<SVGSVGElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    // The browser releases pointer capture after pointerup or pointercancel.
    dragged.current = current.moved;
  };

  const onDoubleClick = (event: ReactMouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    zoomAt(
      event.shiftKey ? 1 / 1.8 : 1.8,
      (event.clientX - rect.left) / rect.width,
      (event.clientY - rect.top) / rect.height,
    );
  };

  /** A drag must not also select the zone underneath the pointer. */
  const consumeClick = () => dragged.current;

  return {
    view,
    svgRef,
    // Keep the SVG's hit area exactly on the artwork. Wheel zoom and drag
    // can then use its bounding rectangle even in a tall or wide map panel.
    canvasStyle: { width: `min(100cqw, ${100 * baseW / baseH}cqh)` },
    dragging,
    zoomed: view.w < baseW - 0.5,
    percent: Math.round((baseW / view.w) * 100),
    /** Inverse zoom, used to keep pins and route lines screen-sized. */
    markerScale: view.w / baseW,
    onPointerDown,
    onPointerMove,
    finishPointer,
    onDoubleClick,
    consumeClick,
    zoomIn: () => zoomAt(1.5),
    zoomOut: () => zoomAt(1 / 1.5),
    reset,
    reveal,
  };
}

function MapZoomControls({
  percent,
  zoomed,
  onZoomIn,
  onZoomOut,
  onReset,
}: {
  percent: number;
  zoomed: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}) {
  return (
    <div className="map-zoom" role="group" aria-label="Map zoom">
      <button type="button" className="map-zoom-btn" onClick={onZoomOut} disabled={!zoomed} aria-label="Zoom out" title="Zoom out">
        <Minus size={14} />
      </button>
      <span className="map-zoom-level">{percent}%</span>
      <button type="button" className="map-zoom-btn" onClick={onZoomIn} aria-label="Zoom in" title="Zoom in">
        <Plus size={14} />
      </button>
      <button
        type="button"
        className="map-zoom-btn"
        onClick={onReset}
        disabled={!zoomed}
        aria-label="Reset zoom"
        title="Reset zoom"
      >
        <RotateCcw size={13} />
      </button>
    </div>
  );
}

const CITY_REGIONS: Record<number, number> = {
  1519: 12,
  1537: 1,
  1657: 141,
  1637: 14,
  1638: 215,
  1497: 85,
};

function regionOf(zoneId: number | null | undefined): number {
  if (!zoneId) return 0;
  return CITY_REGIONS[zoneId] ?? zoneId;
}

function mapUrl(file: string): string {
  return `${MAP_ROOT}/${file}`;
}

/** Route colour by level: green while leveling starts, red near 60. */
function levelColor(level: number): string {
  const t = Math.max(0, Math.min(1, (level - 1) / 59));
  return `hsl(${Math.round(120 - t * 120)}, 72%, 56%)`;
}

const KIND_COLORS: Record<string, string> = {
  accept: "#f0cf7a",
  turnin: "#f0cf7a",
  kill: "#e06a5a",
  collect: "#5fd97a",
  use: "#b48cff",
  talk: "#5fd97a",
  explore: "#8fb9ff",
  travel: "#8fb9ff",
  fly: "#8fb9ff",
  transport: "#8fb9ff",
  hearth: "#ff9f43",
  dungeon: "#b48cff",
  note: "#9aa4b2",
  train: "#8fb9ff",
  profession: "#5fd97a",
  reputation: "#f0cf7a",
};

function kindColor(kind: string | undefined): string {
  return (kind && KIND_COLORS[kind]) || "#8fb9ff";
}

function shapePath(shape: [number, number][][]): string {
  return shape.map((ring) => `M${ring.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L")}Z`).join(" ");
}

function centroid(shape: [number, number][][] | undefined): [number, number] | null {
  if (!shape?.length) return null;
  const ring = shape[0];
  if (!ring.length) return null;
  return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
}

interface ZonePoint {
  zone: Zone;
  x: number;
  y: number;
  panel: number;
}

/** Number each region on first entry, but connect consecutive visits in itinerary order. */
export function atlasRoute(
  steps: readonly Pick<GuideStep, "zone" | "level" | "arrival" | "journeyDestination">[],
  panelFor: (region: number) => number | undefined,
) {
  const pins = new Map<number, { number: number; level?: number }>();
  const connections: { from: number; to: number; level?: number }[] = [];
  const drawn = new Set<string>();
  let previous: number | undefined;
  const visit = (zone: number, level?: number) => {
    const region = regionOf(zone);
    const panel = panelFor(region);
    if (panel == null) {
      previous = undefined;
      return;
    }
    if (previous === region) return;
    if (!pins.has(region)) pins.set(region, { number: pins.size + 1, level });
    if (previous != null && panelFor(previous) === panel) {
      // A return along the same undirected SVG line adds no new geometry.
      const key = `${Math.min(previous, region)}-${Math.max(previous, region)}`;
      if (!drawn.has(key)) {
        drawn.add(key);
        connections.push({ from: previous, to: region, level });
      }
    }
    previous = region;
  };
  for (const step of steps) {
    visit(step.zone, step.level);
    if (step.arrival) visit(step.arrival.zone, step.level);
    if (step.journeyDestination) visit(step.journeyDestination.zone, step.level);
  }
  const startRegion = regionOf(steps[0]?.zone);
  return { pins, connections, start: panelFor(startRegion) != null ? startRegion : undefined, finish: previous };
}

export function AtlasMap({
  steps,
  activeStepId,
  profile,
  height = 370,
  fill = false,
  onZoneSelect,
}: {
  steps: GuideStep[];
  activeStepId?: string | null;
  profile?: CharacterProfile | null;
  height?: number;
  fill?: boolean;
  onZoneSelect?: (zoneId: number) => void;
}) {
  const { dataset } = useApp();
  const [hover, setHover] = useState<number | null>(null);

  const panels = useMemo(() => {
    if (!dataset) return [];
    const order = [1415, 1414];
    let offset = 0;
    return order
      .map((id) => dataset.meta.continents.find((c) => c.id === id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
      .map((continent) => {
        const panel = { ...continent, offset };
        offset += continent.width + 20;
        return panel;
      });
  }, [dataset]);
  const lastPanel = panels.at(-1);
  const atlasWidth = lastPanel ? lastPanel.offset + lastPanel.width : 1;
  const atlasHeight = Math.max(1, ...panels.map(panel => panel.height));
  const viewport = useMapViewport(atlasWidth, atlasHeight);

  const zonePoints = useMemo(() => {
    const out = new Map<number, ZonePoint>();
    if (!dataset) return out;
    for (const zone of dataset.zones) {
      if (!zone.map) continue;
      const panelIndex = panels.findIndex((p) => p.id === zone.map?.parent);
      if (panelIndex < 0) continue;
      const panel = panels[panelIndex];
      const c = centroid(zone.map.shape);
      let x = c?.[0];
      let y = c?.[1];
      if (x == null || y == null) {
        const b = zone.map.bounds;
        const cx = (b.minX + b.maxX) / 2;
        const cy = (b.minY + b.maxY) / 2;
        x = ((panel.bounds.maxY - cy) / (panel.bounds.maxY - panel.bounds.minY)) * panel.width;
        y = ((panel.bounds.maxX - cx) / (panel.bounds.maxX - panel.bounds.minX)) * panel.height;
      }
      out.set(zone.id, { zone, x, y, panel: panelIndex });
    }
    return out;
  }, [dataset, panels]);

  const route = useMemo(() => atlasRoute(steps, region => zonePoints.get(region)?.panel), [steps, zonePoints]);

  if (!dataset) return null;

  const current = steps.find((s) => s.id === activeStepId) ?? steps.find((s) => s.kind !== "travel" && s.kind !== "fly" && s.kind !== "transport" && s.kind !== "hearth") ?? steps[0];
  const currentRegion = regionOf(current?.zone);
  const atlasX = (point: ZonePoint) => panels[point.panel].offset + point.x;
  const start = route.start != null ? zonePoints.get(route.start) : undefined;
  const end = route.finish != null ? zonePoints.get(route.finish) : undefined;
  const pins = [...route.pins.keys()].filter(id => id !== currentRegion);
  if (route.pins.has(currentRegion)) pins.push(currentRegion);
  const markerScale = viewport.markerScale;

  return (
    <div
      className={`map-shell${fill ? " map-shell-fill" : ""}`}
      style={fill ? undefined : { aspectRatio: `${atlasWidth} / ${atlasHeight}`, minHeight: height }}
    >
      {!route.pins.size && (
        <div className="map-empty">
          <MapIcon size={26} />
          <span>Your route will be drawn here.</span>
        </div>
      )}
      <svg
        ref={viewport.svgRef}
        style={viewport.canvasStyle}
        viewBox={`${viewport.view.x} ${viewport.view.y} ${viewport.view.w} ${viewport.view.h}`}
        className={`world-map${viewport.zoomed ? " zoomed" : ""}${viewport.dragging ? " dragging" : ""}`}
        onPointerDown={viewport.onPointerDown}
        onPointerMove={viewport.onPointerMove}
        onPointerUp={viewport.finishPointer}
        onPointerCancel={viewport.finishPointer}
        onDoubleClick={viewport.onDoubleClick}
        role="img"
        aria-label="Route map of Azeroth"
        onClick={event => {
          if (viewport.consumeClick() || !(event.target instanceof Element)) return;
          const id = event.target.closest("[data-zone-id]")?.getAttribute("data-zone-id");
          if (id) onZoneSelect?.(Number(id));
        }}
      >
        <defs>
          <linearGradient id="route-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f0cf7a" />
            <stop offset="100%" stopColor="#8fb9ff" />
          </linearGradient>
          <filter id="route-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation={3 * markerScale} result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {panels.map((panel) => (
          <g key={panel.id} transform={`translate(${panel.offset}, 0)`}>
            <image href={mapUrl(panel.file)} x={0} y={0} width={panel.width} height={panel.height} preserveAspectRatio="xMidYMid slice" />
            <rect x={0} y={0} width={panel.width} height={panel.height} fill="#0a0e18" opacity={0.25} />
            {dataset.zones
              .filter((z) => z.map?.parent === panel.id && z.map.shape)
              .map((zone) => {
                const inRoute = route.pins.has(zone.id);
                const isCurrent = currentRegion === zone.id;
                return (
                  <path
                    key={zone.id}
                    data-zone-id={zone.id}
                    d={shapePath(zone.map!.shape!)}
                    className={`zone-shape${inRoute ? " in-route" : ""}${isCurrent ? " current" : ""}${hover === zone.id ? " hover" : ""}`}
                    vectorEffect="non-scaling-stroke"
                    onMouseEnter={() => setHover(zone.id)}
                    onMouseLeave={() => setHover(null)}
                  >
                    <title>{zone.name}</title>
                  </path>
                );
              })}
          </g>
        ))}
        {route.connections.map(({ from, to, level }) => {
          const previous = zonePoints.get(from)!;
          const point = zonePoints.get(to)!;
          return (
            <line
              key={`${from}-${to}`}
              x1={atlasX(previous)}
              y1={previous.y}
              x2={atlasX(point)}
              y2={point.y}
              stroke={levelColor(level ?? 1)}
              strokeWidth={4 * markerScale}
              strokeDasharray={`${8 * markerScale} ${6 * markerScale}`}
              strokeLinecap="round"
              opacity={0.9}
              pointerEvents="none"
              filter="url(#route-glow)"
            />
          );
        })}
        {pins.map(id => {
          const point = zonePoints.get(id)!;
          const { level, number } = route.pins.get(id)!;
          const active = currentRegion === id;
          return (
            <g key={id} data-zone-id={id} className={`map-pin${active ? " active" : ""}`} transform={`translate(${atlasX(point)}, ${point.y}) scale(${markerScale})`}>
              <circle r={active ? 15 : 11} />
              <text y={4} textAnchor="middle">
                {number}
              </text>
              {level != null && (
                <text y={active ? 30 : 26} textAnchor="middle" className="pin-level">
                  lvl {level}
                </text>
              )}
              <title>
                {point.zone.name}
                {level != null ? ` · level ${level}` : ""}
              </title>
            </g>
          );
        })}
        {start && (
          <g data-zone-id={start.zone.id} transform={`translate(${atlasX(start)}, ${start.y}) scale(${markerScale})`}>
            <circle cx={-11} cy={-10} r={5} className="start-dot" />
            <title>Start · {start.zone.name}</title>
          </g>
        )}
        {end && (
          <g data-zone-id={end.zone.id} transform={`translate(${atlasX(end)}, ${end.y}) scale(${markerScale})`}>
            <circle cx={11} cy={-10} r={5} className="end-dot" />
            <title>Finish · {end.zone.name}</title>
          </g>
        )}
        {profile?.zone && zonePoints.get(regionOf(profile.zone)) && (() => {
          const p = zonePoints.get(regionOf(profile.zone))!;
          return (
            <g data-zone-id={p.zone.id} transform={`translate(${atlasX(p)}, ${p.y}) scale(${markerScale})`} className="you-here">
              <circle cx={route.pins.has(p.zone.id) ? 13 : 0} cy={route.pins.has(p.zone.id) ? 10 : 0} r={6} />
              <circle cx={route.pins.has(p.zone.id) ? 13 : 0} cy={route.pins.has(p.zone.id) ? 10 : 0} r={11} className="pulse" />
              <title>You are here</title>
            </g>
          );
        })()}
      </svg>
      <MapZoomControls
        percent={viewport.percent}
        zoomed={viewport.zoomed}
        onZoomIn={viewport.zoomIn}
        onZoomOut={viewport.zoomOut}
        onReset={viewport.reset}
      />
      <div className="map-hint">Scroll to zoom · drag to pan</div>
      <div className="map-legend">
        <span><i className="dot route" /> Route by level</span>
        <span><i className="dot gold" /> Start</span>
        <span><i className="dot blue" /> Finish</span>
        <span><i className="dot green" /> You</span>
      </div>
    </div>
  );
}

export function ZoneMap({ zoneId, steps, activeStepId, profile, fill = false, stepOffset, onStepSelect }: {
  zoneId: number;
  steps: GuideStep[];
  activeStepId?: string | null;
  profile?: CharacterProfile | null;
  fill?: boolean;
  /** Original zero-based position of the preview's first step. */
  stepOffset?: number;
  onStepSelect?: (id: string) => void;
}) {
  const { dataset } = useApp();
  const zone = dataset?.zoneById.get(zoneId);
  const width = zone?.map?.width ?? 1002;
  const height = zone?.map?.height ?? 668;
  const viewport = useMapViewport(width, height);
  const pins = useMemo(() => steps.flatMap((step, index) => {
    if (step.zone !== zoneId) return [];
    const previous = steps[index - 1];
    const previousDestination = previous?.journeyDestination ?? previous?.arrival;
    return [{
      step,
      index,
      x: (step.x ?? 50) / 100 * width,
      y: (step.y ?? 50) / 100 * height,
      connected: previous?.zone === zoneId && (previousDestination?.zone ?? zoneId) === zoneId,
    }];
  }), [steps, zoneId, width, height]);
  useEffect(() => {
    viewport.reset();
  }, [zoneId, viewport.reset]);
  const activeIndex = pins.findIndex(pin => pin.step.id === activeStepId);
  const activeX = pins[activeIndex]?.x;
  const activeY = pins[activeIndex]?.y;
  const interactive = Boolean(onStepSelect);
  useEffect(() => {
    if (interactive && activeX != null && activeY != null) viewport.reveal(activeX, activeY);
  }, [interactive, activeStepId, activeX, activeY, viewport.reveal]);
  if (!dataset) return null;
  if (!zone?.map) return <div className="empty small">No map is available for this zone.</div>;
  const you = profile?.zone === zoneId && profile.x != null && profile.y != null
    ? [profile.x / 100 * width, profile.y / 100 * height]
    : null;
  const markerScale = viewport.markerScale;
  const renderPin = (index: number) => {
    const { x, y, step, index: routeIndex } = pins[index];
    const active = index === activeIndex;
    const number = stepOffset == null ? index + 1 : stepOffset + routeIndex + 1;
    const radius = Math.max(active ? 14 : 10, stepOffset == null ? 0 : 3 + String(number).length * 3.5);
    return (
      <g key={step.id} className={`map-pin${active ? " active" : ""}`} data-step-id={interactive ? step.id : undefined}
        transform={`translate(${x}, ${y}) scale(${markerScale})`}
        style={{ ["--pin-color" as string]: kindColor(step.kind), cursor: interactive ? "pointer" : undefined }}>
        <circle r={radius} />
        <text y={3.5} textAnchor="middle">{number}</text>
        <title>{stepOffset == null ? step.title : `Step ${number} · ${step.title}`}</title>
      </g>
    );
  };

  return (
    <div
      className={`map-shell zone-map${fill ? " map-shell-fill" : ""}`}
      style={fill ? undefined : { aspectRatio: `${width} / ${height}` }}
    >
      <svg
        ref={viewport.svgRef}
        style={viewport.canvasStyle}
        viewBox={`${viewport.view.x} ${viewport.view.y} ${viewport.view.w} ${viewport.view.h}`}
        className={`world-map${viewport.zoomed ? " zoomed" : ""}${viewport.dragging ? " dragging" : ""}`}
        onPointerDown={viewport.onPointerDown}
        onPointerMove={viewport.onPointerMove}
        onPointerUp={viewport.finishPointer}
        onPointerCancel={viewport.finishPointer}
        onDoubleClick={viewport.onDoubleClick}
        role="img"
        aria-label={`Map of ${zone.name}`}
        onClick={onStepSelect && (event => {
          if (viewport.consumeClick() || !(event.target instanceof Element)) return;
          const id = event.target.closest("[data-step-id]")?.getAttribute("data-step-id");
          if (id) onStepSelect(id);
        })}
      >
        <defs>
          <linearGradient id="route-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f0cf7a" />
            <stop offset="100%" stopColor="#8fb9ff" />
          </linearGradient>
          <filter id="route-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation={3 * markerScale} result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <image href={mapUrl(zone.map.file)} x={0} y={0} width={width} height={height} />
        <rect x={0} y={0} width={width} height={height} fill="#0a0e18" opacity={0.18} />
        {pins.map((pin, index) => pin.connected && (
            <line
              key={`seg-${pin.step.id}`}
              x1={pins[index - 1].x}
              y1={pins[index - 1].y}
              x2={pin.x}
              y2={pin.y}
              stroke={kindColor(pin.step.kind)}
              strokeWidth={4 * markerScale}
              strokeDasharray={`${7 * markerScale} ${5 * markerScale}`}
              strokeLinecap="round"
              opacity={0.9}
              filter="url(#route-glow)"
            />
        ))}
        {pins.map((_, index) => index !== activeIndex && renderPin(index))}
        {you && (
          <g transform={`translate(${you[0]}, ${you[1]}) scale(${markerScale})`} className="you-here">
            <circle r={9} />
            <circle r={16} className="pulse" />
            <title>You are here</title>
          </g>
        )}
        {activeIndex >= 0 && renderPin(activeIndex)}
      </svg>
      <MapZoomControls
        percent={viewport.percent}
        zoomed={viewport.zoomed}
        onZoomIn={viewport.zoomIn}
        onZoomOut={viewport.zoomOut}
        onReset={viewport.reset}
      />
      <div className="map-hint">Scroll to zoom · drag to pan</div>
      <div className="map-legend">
        <span><i className="dot gold" /> Accept / turn in</span>
        <span><i className="dot red" /> Kill</span>
        <span><i className="dot green" /> Collect</span>
        <span><i className="dot blue" /> Travel</span>
        <span><i className="dot green" /> You</span>
      </div>
    </div>
  );
}

export function GuideMapCard({ steps, activeStepId, profile, title = "Route map", height, fill = false, defaultMode = "atlas" }: { steps: GuideStep[]; activeStepId?: string | null; profile?: CharacterProfile | null; title?: string; height?: number; fill?: boolean; defaultMode?: "atlas" | "zone" }) {
  const { dataset } = useApp();
  const [mode, setMode] = useState<"atlas" | "zone">(defaultMode);
  const zones = useMemo(() => {
    if (!dataset) return [];
    const ids: number[] = [];
    for (const step of steps) if (step.zone && !ids.includes(step.zone)) ids.push(step.zone);
    return ids.map((id) => dataset.zoneById.get(id)).filter((z): z is Zone => Boolean(z));
  }, [dataset, steps]);
  const activeZone = steps.find((s) => s.id === activeStepId)?.zone ?? zones[0]?.id ?? 0;
  const [selected, setSelected] = useState<number>(activeZone);
  const zone = selected || activeZone;
  const extraZone = zones.some(z => z.id === zone) ? undefined : dataset?.zoneById.get(zone);
  useEffect(() => {
    const zoneId = steps.find((step) => step.id === activeStepId)?.zone;
    if (zoneId) setSelected(zoneId);
  }, [activeStepId, steps]);

  return (
    <div className="card map-card">
      <div className="card-head map-head">
        <div>
          <span className="eyebrow">Journey</span>
          <h2>{title}</h2>
        </div>
        <div className="map-controls">
          <Segmented
            value={mode}
            onChange={(v) => setMode(v)}
            options={[
              { value: "atlas", label: "Atlas" },
              { value: "zone", label: "Zone" },
            ]}
          />
          {mode === "zone" && (
            <select className="select compact" value={zone} onChange={(e) => setSelected(Number(e.target.value))} aria-label="Zone">
              {extraZone && <option value={extraZone.id}>{extraZone.name}</option>}
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      {mode === "atlas" ? (
        <AtlasMap steps={steps} activeStepId={activeStepId} profile={profile} height={height} fill={fill} onZoneSelect={(id) => { setSelected(id); setMode("zone"); }} />
      ) : (
        <ZoneMap key={zone} zoneId={zone} steps={steps} activeStepId={activeStepId} profile={profile} fill={fill} />
      )}
    </div>
  );
}
