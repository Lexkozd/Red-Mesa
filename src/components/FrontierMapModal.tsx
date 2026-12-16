import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, BookOpen, Compass, LocateFixed, Map as MapIcon, Maximize2, Minus, Plus, X } from 'lucide-react';
import { JOURNAL_ENTRIES } from '../engine/cutscenes';
import {
  PLAYABLE_BOUND,
  REGIONS,
  REGION_SHIFT,
  SOUTH_TRAIL_POINTS,
  SPUR_TRAIL_POINTS,
  TRAIL_POINTS,
  WORLD_HALF,
  WORLD_SIZE,
} from '../engine/terrain';
import type { GameHudSnapshot } from '../engine/types';

interface FrontierMapModalProps {
  open: boolean;
  hud: GameHudSnapshot;
  railwayPoints: [number, number][];
  overheadMapUrl?: string | null;
  onClose: () => void;
  onSetWaypoint: (x: number, z: number, label: string) => void;
  onClearWaypoint: () => void;
}

const SVG_SIZE = 720;
const MIN_MAP_ZOOM = 0.62;
const MAX_MAP_ZOOM = 5.0;
const INITIAL_MAP_ZOOM = 1.35;

function worldToSvg(x: number, z: number): [number, number] {
  const u = (x + WORLD_HALF) / WORLD_SIZE;
  const v = (z + WORLD_HALF) / WORLD_SIZE;
  return [u * SVG_SIZE, v * SVG_SIZE];
}

function svgToWorld(sx: number, sy: number): [number, number] {
  const x = (sx / SVG_SIZE) * WORLD_SIZE - WORLD_HALF;
  const z = (sy / SVG_SIZE) * WORLD_SIZE - WORLD_HALF;
  return [
    Math.max(-PLAYABLE_BOUND, Math.min(PLAYABLE_BOUND, x)),
    Math.max(-PLAYABLE_BOUND, Math.min(PLAYABLE_BOUND, z)),
  ];
}

function pointsToSvgPath(pts: [number, number][]): string {
  return pts
    .map(([x, z], idx) => {
      const [sx, sy] = worldToSvg(x, z);
      return `${idx === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`;
    })
    .join(' ');
}

function clampMapCenter(cx: number, cy: number, z: number): [number, number] {
  const halfView = SVG_SIZE / (2 * z);
  if (halfView >= SVG_SIZE * 0.5) {
    return [SVG_SIZE * 0.5, SVG_SIZE * 0.5];
  }
  return [
    Math.max(halfView, Math.min(SVG_SIZE - halfView, cx)),
    Math.max(halfView, Math.min(SVG_SIZE - halfView, cy)),
  ];
}

export const FrontierMapModal: React.FC<FrontierMapModalProps> = ({
  open,
  hud,
  railwayPoints,
  overheadMapUrl = null,
  onClose,
  onSetWaypoint,
  onClearWaypoint,
}) => {
  const [tab, setTab] = useState<'map' | 'journal' | 'compendium'>('map');
  const [zoom, setZoom] = useState<number>(INITIAL_MAP_ZOOM);
  const [center, setCenter] = useState<[number, number]>([SVG_SIZE * 0.5, SVG_SIZE * 0.5]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startCx: number;
    startCy: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, startCx: 360, startCy: 360 });
  const prevOpenRef = useRef(false);

  // Automatically zoom gently into the player's current position each time the Frontier Map [M] opens!
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      const [initPx, initPy] = worldToSvg(hud.playerX, hud.playerZ);
      setZoom(INITIAL_MAP_ZOOM);
      setCenter(clampMapCenter(initPx, initPy, INITIAL_MAP_ZOOM));
    }
    prevOpenRef.current = open;
  }, [open, hud.playerX, hud.playerZ]);

  // Precompute creek polyline for illustrated parchment river across the massive 4.4 km frontier
  const creekPath = useMemo(() => {
    const pts: [number, number][] = [];
    const hcX = -110 + REGION_SHIFT.hollow_creek[0];
    const hcZ = 120 + REGION_SHIFT.hollow_creek[1];
    for (let s = -1960; s <= 1960; s += 54) {
      const meander = Math.sin(s * 0.0052) * 58 + Math.cos(s * 0.012 + 0.7) * 22;
      const x = hcX + s * 0.77 - meander * 0.64;
      const z = hcZ + s * 0.64 + meander * 0.77;
      if (Math.abs(x) < WORLD_HALF - 40 && Math.abs(z) < WORLD_HALF - 40) {
        pts.push([x, z]);
      }
    }
    return pointsToSvgPath(pts);
  }, []);

  const mainTrailPath = useMemo(() => pointsToSvgPath(TRAIL_POINTS), []);
  const spurTrailPath = useMemo(() => pointsToSvgPath(SPUR_TRAIL_POINTS), []);
  const southTrailPath = useMemo(() => pointsToSvgPath(SOUTH_TRAIL_POINTS), []);
  const railLoopPath = useMemo(
    () => (railwayPoints.length > 2 ? `${pointsToSvgPath(railwayPoints)} Z` : ''),
    [railwayPoints]
  );

  if (!open) return null;

  const [px, py] = worldToSvg(hud.playerX, hud.playerZ);
  const [hx, hy] = worldToSvg(hud.horseX, hud.horseZ);
  const playerDeg = (-hud.playerHeading * 180) / Math.PI;

  const unlockedEntries = JOURNAL_ENTRIES.filter((e) => hud.unlockedJournalIds.includes(e.id));

  const viewW = SVG_SIZE / zoom;
  const viewH = SVG_SIZE / zoom;
  const [clampedCx, clampedCy] = clampMapCenter(center[0], center[1], zoom);
  const viewMinX = clampedCx - viewW * 0.5;
  const viewMinY = clampedCy - viewH * 0.5;

  const clientToSvgPoint = (svg: SVGSVGElement, clientX: number, clientY: number): [number, number] => {
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const localPt = pt.matrixTransform(ctm.inverse());
      return [
        Math.max(0, Math.min(SVG_SIZE, localPt.x)),
        Math.max(0, Math.min(SVG_SIZE, localPt.y)),
      ];
    }
    const rect = svg.getBoundingClientRect();
    return [
      Math.max(0, Math.min(SVG_SIZE, viewMinX + ((clientX - rect.left) / rect.width) * viewW)),
      Math.max(0, Math.min(SVG_SIZE, viewMinY + ((clientY - rect.top) / rect.height) * viewH)),
    ];
  };

  const applyZoom = (nextZoomRaw: number, anchorSvg?: [number, number]) => {
    const nextZoom = Math.max(MIN_MAP_ZOOM, Math.min(MAX_MAP_ZOOM, Number(nextZoomRaw.toFixed(2))));
    if (nextZoom === zoom) return;
    if (anchorSvg) {
      // Keep the point under the cursor anchored smoothly while zooming in/out!
      const ratio = zoom / nextZoom;
      const newCx = anchorSvg[0] + (clampedCx - anchorSvg[0]) * ratio;
      const newCy = anchorSvg[1] + (clampedCy - anchorSvg[1]) * ratio;
      setCenter(clampMapCenter(newCx, newCy, nextZoom));
    } else {
      setCenter(clampMapCenter(clampedCx, clampedCy, nextZoom));
    }
    setZoom(nextZoom);
  };

  const handleMapWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.24 : 1 / 1.24;
    const anchor = clientToSvgPoint(e.currentTarget, e.clientX, e.clientY);
    applyZoom(zoom * factor, anchor);
  };

  const handleMapMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startCx: clampedCx,
      startCy: clampedCy,
    };
  };

  const handleMapMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (!d.active) return;
    const dxPx = e.clientX - d.startX;
    const dyPx = e.clientY - d.startY;
    if (Math.hypot(dxPx, dyPx) > 4) {
      d.moved = true;
    }
    if (d.moved && zoom > 1.01) {
      const rect = e.currentTarget.getBoundingClientRect();
      const svgPerPx = viewW / Math.max(1, rect.width);
      setCenter(clampMapCenter(d.startCx - dxPx * svgPerPx, d.startCy - dyPx * svgPerPx, zoom));
    }
  };

  const handleMapMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragRef.current.moved) {
      dragRef.current.moved = false;
      return;
    }
    const [sx, sy] = clientToSvgPoint(e.currentTarget, e.clientX, e.clientY);
    const [wx, wz] = svgToWorld(sx, sy);

    // Snap label to landmark if clicked near one while keeping exact clicked coordinates
    const near = REGIONS.find((r) => Math.hypot(wx - r.x, wz - r.z) < 95);
    onSetWaypoint(wx, wz, near ? near.name : 'Custom Waypoint');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14110F]/92 p-4 md:p-8 pointer-events-auto">
      <div className="w-[1100px] max-w-[95vw] h-[680px] max-h-[88vh] flex flex-col border border-[#F3ECE2]/18 bg-[#1E1916] animate-modal-enter">
        {/* Editorial Modal Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-[#F3ECE2]/14 bg-[#14110F]">
          <div className="flex items-center gap-6">
            <div>
              <div className="font-mono-metrics text-[11px] tracking-[0.24em] uppercase text-[#D4A359]">
                Red Mesa Territory · {hud.completion.percent}% Completed
              </div>
              <h2 className="font-display text-xl tracking-[0.12em] uppercase text-[#F3ECE2]">
                {tab === 'map'
                  ? 'Frontier Map'
                  : tab === 'journal'
                  ? 'Silas Vance’s Journal'
                  : 'Frontier Progress'}
              </h2>
            </div>

            <div className="flex items-center gap-5 pl-6 border-l border-[#F3ECE2]/14">
              <button
                type="button"
                onClick={() => setTab('map')}
                className={`flex items-center gap-2 font-display text-xs tracking-[0.18em] uppercase pb-1 border-b-2 transition-colors cursor-pointer ${
                  tab === 'map'
                    ? 'text-[#F3ECE2] border-[#D4A359]'
                    : 'text-[#B6A898] border-transparent hover:text-[#F3ECE2]'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Frontier Map</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('compendium')}
                className={`flex items-center gap-2 font-display text-xs tracking-[0.18em] uppercase pb-1 border-b-2 transition-colors cursor-pointer ${
                  tab === 'compendium'
                    ? 'text-[#F3ECE2] border-[#D4A359]'
                    : 'text-[#B6A898] border-transparent hover:text-[#F3ECE2]'
                }`}
              >
                <Award className="w-3.5 h-3.5" />
                <span>Progress</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('journal')}
                className={`flex items-center gap-2 font-display text-xs tracking-[0.18em] uppercase pb-1 border-b-2 transition-colors cursor-pointer ${
                  tab === 'journal'
                    ? 'text-[#F3ECE2] border-[#D4A359]'
                    : 'text-[#B6A898] border-transparent hover:text-[#F3ECE2]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Journal ({unlockedEntries.length}/{JOURNAL_ENTRIES.length})</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-5">
            <span className="font-mono-metrics text-xs text-[#B6A898] hidden sm:inline">
              {hud.discoveredRegions.length} / {REGIONS.length} Regions · Bond Lv.{hud.bondLevel}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 text-xs font-mono-metrics uppercase tracking-wider text-[#B6A898] hover:text-[#F3ECE2] cursor-pointer"
            >
              <span>[M / Esc]</span>
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {tab === 'map' ? (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_310px]">
            {/* Interactive Zoomable 3D Satellite & Parchment Frontier Map */}
            <div className="relative flex items-center justify-center p-4 bg-[#171310] overflow-hidden select-none">
              {/* Floating Zoom & Pan Toolbar */}
              <div className="absolute top-6 right-6 z-10 flex flex-col gap-1.5 bg-[#14110F]/92 border border-[#D4A359]/35 p-1.5 shadow-lg">
                <button
                  type="button"
                  title="Zoom In"
                  onClick={() => applyZoom(zoom * 1.35)}
                  className="w-8 h-8 flex items-center justify-center border border-[#F3ECE2]/16 bg-[#1E1916] hover:border-[#D4A359] hover:text-[#D4A359] text-[#F3ECE2] transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <div className="text-center font-mono-metrics text-[10px] tracking-[0.08em] text-[#D4A359] py-0.5">
                  {zoom.toFixed(1)}×
                </div>
                <button
                  type="button"
                  title="Zoom Out"
                  onClick={() => applyZoom(zoom / 1.35)}
                  className="w-8 h-8 flex items-center justify-center border border-[#F3ECE2]/16 bg-[#1E1916] hover:border-[#D4A359] hover:text-[#D4A359] text-[#F3ECE2] transition-colors cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <div className="h-px bg-[#F3ECE2]/14 my-0.5" />
                <button
                  type="button"
                  title="Center & Zoom on Player"
                  onClick={() => {
                    const targetZoom = Math.max(zoom, INITIAL_MAP_ZOOM);
                    setZoom(targetZoom);
                    setCenter(clampMapCenter(px, py, targetZoom));
                  }}
                  className="w-8 h-8 flex items-center justify-center border border-[#F3ECE2]/16 bg-[#1E1916] hover:border-[#D4A359] hover:text-[#D4A359] text-[#F3ECE2] transition-colors cursor-pointer"
                >
                  <LocateFixed className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="Fit Full Territory (1.0×)"
                  onClick={() => {
                    setZoom(1.0);
                    setCenter([SVG_SIZE * 0.5, SVG_SIZE * 0.5]);
                  }}
                  className="w-8 h-8 flex items-center justify-center border border-[#F3ECE2]/16 bg-[#1E1916] hover:border-[#D4A359] hover:text-[#D4A359] text-[#F3ECE2] transition-colors cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Subtle Bottom-Left Map Interaction Guide */}
              <div className="pointer-events-none absolute bottom-6 left-6 z-10 px-3 py-1.5 bg-[#14110F]/88 border border-[#F3ECE2]/16 font-mono-metrics text-[10px] tracking-[0.14em] uppercase text-[#B6A898]">
                Scroll to Zoom · Drag to Pan · Click to Set Waypoint
              </div>

              <svg
                ref={svgRef}
                viewBox={`${viewMinX.toFixed(2)} ${viewMinY.toFixed(2)} ${viewW.toFixed(2)} ${viewH.toFixed(2)}`}
                onWheel={handleMapWheel}
                onMouseDown={handleMapMouseDown}
                onMouseMove={handleMapMouseMove}
                onMouseUp={handleMapMouseUp}
                onMouseLeave={handleMapMouseUp}
                onClick={handleMapClick}
                className="aspect-square h-full w-auto max-w-full max-h-[640px] bg-[#120f0d] border border-[#5a422c]/70 shadow-inner cursor-crosshair"
              >
                <defs>
                  <radialGradient id="frontierParchmentBg" cx="50%" cy="42%" r="64%">
                    <stop offset="0%" stopColor="#efe4cf" />
                    <stop offset="62%" stopColor="#dfd0b4" />
                    <stop offset="100%" stopColor="#ccb793" />
                  </radialGradient>
                </defs>
                {/* Parchment territory sheet so zooming out below 1.0× reveals a crisp dark backdrop outside the borders */}
                <rect
                  x="0"
                  y="0"
                  width={SVG_SIZE}
                  height={SVG_SIZE}
                  fill="url(#frontierParchmentBg)"
                  stroke="#5a422c"
                  strokeWidth="2.5"
                />
                {/* Real-time Orthographic 3D Overhead Satellite Capture of Red Mesa Territory */}
                {overheadMapUrl && (
                  <image
                    href={overheadMapUrl}
                    x={0}
                    y={0}
                    width={SVG_SIZE}
                    height={SVG_SIZE}
                    preserveAspectRatio="none"
                    opacity={0.86}
                  />
                )}
                {/* Subtle vintage map warm wash + border frame */}
                <rect x="0" y="0" width={SVG_SIZE} height={SVG_SIZE} fill="#2e2115" opacity={overheadMapUrl ? 0.18 : 0} />
                <rect x="14" y="14" width={SVG_SIZE - 28} height={SVG_SIZE - 28} fill="none" stroke="#d4a359" strokeWidth="1.5" opacity="0.55" />
                <rect x="20" y="20" width={SVG_SIZE - 40} height={SVG_SIZE - 40} fill="none" stroke="#d4a359" strokeWidth="0.6" opacity="0.4" />

                {/* Topographic contour sketches (4.4km frontier: Timberwolf Mountains, Forest & 2x Wider Redrock Canyon!) */}
                {/* Timberwolf Sierra Mountain Range & Great Pine Forest (W / NW / SW) */}
                <ellipse cx="148" cy="240" rx="135" ry="185" fill="#4f6041" opacity="0.18" />
                <ellipse cx="128" cy="185" rx="92" ry="118" fill="none" stroke="#4a4842" strokeWidth="1.3" strokeDasharray="5 4" opacity="0.42" />
                <ellipse cx="135" cy="542" rx="115" ry="88" fill="#5e6b46" opacity="0.16" />

                {/* 2x Wider Redrock Sandstone Mesa Canyon (NE) */}
                <ellipse cx="525" cy="222" rx="168" ry="132" fill="#a84e30" opacity="0.16" />
                <ellipse cx="525" cy="222" rx="118" ry="92" fill="none" stroke="#853c24" strokeWidth="1.3" opacity="0.38" />
                <ellipse cx="525" cy="222" rx="70" ry="54" fill="none" stroke="#853c24" strokeWidth="1" strokeDasharray="5 4" opacity="0.3" />

                {/* Ironwood Plateau (Far NE) */}
                <ellipse cx="622" cy="108" rx="78" ry="56" fill="#6b4432" opacity="0.15" />

                {/* Hollow Creek River */}
                <path
                  d={creekPath}
                  fill="none"
                  stroke="#4d7882"
                  strokeWidth="12"
                  strokeLinecap="round"
                  opacity="0.45"
                />
                <path
                  d={creekPath}
                  fill="none"
                  stroke="#365c66"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  opacity="0.7"
                />

                {/* Frontier Trails */}
                <path
                  d={spurTrailPath}
                  fill="none"
                  stroke="#6d4e34"
                  strokeWidth="2"
                  strokeDasharray="5 5"
                  opacity="0.58"
                />
                <path
                  d={southTrailPath}
                  fill="none"
                  stroke="#6d4e34"
                  strokeWidth="2"
                  strokeDasharray="5 5"
                  opacity="0.58"
                />
                <path
                  d={mainTrailPath}
                  fill="none"
                  stroke="#5b3b24"
                  strokeWidth="3.2"
                  strokeDasharray="8 5"
                  opacity="0.84"
                />

                {/* Full Grounded Frontier Railway Loop */}
                {railLoopPath && (
                  <>
                    <path
                      d={railLoopPath}
                      fill="none"
                      stroke="#2a221d"
                      strokeWidth="3.2"
                      opacity="0.72"
                    />
                    <path
                      d={railLoopPath}
                      fill="none"
                      stroke="#e8dcc4"
                      strokeWidth="1.2"
                      strokeDasharray="3 5"
                      opacity="0.75"
                    />
                  </>
                )}

                {/* Live Moving Twin-Track Express Steam Trains (Both Opposite-Direction Lines!) */}
                {(hud.trainPositions && hud.trainPositions.length > 0
                  ? hud.trainPositions
                  : hud.trainPos
                  ? [{ id: 'train_1', name: 'EXP #1', ...hud.trainPos, color: '#8f3024' }]
                  : []
                ).map((tr) => {
                  const [tx, ty] = worldToSvg(tr.x, tr.z);
                  return (
                    <g key={tr.id} transform={`translate(${tx}, ${ty})`}>
                      <rect
                        x="-6"
                        y="-6"
                        width="12"
                        height="12"
                        fill={tr.color}
                        stroke="#F3ECE2"
                        strokeWidth="1.5"
                      />
                      <text
                        x="10"
                        y="3.5"
                        fill="#231811"
                        fontFamily="IBM Plex Mono, monospace"
                        fontSize="9.5"
                        fontWeight="700"
                      >
                        {tr.name}
                      </text>
                    </g>
                  );
                })}

                {/* 5 Territory Regions */}
                {REGIONS.map((r) => {
                  const [rx, ry] = worldToSvg(r.x, r.z);
                  const discovered = hud.discoveredRegions.includes(r.id);
                  return (
                    <g key={r.id}>
                      <circle
                        cx={rx}
                        cy={ry}
                        r="6.5"
                        fill={discovered ? '#2c1e15' : '#8a755c'}
                        stroke="#efe4cf"
                        strokeWidth="1.5"
                      />
                      <text
                        x={rx}
                        y={ry - 13}
                        textAnchor="middle"
                        fill={discovered ? '#231811' : '#6b5845'}
                        fontFamily="Cinzel, Georgia, serif"
                        fontSize="13.5"
                        fontWeight="700"
                      >
                        {r.name.toUpperCase()}
                      </text>
                      <text
                        x={rx}
                        y={ry + 19}
                        textAnchor="middle"
                        fill="#5d4836"
                        fontFamily="Lora, Georgia, serif"
                        fontSize="10.5"
                        fontStyle="italic"
                      >
                        {r.chapterNumeral}
                      </text>
                    </g>
                  );
                })}

                {/* Active Mission Objective Diamond */}
                {hud.objectiveTarget && (() => {
                  const [ox, oy] = worldToSvg(hud.objectiveTarget.x, hud.objectiveTarget.z);
                  return (
                    <g transform={`translate(${ox}, ${oy})`}>
                      <polygon
                        points="0,-11 11,0 0,11 -11,0"
                        fill="#C84B31"
                        stroke="#F3ECE2"
                        strokeWidth="2"
                      />
                    </g>
                  );
                })()}

                {/* Custom Brass Waypoint */}
                {hud.customWaypoint && (() => {
                  const [wx, wy] = worldToSvg(hud.customWaypoint.x, hud.customWaypoint.z);
                  return (
                    <g transform={`translate(${wx}, ${wy})`}>
                      <circle r="11" fill="none" stroke="#996b20" strokeWidth="2" strokeDasharray="3 2" />
                      <circle r="4.5" fill="#D4A359" stroke="#231811" strokeWidth="1.5" />
                    </g>
                  );
                })()}

                {/* Cinder (Horse) when unmounted */}
                {!hud.mounted && (
                  <g transform={`translate(${hx}, ${hy})`}>
                    <circle r="5" fill="#592916" stroke="#F3ECE2" strokeWidth="1.5" />
                    <text
                      x="9"
                      y="3"
                      fill="#3b1d11"
                      fontFamily="IBM Plex Mono, monospace"
                      fontSize="10"
                      fontWeight="600"
                    >
                      CINDER
                    </text>
                  </g>
                )}

                {/* Silas Vance (Player) Directional Marker */}
                <g transform={`translate(${px}, ${py}) rotate(${playerDeg})`}>
                  <polygon
                    points="0,-11 7.5,8 0,4 -7.5,8"
                    fill="#14110F"
                    stroke="#F3ECE2"
                    strokeWidth="1.8"
                  />
                </g>

                {/* Vintage Compass Rose */}
                <g transform="translate(650, 650)" opacity="0.72">
                  <circle r="28" fill="none" stroke="#4a3525" strokeWidth="1" />
                  <polygon points="0,-24 4,0 0,-4 -4,0" fill="#4a3525" />
                  <polygon points="0,24 4,0 0,4 -4,0" fill="none" stroke="#4a3525" strokeWidth="1" />
                  <text x="0" y="-31" textAnchor="middle" fill="#3a281b" fontFamily="Cinzel, serif" fontSize="11" fontWeight="700">
                    N
                  </text>
                </g>
              </svg>
            </div>

            {/* Right Sidebar: Active Objective, Waypoint Controls & Legend */}
            <aside className="border-t lg:border-t-0 lg:border-l border-[#F3ECE2]/14 p-6 flex flex-col justify-between bg-[#1E1916] overflow-y-auto frontier-scroll">
              <div className="space-y-6">
                <div>
                  <div className="font-mono-metrics text-[11px] tracking-[0.2em] uppercase text-[#D4A359]">
                    {hud.chapterNumeral}
                  </div>
                  <h3 className="font-display text-lg text-[#F3ECE2] mt-0.5">
                    {hud.chapterTitle}
                  </h3>
                  <p className="font-narrative text-sm text-[#B6A898] mt-2 leading-relaxed">
                    {hud.objectiveText}
                  </p>
                </div>

                <div className="pt-4 border-t border-[#F3ECE2]/12">
                  <div className="flex items-center gap-2 font-display text-xs tracking-[0.18em] uppercase text-[#D4A359]">
                    <Compass className="w-3.5 h-3.5" />
                    <span>Custom Waypoint</span>
                  </div>
                  <p className="font-narrative text-xs text-[#B6A898] mt-1.5 leading-relaxed">
                    Click anywhere on the frontier map to drop a brass trail marker synced to your
                    top compass and radar.
                  </p>
                  {hud.customWaypoint ? (
                    <div className="mt-3 flex items-center justify-between text-xs font-mono-metrics border border-[#D4A359]/35 px-3 py-2 bg-[#14110F]">
                      <span className="text-[#D4A359] truncate">{hud.customWaypoint.label}</span>
                      <button
                        type="button"
                        onClick={onClearWaypoint}
                        className="text-[#B6A898] hover:text-[#C84B31] uppercase ml-2 cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  ) : (
                    <div className="mt-2 font-mono-metrics text-[11px] text-[#B6A898]/70">
                      No custom marker placed
                    </div>
                  )}
                </div>

                <div className="pt-4 border-t border-[#F3ECE2]/12 space-y-2">
                  <div className="font-display text-xs tracking-[0.18em] uppercase text-[#B6A898]">
                    Map Legend
                  </div>
                  <div className="space-y-1.5 font-mono-metrics text-xs text-[#B6A898]">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-block w-2.5 h-2.5 bg-[#C84B31] rotate-45" />
                      <span>Active Chapter Objective</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#D4A359]" />
                      <span>Custom Brass Waypoint</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="inline-block w-2.5 h-2.5 bg-[#F3ECE2]" />
                      <span>Silas Vance (Heading)</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#6c341d] border border-[#F3ECE2]" />
                      <span>Cinder (Mustang)</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-[#F3ECE2]/12 font-mono-metrics text-[11px] text-[#B6A898]">
                Current Region: <span className="text-[#F3ECE2]">{hud.region.name}</span>
              </div>
            </aside>
          </div>
        ) : tab === 'compendium' ? (
          /* 100% Frontier Exploration & Completion Compendium */
          <div className="flex-1 min-h-0 overflow-y-auto frontier-scroll p-8 bg-[#171310]">
            <div className="max-w-4xl mx-auto space-y-6">
              <div className="p-5 bg-[#1E1916] border border-[#D4A359]/30 space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <div className="font-mono-metrics text-xs tracking-[0.22em] uppercase text-[#D4A359]">
                      Frontier Progress Meter
                    </div>
                    <h3 className="font-display text-2xl sm:text-3xl text-[#F3ECE2] mt-1">
                      Territory Completion
                    </h3>
                  </div>
                  <div className="text-right">
                    <div className="font-mono-metrics text-3xl sm:text-4xl font-semibold text-[#D4A359] leading-none">
                      {hud.completion.percent}%
                    </div>
                    <div className="font-mono-metrics text-[10px] tracking-[0.18em] uppercase text-[#B6A898] mt-1">
                      Overall Mastery
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="relative h-3.5 bg-[#14110F] border border-[#F3ECE2]/20 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#C84B31] via-[#D4A359] to-[#f0c778] transition-all duration-500 ease-out"
                      style={{ width: `${Math.max(0, Math.min(100, hud.completion.percent))}%` }}
                    />
                    <div className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-[#F3ECE2]/18" />
                    <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[#F3ECE2]/22" />
                    <div className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-[#F3ECE2]/18" />
                  </div>
                  <div className="flex items-center justify-between font-mono-metrics text-[10px] text-[#B6A898]">
                    <span>0%</span>
                    <span>Explore every town, bar, inn, hair saloon &amp; relic</span>
                    <span>100%</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  {
                    label: 'Frontier Regions Discovered',
                    done: hud.completion.regionsCount,
                    total: hud.completion.regionsTotal,
                    hint: 'Cinder Ridge, Hollow Creek, Drybone Gulch, Copper Wells, Silver Spur, Redrock, Ironwood',
                  },
                  {
                    label: 'Walkable Saloons, Inns & Hair Saloons',
                    done: hud.completion.interiorsCount,
                    total: hud.completion.interiorsTotal,
                    hint: 'Walk indoors through open doorways across all 3 towns',
                  },
                  {
                    label: 'Hidden Frontier Gold Relics (+$45 each)',
                    done: hud.completion.relicsCount,
                    total: hud.completion.relicsTotal,
                    hint: 'Look for spinning golden nuggets near banks, mines, missions, arches & trestles',
                  },
                  {
                    label: 'Story Campaign Chapters Completed',
                    done: hud.completion.chaptersCompleted,
                    total: hud.completion.chaptersTotal,
                    hint: 'Follow the Crimson Diamond & 3D Mission Beacon whenever ready',
                  },
                  {
                    label: 'Gunsmith Arsenal Collected',
                    done: hud.completion.weaponsOwned,
                    total: hud.completion.weaponsTotal,
                    hint: 'Schofield, Volcanic Pistol, Coach Shotgun, Winchester 1873 ([U] Shop)',
                  },
                  {
                    label: 'Frontier Stables Horses Owned',
                    done: hud.completion.horsesOwned,
                    total: hud.completion.horsesTotal,
                    hint: 'Cinder, Sunburst, Obsidian, Ghost White Arabian ([U] Shop)',
                  },
                  {
                    label: 'Frontier Milestones',
                    done:
                      (hud.completion.pokerHandsWon > 0 ? 1 : 0) +
                      (hud.completion.haircutsTaken > 0 ? 1 : 0) +
                      (hud.completion.trainRidesTaken > 0 ? 1 : 0),
                    total: 3,
                    hint: `Saloon Cards Won (${hud.completion.pokerHandsWon}) · Barber Trims (${hud.completion.haircutsTaken}) · Train Rides (${hud.completion.trainRidesTaken})`,
                  },
                  {
                    label: 'Townsfolk & Frontier Characters Met',
                    done: Math.min(25, hud.completion.npcsGreeted),
                    total: 25,
                    hint: 'Greet barkeeps, barbers, dealers, pianists & town citizens with [E] / [T]',
                  },
                ].map((row) => {
                  const pct = Math.min(100, Math.round((row.done / Math.max(1, row.total)) * 100));
                  return (
                    <div
                      key={row.label}
                      className="p-4 bg-[#1E1916] border border-[#F3ECE2]/12 space-y-2"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-display text-xs tracking-[0.12em] uppercase text-[#F3ECE2]">
                          {row.label}
                        </span>
                        <span className="font-mono-metrics text-xs text-[#D4A359]">
                          {row.done} / {row.total}
                        </span>
                      </div>
                      <div className="h-1.5 bg-[#14110F] overflow-hidden">
                        <div className="h-full bg-[#C84B31]" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="font-narrative text-xs text-[#B6A898] leading-snug">
                        {row.hint}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          /* Silas Vance's Literary Journal Tab */
          <div className="flex-1 min-h-0 overflow-y-auto frontier-scroll parchment-surface p-8 md:p-12">
            <div className="max-w-3xl mx-auto space-y-10">
              <div className="border-b border-[#4c3725]/30 pb-5">
                <div className="font-mono-metrics text-xs tracking-[0.24em] uppercase text-[#6b4d33]">
                  Field Ledger of Silas Vance · Autumn 1899
                </div>
                <h3 className="font-display text-3xl text-[#231811] mt-1">
                  Notes Along the Red Mesa Trail
                </h3>
              </div>

              {unlockedEntries.map((entry) => (
                <article key={entry.id} className="space-y-2.5 pb-7 border-b border-[#4c3725]/20">
                  <div className="font-mono-metrics text-xs tracking-[0.16em] uppercase text-[#7a4b2a]">
                    {entry.dateLabel}
                  </div>
                  <h4 className="font-display text-xl text-[#231811]">{entry.title}</h4>
                  <p className="font-narrative text-[17px] leading-[1.78] text-[#2e2219]">
                    {entry.body}
                  </p>
                </article>
              ))}

              {unlockedEntries.length < JOURNAL_ENTRIES.length && (
                <div className="font-narrative italic text-sm text-[#5c4736] pt-2">
                  Continue the story across Red Mesa Territory to unlock the remaining{' '}
                  {JOURNAL_ENTRIES.length - unlockedEntries.length} chapter entries.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
