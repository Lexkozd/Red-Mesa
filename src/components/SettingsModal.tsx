import React, { useEffect, useRef, useState } from 'react';
import { Layout, Monitor, Sliders, Volume2, VolumeX, X } from 'lucide-react';
import {
  DEFAULT_DYN_RES_STRENGTH,
  DEFAULT_MINIMAP_SIZE,
  DEFAULT_MINIMAP_ZOOM,
  DRAW_DISTANCE_STEP,
  DYN_RES_STRENGTH_STEP,
  MAX_DRAW_DISTANCE,
  MAX_DYN_RES_STRENGTH,
  MAX_MINIMAP_SIZE,
  MAX_MINIMAP_ZOOM,
  MINIMAP_SIZE_STEP,
  MINIMAP_ZOOM_STEP,
  MIN_DRAW_DISTANCE,
  MIN_DYN_RES_STRENGTH,
  MIN_MINIMAP_SIZE,
  MIN_MINIMAP_ZOOM,
  VIDEO_PRESETS,
  computeAdaptiveTreeLodDistance,
  computeTerrainDrawDistance,
  type AmbientOcclusionQuality,
  type GraphicsPreset,
  type LodQuality,
  type RtxQuality,
  type ShadowQuality,
  type VideoSettings,
} from '../engine/types';

interface SettingsModalProps {
  open: boolean;
  initialTab?: 'video' | 'ui' | 'audio' | 'controls';
  video: VideoSettings;
  muted: boolean;
  volume: number;
  musicVolume: number;
  onClose: () => void;
  onUpdateVideo: (partial: Partial<VideoSettings>) => void;
  onToggleMute: () => void;
  onVolumeChange: (v: number) => void;
  onMusicVolumeChange: (v: number) => void;
  onReturnToTitle?: () => void;
}

const CONTROL_GROUPS = [
  {
    heading: 'Riding & Movement',
    items: [
      ['Hold W / S', 'Ride forward (release to stop) · Brake / reverse'],
      ['A / D', 'Steer horse or strafe on foot'],
      ['Hold / Tap Shift', 'Canter · Tap in rhythm for Gallop'],
      ['Space', 'Jump on horseback or on foot'],
      ['V', 'Rear-Up (Bond Lv.2) · Skid-Stop (Bond Lv.3)'],
      ['E', 'Mount / dismount · Board Express Train · Talk'],
    ],
  },
  {
    heading: 'Towns, Shops & Rail',
    items: [
      ['X / ↑ ↓', 'Cycle NPC Interaction Option in Range (Dead Eye out of range)'],
      ['E', 'Execute Selected NPC Interaction · Mount · Board Train'],
      ['Tab', 'Open Weapon Selector Menu (Fists & Owned Firearms)'],
      ['1 – 5', '[1] Fists (Unarmed) · [2–5] Switch Owned Firearms'],
      ['B / F / G / H', 'Brush, Feed, Calm, or Whistle for horse'],
    ],
  },
  {
    heading: 'Combat & Dead Eye',
    items: [
      ['Left-Click', 'Punch (Unarmed) or Fire Weapon · Paint Dead Eye'],
      ['Right-Click / Q', 'Over-the-shoulder aim (firearms)'],
      ['X', 'Toggle Dead Eye slow motion (firearms)'],
      ['R', 'Reload firearm'],
    ],
  },
  {
    heading: 'Camera & Exploration',
    items: [
      ['P', 'Toggle Photo Mode Free-Fly Camera'],
      ['Hold Right-Click', 'Capture mouse & orbit camera freely in Photo Mode'],
      ['WASD / Space / C', 'Fly in Photo Mode · Shift boost · Scroll speed'],
      ['Scroll Wheel', 'Zoom camera on foot, horseback & aboard train'],
      ['Esc / M / O / C', 'Pause · Map · Settings · Cinema Mode'],
    ],
  },
];

interface NumericInputProps {
  value: number;
  min: number;
  max: number;
  decimals?: number;
  placeholder?: string;
  emptyMeansZero?: boolean;
  className?: string;
  onCommit: (nextValue: number) => void;
}

const NumericInput: React.FC<NumericInputProps> = ({
  value,
  min,
  max,
  decimals = 0,
  placeholder,
  emptyMeansZero = false,
  className = '',
  onCommit,
}) => {
  const formatVal = (v: number): string => {
    if (emptyMeansZero && v <= 0) return '';
    return decimals > 0 ? Number(v.toFixed(decimals)).toString() : String(Math.round(v));
  };

  const [draft, setDraft] = useState<string>(() => formatVal(value));
  const [focused, setFocused] = useState(false);
  const skipNextBlurRef = useRef(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatVal(value));
    }
  }, [value, focused, decimals, emptyMeansZero]);

  const commitDraft = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === '' || (emptyMeansZero && trimmed === '0')) {
      if (emptyMeansZero) {
        setDraft('');
        onCommit(0);
      } else {
        setDraft(formatVal(value));
      }
      return;
    }
    const parsed = decimals > 0 ? parseFloat(trimmed) : parseInt(trimmed, 10);
    if (!Number.isFinite(parsed)) {
      setDraft(formatVal(value));
      return;
    }
    if (emptyMeansZero && parsed <= 0) {
      setDraft('');
      onCommit(0);
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    const normalized = decimals > 0 ? Number(clamped.toFixed(decimals)) : Math.round(clamped);
    setDraft(formatVal(normalized));
    onCommit(normalized);
  };

  return (
    <input
      type="text"
      inputMode={decimals > 0 ? 'decimal' : 'numeric'}
      placeholder={placeholder}
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onBlur={() => {
        setFocused(false);
        if (skipNextBlurRef.current) {
          skipNextBlurRef.current = false;
          return;
        }
        commitDraft(draft);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          commitDraft(draft);
          skipNextBlurRef.current = true;
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(formatVal(value));
          skipNextBlurRef.current = true;
          e.currentTarget.blur();
        }
      }}
      onChange={(e) => {
        const next = e.target.value;
        const pattern = decimals > 0 ? /^\d*\.?\d*$/ : /^\d*$/;
        if (!pattern.test(next)) return;
        setDraft(next);
        const trimmed = next.trim();
        if (trimmed === '') {
          if (emptyMeansZero) onCommit(0);
          return;
        }
        if (decimals > 0 && trimmed.endsWith('.')) return;
        const parsed = decimals > 0 ? parseFloat(trimmed) : parseInt(trimmed, 10);
        if (Number.isFinite(parsed)) {
          if (emptyMeansZero && parsed === 0) {
            onCommit(0);
          } else if (parsed >= min && parsed <= max) {
            onCommit(decimals > 0 ? Number(parsed.toFixed(decimals)) : Math.round(parsed));
          }
        }
      }}
      className={className}
    />
  );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'video',
  video,
  muted,
  volume,
  musicVolume,
  onClose,
  onUpdateVideo,
  onToggleMute,
  onVolumeChange,
  onMusicVolumeChange,
  onReturnToTitle,
}) => {
  const [tab, setTab] = useState<'video' | 'ui' | 'audio' | 'controls'>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  if (!open) return null;

  const rawDrawDistance = Number.isFinite(video.drawDistance) ? video.drawDistance : 1800;
  const drawDistance = Math.max(
    MIN_DRAW_DISTANCE,
    Math.min(MAX_DRAW_DISTANCE, Math.round(rawDrawDistance))
  );
  const isFullMapDraw = drawDistance >= 5000;
  const terrainDrawDistance = computeTerrainDrawDistance(drawDistance);
  const activeLodQuality: LodQuality =
    video.lodQuality ?? (video.preset === 'custom' ? 'high' : video.preset);
  const adaptiveTreeLodDist = computeAdaptiveTreeLodDistance(drawDistance, activeLodQuality);
  const resPct = Math.round(video.resolutionScale * 100);
  const shadowMapSize = video.shadowMapSize ?? 1024;
  const shadowDist = video.shadowDistance ?? 80;
  const modelLodDist = video.modelLodDistance ?? 165;
  const grassDensity = Math.max(0, Math.min(100, Math.round(video.grassDensity ?? 85)));
  const minimapSize = Math.max(
    MIN_MINIMAP_SIZE,
    Math.min(
      MAX_MINIMAP_SIZE,
      Math.round(Number.isFinite(video.minimapSize) ? video.minimapSize : DEFAULT_MINIMAP_SIZE)
    )
  );
  const minimapZoom = Math.max(
    MIN_MINIMAP_ZOOM,
    Math.min(
      MAX_MINIMAP_ZOOM,
      Number(
        (Number.isFinite(video.minimapZoom) ? video.minimapZoom : DEFAULT_MINIMAP_ZOOM).toFixed(2)
      )
    )
  );
  const dynResStrength = Math.max(
    MIN_DYN_RES_STRENGTH,
    Math.min(
      MAX_DYN_RES_STRENGTH,
      Math.round(
        Number.isFinite(video.dynamicResolutionStrength)
          ? video.dynamicResolutionStrength
          : DEFAULT_DYN_RES_STRENGTH
      )
    )
  );
  const dynResMinFloorPct = Math.round(
    Math.max(0.25, video.resolutionScale * Math.max(0.35, 1 - dynResStrength / 100)) * 100
  );
  const ambientOcclusion: AmbientOcclusionQuality = video.ambientOcclusion ?? 'high';
  const rtxQuality: RtxQuality = video.rtxQuality ?? (video.rtxEnabled ? 'high' : 'off');
  const mouseSens = video.mouseSensitivity ?? 1.0;

  const pill = (active: boolean) =>
    `px-2.5 py-1 rounded-sm font-mono-metrics text-[11px] uppercase tracking-wider border transition-colors cursor-pointer ${
      active
        ? 'bg-[#C84B31] text-[#F3ECE2] border-[#e36c52]/70'
        : 'bg-[#14110F] text-[#B6A898] border-[#F3ECE2]/14 hover:text-[#F3ECE2] hover:border-[#F3ECE2]/30'
    }`;

  const numInput =
    'w-16 px-2 py-1 rounded-sm bg-[#14110F] border border-[#F3ECE2]/20 text-[#F3ECE2] font-mono-metrics text-xs text-right focus:outline-none focus:border-[#D4A359]';

  const sectionCard = 'rounded-sm border border-[#F3ECE2]/10 bg-[#14110F]/65 divide-y divide-[#F3ECE2]/8';
  const sectionTitle =
    'font-mono-metrics text-[10px] tracking-[0.24em] uppercase text-[#D4A359] mb-2';
  const rowCls = 'flex flex-col sm:flex-row sm:items-start justify-between gap-3 px-4 py-3.5';
  const labelCls = 'font-display text-xs tracking-[0.14em] uppercase text-[#F3ECE2]';
  const subCls = 'font-narrative text-xs text-[#A89A8A] mt-1 leading-relaxed max-w-xl';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#120F0D]/86 backdrop-blur-[3px] p-4 pointer-events-auto">
      <div className="hud-panel-solid w-[880px] max-w-[95vw] h-[620px] max-h-[88vh] flex flex-col rounded-sm border border-[#F3ECE2]/18 animate-modal-enter overflow-hidden shadow-2xl">
        {/* Clean Header & Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-[#F3ECE2]/12 bg-[#14110F]">
          <div className="flex items-center gap-6">
            <h2 className="font-display text-lg tracking-[0.18em] uppercase text-[#F3ECE2]">
              Settings
            </h2>
            <div className="flex items-center gap-1.5 pl-5 border-l border-[#F3ECE2]/12">
              {(
                [
                  ['video', 'Video', Monitor],
                  ['ui', 'UI Elements', Layout],
                  ['audio', 'Audio', Volume2],
                  ['controls', 'Controls', Sliders],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-display text-[11px] tracking-[0.16em] uppercase transition-colors cursor-pointer ${
                    tab === id
                      ? 'bg-[#D4A359]/18 text-[#F3ECE2] border border-[#D4A359]/50'
                      : 'text-[#B6A898] hover:text-[#F3ECE2] border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-sm text-[#B6A898] hover:text-[#F3ECE2] hover:bg-[#F3ECE2]/8 transition-colors cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-6 overflow-y-auto frontier-scroll flex-1 bg-[#1A1512]/95">
          {tab === 'video' && (
            <div className="space-y-5 max-w-3xl mx-auto">
              {/* Preset Strip */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 px-4 py-3.5 rounded-sm bg-[#14110F] border border-[#D4A359]/25">
                <div className="min-w-0">
                  <div className={labelCls}>Graphics Preset</div>
                  <div className={subCls}>
                    Applies a balanced profile across render resolution, unified draw distance, shadow quality,
                    grass density, and RTX post-processing in one click. Low and Medium favor smooth frame
                    pacing on integrated GPUs, while High and Ultra maximize visual fidelity across the 4.4 km
                    frontier. Adjusting any individual slider below automatically switches the preset to Custom
                    without overwriting your other choices.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0 pt-0.5">
                  {(['low', 'medium', 'high', 'ultra', 'custom'] as GraphicsPreset[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        onUpdateVideo(p === 'custom' ? { preset: 'custom' } : VIDEO_PRESETS[p])
                      }
                      className={pill(video.preset === p)}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              {/* 1. Display & Performance */}
              <div>
                <div className={sectionTitle}>Display &amp; Performance</div>
                <div className={sectionCard}>
                  {/* Render Scale */}
                  <div className="px-4 py-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className={labelCls}>Render Scale</div>
                        <div className={subCls}>
                          Sets the internal 3D rendering resolution as a percentage of your browser viewport
                          (25% – 200%) while keeping HUD text and menus crisp at native resolution. Under the
                          hood this scales the WebGL pixel ratio before final display, so values above 100%
                          act as crisp supersampling anti-aliasing. This is the single largest lever on GPU
                          fill-rate and FPS—lowering from 100% to 75% cuts shaded pixels nearly in half.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 shrink-0 pt-0.5">
                        {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => onUpdateVideo({ resolutionScale: s })}
                            className={pill(Math.abs(video.resolutionScale - s) < 0.02)}
                          >
                            {Math.round(s * 100)}%
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2.5">
                      <input
                        type="range"
                        min={25}
                        max={200}
                        step={1}
                        value={resPct}
                        onChange={(e) =>
                          onUpdateVideo({
                            resolutionScale: Math.max(0.25, Math.min(2.0, parseInt(e.target.value, 10) / 100)),
                          })
                        }
                        className="w-40 accent-[#D4A359] cursor-pointer"
                      />
                      <NumericInput
                        value={resPct}
                        min={25}
                        max={200}
                        onCommit={(v) => onUpdateVideo({ resolutionScale: v / 100 })}
                        className={numInput}
                      />
                      <span className="font-mono-metrics text-xs text-[#D4A359] w-11 text-right">
                        {resPct}%
                      </span>
                    </div>
                  </div>

                  {/* FPS Cap */}
                  <div className="px-4 py-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className={labelCls}>Frame Rate Limit</div>
                        <div className={subCls}>
                          Caps the maximum number of rendered frames per second anywhere from 5 to 360 FPS, or
                          leaves rendering uncapped (Unlimited) to match your display refresh rate. The engine
                          paces its render loop against this target without slowing down simulation physics.
                          Setting a steady cap like 60 FPS reduces GPU heat, fan noise, and micro-stutter on
                          laptops when you do not need uncapped throughput.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 shrink-0 pt-0.5">
                        {[0, 30, 45, 60, 90, 120, 144, 240].map((cap) => (
                          <button
                            key={cap}
                            type="button"
                            onClick={() => onUpdateVideo({ fpsLimit: cap })}
                            className={pill(video.fpsLimit === cap)}
                          >
                            {cap === 0 ? 'Unlim' : cap}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2.5">
                      <input
                        type="range"
                        min={5}
                        max={365}
                        step={1}
                        value={video.fpsLimit === 0 ? 365 : Math.min(360, Math.max(5, video.fpsLimit))}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          onUpdateVideo({ fpsLimit: v > 360 ? 0 : Math.max(5, Math.min(360, v)) });
                        }}
                        className="w-40 accent-[#D4A359] cursor-pointer"
                      />
                      <NumericInput
                        value={video.fpsLimit}
                        min={5}
                        max={360}
                        placeholder="Unlim"
                        emptyMeansZero
                        onCommit={(v) => onUpdateVideo({ fpsLimit: v })}
                        className={numInput}
                      />
                      <span className="font-mono-metrics text-xs text-[#D4A359] w-16 text-right">
                        {video.fpsLimit > 0 ? `${video.fpsLimit} FPS` : 'Unlim'}
                      </span>
                    </div>
                  </div>

                  {/* Dynamic Resolution & Strength */}
                  <div className="px-4 py-3.5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className={labelCls}>Dynamic Resolution</div>
                        <div className={subCls}>
                          Automatically lowers internal 3D resolution during heavy scenes—such as rainstorms,
                          town shootouts, or wide canyon vistas—and smoothly restores sharpness once frame
                          times recover. Under the hood the engine monitors rolling frame time and steps the
                          pixel ratio down before stutters occur. Recommended On for weaker GPUs to hold steady
                          FPS without manually lowering Render Scale.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onUpdateVideo({ dynamicResolution: !video.dynamicResolution })}
                        className={`${pill(!!video.dynamicResolution)} shrink-0`}
                      >
                        {video.dynamicResolution ? 'On' : 'Off'}
                      </button>
                    </div>

                    <div
                      className={`pl-3 border-l-2 space-y-2 transition-opacity ${
                        video.dynamicResolution
                          ? 'border-[#D4A359]/60 opacity-100'
                          : 'border-[#F3ECE2]/12 opacity-65'
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <div className="font-display text-[11px] tracking-[0.14em] uppercase text-[#F3ECE2]">
                            Dynamic Resolution Strength
                          </div>
                          <div className={subCls}>
                            Controls how aggressively Dynamic Resolution is allowed to drop below your base
                            Render Scale (10% – 60%) and how quickly it reacts to frame-time spikes. Lower
                            strength preserves sharper detail with mild FPS protection, while higher strength
                            gives the scaler deeper headroom to rescue frame rate during demanding scenes.
                          </div>
                        </div>
                        <span className="font-mono-metrics text-xs text-[#D4A359] whitespace-nowrap">
                          {dynResStrength}% drop · Floor {dynResMinFloorPct}%
                        </span>
                      </div>
                      <div className="flex items-center justify-end gap-2.5">
                        <span className="font-mono-metrics text-[10px] text-[#A89A8A]">
                          {MIN_DYN_RES_STRENGTH}%
                        </span>
                        <input
                          type="range"
                          min={MIN_DYN_RES_STRENGTH}
                          max={MAX_DYN_RES_STRENGTH}
                          step={DYN_RES_STRENGTH_STEP}
                          value={dynResStrength}
                          onChange={(e) => {
                            const v = parseInt(e.target.value, 10);
                            if (!Number.isNaN(v)) {
                              onUpdateVideo({
                                dynamicResolutionStrength: Math.max(
                                  MIN_DYN_RES_STRENGTH,
                                  Math.min(MAX_DYN_RES_STRENGTH, v)
                                ),
                              });
                            }
                          }}
                          className="w-40 accent-[#D4A359] cursor-pointer"
                        />
                        <span className="font-mono-metrics text-[10px] text-[#A89A8A]">
                          {MAX_DYN_RES_STRENGTH}%
                        </span>
                        <NumericInput
                          value={dynResStrength}
                          min={MIN_DYN_RES_STRENGTH}
                          max={MAX_DYN_RES_STRENGTH}
                          onCommit={(v) => onUpdateVideo({ dynamicResolutionStrength: v })}
                          className={numInput}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Camera Culling */}
                  <div className={rowCls}>
                    <div className="min-w-0">
                      <div className={labelCls}>Camera Culling</div>
                      <div className={subCls}>
                        Skips rendering terrain chunks, buildings, forests, trains, and NPCs that lie behind
                        the camera or beyond your Draw Distance cutoff. Each frame tests lightweight precomputed
                        bounding spheres and chunk boxes against the camera frustum with zero memory allocations.
                        Leaving this On provides a massive CPU and GPU speedup with virtually no visual difference
                        during normal gameplay.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateVideo({ cameraCulling: !video.cameraCulling })}
                      className={`${pill(video.cameraCulling)} shrink-0`}
                    >
                      {video.cameraCulling ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>
              </div>

              {/* 2. World, Draw Distance & LOD */}
              <div>
                <div className={sectionTitle}>World &amp; Render Distance</div>
                <div className={sectionCard}>
                  {/* Unified Unturned-style Draw Distance */}
                  <div className="px-4 py-3.5 space-y-2.5 bg-[#D4A359]/[0.03]">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <div className={labelCls}>Draw Distance</div>
                          {isFullMapDraw && (
                            <span className="px-1.5 py-0.5 rounded-sm bg-[#D4A359]/20 border border-[#D4A359]/60 font-mono-metrics text-[10px] uppercase tracking-wider text-[#D4A359]">
                              Full Map
                            </span>
                          )}
                        </div>
                        <div className={subCls}>
                          Master visibility radius controlling how far buildings, every forest tree, rock
                          formations, props, trains, stations, NPCs, rain sheets, and particles load around the
                          camera (180 m – 6500 m, covering beyond the full 4.4 km map diagonal). On clear days,
                          skies remain crisp and unclouded all the way across the frontier, while rain, overcast
                          haze, and sandstorms naturally limit visibility according to storm heaviness. At
                          shorter ranges chunked terrain streams slightly further (~{terrainDrawDistance} m)
                          into gentle horizon fog, cutting draw calls for big FPS gains.
                        </div>
                      </div>
                      <span className="font-mono-metrics text-xs text-[#D4A359] whitespace-nowrap">
                        {drawDistance} m{isFullMapDraw ? ' · Full Map' : ` · Terrain ~${terrainDrawDistance} m`}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono-metrics text-[10px] text-[#A89A8A] whitespace-nowrap">
                        {MIN_DRAW_DISTANCE} m
                      </span>
                      <input
                        type="range"
                        min={MIN_DRAW_DISTANCE}
                        max={MAX_DRAW_DISTANCE}
                        step={DRAW_DISTANCE_STEP}
                        value={drawDistance}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          if (!Number.isNaN(v)) {
                            onUpdateVideo({
                              drawDistance: Math.max(MIN_DRAW_DISTANCE, Math.min(MAX_DRAW_DISTANCE, v)),
                            });
                          }
                        }}
                        className="flex-1 accent-[#D4A359] cursor-pointer"
                      />
                      <span className="font-mono-metrics text-[10px] text-[#A89A8A] whitespace-nowrap">
                        {MAX_DRAW_DISTANCE} m
                      </span>
                      <NumericInput
                        value={drawDistance}
                        min={MIN_DRAW_DISTANCE}
                        max={MAX_DRAW_DISTANCE}
                        onCommit={(v) => onUpdateVideo({ drawDistance: v })}
                        className={numInput}
                      />
                    </div>
                  </div>

                  {/* Model & Adaptive Tree LOD */}
                  <div className="px-4 py-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className={labelCls}>Model &amp; Adaptive Tree LOD</div>
                        <div className={subCls}>
                          Controls texture filtering, environmental effects quality, and when distant 3D
                          buildings, props, and pine trees simplify into lightweight silhouettes. Tree LOD
                          distance now scales automatically from your Draw Distance (currently{' '}
                          {activeLodQuality === 'ultra'
                            ? `100% 3D trees out to ${adaptiveTreeLodDist} m`
                            : `3D trees up to ${adaptiveTreeLodDist} m, then 2D billboards`})
                          so every tree in range stays loaded. Higher tiers sharpen distant detail at a
                          moderate GPU vertex and texture-bandwidth cost.
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 pt-0.5">
                        {(['low', 'medium', 'high', 'ultra'] as LodQuality[]).map((lq) => (
                          <button
                            key={lq}
                            type="button"
                            onClick={() =>
                              onUpdateVideo({
                                lodQuality: lq,
                                modelLodDistance:
                                  lq === 'low' ? 65 : lq === 'medium' ? 105 : lq === 'high' ? 165 : 260,
                              })
                            }
                            className={pill(activeLodQuality === lq)}
                          >
                            {lq}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                      <span className="font-mono-metrics text-[11px] text-[#B6A898]">
                        Adaptive 3D Trees:{' '}
                        <span className="text-[#D4A359]">
                          {activeLodQuality === 'ultra'
                            ? `All 3D (${adaptiveTreeLodDist} m)`
                            : `${adaptiveTreeLodDist} m`}
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-metrics text-[11px] uppercase text-[#B6A898]">
                          Model LOD:
                        </span>
                        <input
                          type="range"
                          min={35}
                          max={600}
                          step={5}
                          value={modelLodDist}
                          onChange={(e) => onUpdateVideo({ modelLodDistance: parseInt(e.target.value, 10) })}
                          className="w-32 accent-[#D4A359] cursor-pointer"
                        />
                        <NumericInput
                          value={modelLodDist}
                          min={35}
                          max={600}
                          onCommit={(v) => onUpdateVideo({ modelLodDistance: v })}
                          className={numInput}
                        />
                        <span className="font-mono-metrics text-xs text-[#D4A359] w-11 text-right">
                          {modelLodDist}m
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* World Grass Density */}
                  <div className="px-4 py-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className={labelCls}>Grass Density</div>
                        <div className={subCls}>
                          Sets what percentage of instanced prairie grass tufts render across meadows, creek
                          banks, and plains within your Draw Distance (currently{' '}
                          {grassDensity === 0
                            ? '0% — all grass disabled'
                            : `${grassDensity}% active`}
                          ). Grass uses wind-animated GPU instancing, so dense fields look lush and kinetic
                          while riding across Hollow Creek or Silver Spur. Lowering or disabling grass frees
                          substantial vertex and alpha-overdraw performance on slower GPUs.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 shrink-0 pt-0.5">
                        {[
                          [0, 'Off'],
                          [25, '25%'],
                          [50, '50%'],
                          [75, '75%'],
                          [100, '100%'],
                        ].map(([pct, label]) => (
                          <button
                            key={String(pct)}
                            type="button"
                            onClick={() => onUpdateVideo({ grassDensity: Number(pct) })}
                            className={pill(grassDensity === Number(pct))}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2.5">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={grassDensity}
                        onChange={(e) =>
                          onUpdateVideo({
                            grassDensity: Math.max(0, Math.min(100, parseInt(e.target.value, 10))),
                          })
                        }
                        className="w-36 accent-[#D4A359] cursor-pointer"
                      />
                      <span className="font-mono-metrics text-xs text-[#D4A359] w-11 text-right">
                        {grassDensity}%
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Lighting & Shadows */}
              <div>
                <div className={sectionTitle}>Lighting &amp; Shadows</div>
                <div className={sectionCard}>
                  <div className="px-4 py-3.5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className={labelCls}>Sun Shadows</div>
                        <div className={subCls}>
                          Controls real-time directional sunlight and moonlight shadows cast by buildings,
                          trains, trees, horses, and characters. Turning shadows Off falls back to fast soft
                          contact blobs beneath Silas and Cinder, while Low through Ultra increase shadow
                          filtering quality and update cadence. Shadow rendering performs an extra depth pass
                          each frame, so lowering Map Resolution or Cascade Range yields quick FPS gains.
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 pt-0.5">
                        {(
                          [
                            ['off', 'Off'],
                            ['low', 'Low'],
                            ['medium', 'Med'],
                            ['ultra', 'Ultra'],
                          ] as [ShadowQuality, string][]
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              onUpdateVideo({
                                shadowQuality: id,
                                shadowMapSize: id === 'low' ? 512 : id === 'ultra' ? 2048 : 1024,
                                shadowDistance: id === 'low' ? 58 : id === 'ultra' ? 120 : 80,
                              })
                            }
                            className={pill(video.shadowQuality === id)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {video.shadowQuality !== 'off' && (
                      <div className="pl-3 border-l-2 border-[#D4A359]/35 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="font-display text-[11px] tracking-[0.14em] uppercase text-[#F3ECE2]">
                              Shadow Map Resolution
                            </div>
                            <div className={subCls}>
                              Sets the pixel dimensions (256 – 4096) of the sun shadow texture. Larger maps
                              eliminate jagged stair-stepping along porch posts and wagon wheels, while 512 or
                              1024 saves GPU memory bandwidth and shadow-pass time.
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1 shrink-0">
                            {[256, 512, 1024, 2048, 4096].map((sz) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => onUpdateVideo({ shadowMapSize: sz })}
                                className={pill(shadowMapSize === sz)}
                              >
                                {sz}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="font-display text-[11px] tracking-[0.14em] uppercase text-[#F3ECE2]">
                              Shadow Cascade Range
                            </div>
                            <div className={subCls}>
                              Controls how many meters around the player receive real-time sun shadows (35 m –
                              240 m). Shorter ranges concentrate shadow texels right around Silas for crisper
                              edges and faster rendering, while longer ranges keep distant storefronts shadowed.
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <input
                              type="range"
                              min={35}
                              max={240}
                              step={5}
                              value={shadowDist}
                              onChange={(e) => onUpdateVideo({ shadowDistance: parseInt(e.target.value, 10) })}
                              className="w-28 accent-[#D4A359] cursor-pointer"
                            />
                            <NumericInput
                              value={shadowDist}
                              min={35}
                              max={240}
                              onCommit={(v) => onUpdateVideo({ shadowDistance: v })}
                              className={numInput}
                            />
                            <span className="font-mono-metrics text-xs text-[#D4A359] w-11 text-right">
                              {shadowDist}m
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Ambient Occlusion */}
                  <div className={rowCls}>
                    <div className="min-w-0">
                      <div className={labelCls}>Ambient Occlusion</div>
                      <div className={subCls}>
                        Adds soft screen-space contact shadows in corners, porch overhangs, beneath
                        buildings, tree bases, wagons, and locomotive wheels so grounded objects feel solid
                        and dimensional. Runs a depth-based horizon shader independently of RTX—6 samples on
                        Low and 12 samples on High—fading cleanly before the sky dome. Turning Ambient
                        Occlusion Off alongside RTX bypasses post-processing completely for a direct
                        single-pass WebGL render and higher GPU FPS.
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                      {(
                        [
                          ['off', 'Off'],
                          ['low', 'Low'],
                          ['high', 'High'],
                        ] as [AmbientOcclusionQuality, string][]
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onUpdateVideo({ ambientOcclusion: id })}
                          className={pill(ambientOcclusion === id)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={rowCls}>
                    <div className="min-w-0">
                      <div className={labelCls}>RTX Ray-Traced Lighting</div>
                      <div className={subCls}>
                        Controls screen-space global illumination, reflections, volumetric god-rays, and HDR
                        bloom across five tiers. Low enables lightweight GI bounce and 4-step reflections;
                        Medium adds 8-step reflections, soft god-rays, and balanced bloom; High delivers
                        14-step reflections, full volumetric god-rays, and warm night light-spill; Ultra
                        pushes 22-step high-precision reflections, deep global illumination, rich night
                        lighting, and cinema bloom. Setting Off alongside Ambient Occlusion Off bypasses
                        post-processing completely for maximum raw FPS.
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 shrink-0 pt-0.5">
                      {(
                        [
                          ['off', 'Off'],
                          ['low', 'Low'],
                          ['medium', 'Medium'],
                          ['high', 'High'],
                          ['ultra', 'Ultra'],
                        ] as [RtxQuality, string][]
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() =>
                            onUpdateVideo({ rtxQuality: id, rtxEnabled: id !== 'off' })
                          }
                          className={pill(rtxQuality === id)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. Camera & Feel */}
              <div>
                <div className={sectionTitle}>Camera &amp; Feel</div>
                <div className={sectionCard}>
                  <div className={rowCls}>
                    <div className="min-w-0">
                      <div className={labelCls}>Field of View</div>
                      <div className={subCls}>
                        Sets the base vertical camera viewing angle from tight telephoto (35°) to ultra-wide
                        panoramic (110°). Aiming down sights and sprinting on horseback dynamically offset
                        around this baseline for cinematic framing. Very wide FOV angles show more of the
                        world inside the frustum simultaneously, which can slightly increase GPU draw load.
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
                      <input
                        type="range"
                        min={35}
                        max={110}
                        step={1}
                        value={video.baseFov}
                        onChange={(e) => onUpdateVideo({ baseFov: parseInt(e.target.value, 10) })}
                        className="w-36 accent-[#D4A359] cursor-pointer"
                      />
                      <NumericInput
                        value={video.baseFov}
                        min={35}
                        max={110}
                        onCommit={(v) => onUpdateVideo({ baseFov: v })}
                        className={numInput}
                      />
                      <span className="font-mono-metrics text-xs text-[#D4A359] w-11 text-right">
                        {video.baseFov}°
                      </span>
                    </div>
                  </div>

                  <div className={rowCls}>
                    <div className="min-w-0">
                      <div className={labelCls}>Mouse Sensitivity</div>
                      <div className={subCls}>
                        Scales horizontal and vertical pointer-look speed across on-foot exploration,
                        horseback riding, Dead Eye aiming, train vistas, and Photo Mode orbit look (0.25× –
                        3.00×). Higher multipliers let you sweep the horizon with smaller wrist motions, while
                        lower values make precise revolver headshots easier. Purely an input multiplier with
                        zero impact on FPS.
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
                      <input
                        type="range"
                        min={0.25}
                        max={3.0}
                        step={0.05}
                        value={mouseSens}
                        onChange={(e) => onUpdateVideo({ mouseSensitivity: parseFloat(e.target.value) })}
                        className="w-36 accent-[#D4A359] cursor-pointer"
                      />
                      <NumericInput
                        value={mouseSens}
                        min={0.25}
                        max={3.0}
                        decimals={2}
                        onCommit={(v) => onUpdateVideo({ mouseSensitivity: v })}
                        className={numInput}
                      />
                      <span className="font-mono-metrics text-xs text-[#D4A359] w-11 text-right">
                        {mouseSens.toFixed(2)}×
                      </span>
                    </div>
                  </div>

                  <div className={rowCls}>
                    <div className="min-w-0">
                      <div className={labelCls}>Reduced Camera Motion</div>
                      <div className={subCls}>
                        Dampens weapon recoil kick, gallop head-bob, tight horseback turn banking, and dynamic
                        speed FOV sway for a calmer, more stable camera. Keeps aim tracking and riding physics
                        identical while smoothing rapid camera impulses for comfort during long sessions. Has
                        no performance cost.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateVideo({ reducedMotion: !video.reducedMotion })}
                      className={`${pill(video.reducedMotion)} shrink-0`}
                    >
                      {video.reducedMotion ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'ui' && (
            <div className="space-y-5 max-w-3xl mx-auto">
              {/* 1. Minimap & Radar */}
              <div>
                <div className={sectionTitle}>Minimap &amp; Frontier Radar</div>
                <div className={sectionCard}>
                  {/* Minimap Size */}
                  <div className="px-4 py-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className={labelCls}>Minimap Size</div>
                        <div className={subCls}>
                          Adjusts the on-screen diameter of the circular bottom-left frontier radar from
                          compact (120 px) to oversized (280 px), scaling the compass rim, overhead satellite
                          frame, trains, and markers proportionally. Resizing updates the radar backing canvas
                          cleanly at your display pixel ratio so roads and waypoints stay sharp at every size.
                          Has negligible FPS impact while letting you trade screen space for easier navigation.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 shrink-0 pt-0.5">
                        {[
                          [136, 'Small'],
                          [176, 'Default'],
                          [224, 'Large'],
                          [280, 'XL'],
                        ].map(([px, label]) => (
                          <button
                            key={String(px)}
                            type="button"
                            onClick={() => onUpdateVideo({ minimapSize: Number(px) })}
                            className={pill(minimapSize === Number(px))}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2.5">
                      <span className="font-mono-metrics text-[10px] text-[#A89A8A]">
                        {MIN_MINIMAP_SIZE} px
                      </span>
                      <input
                        type="range"
                        min={MIN_MINIMAP_SIZE}
                        max={MAX_MINIMAP_SIZE}
                        step={MINIMAP_SIZE_STEP}
                        value={minimapSize}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          if (!Number.isNaN(v)) {
                            onUpdateVideo({
                              minimapSize: Math.max(MIN_MINIMAP_SIZE, Math.min(MAX_MINIMAP_SIZE, v)),
                            });
                          }
                        }}
                        className="w-40 accent-[#D4A359] cursor-pointer"
                      />
                      <span className="font-mono-metrics text-[10px] text-[#A89A8A]">
                        {MAX_MINIMAP_SIZE} px
                      </span>
                      <NumericInput
                        value={minimapSize}
                        min={MIN_MINIMAP_SIZE}
                        max={MAX_MINIMAP_SIZE}
                        onCommit={(v) => onUpdateVideo({ minimapSize: v })}
                        className={numInput}
                      />
                      <span className="font-mono-metrics text-xs text-[#D4A359] w-14 text-right">
                        {minimapSize} px
                      </span>
                    </div>
                  </div>

                  {/* Minimap Zoom */}
                  <div className="px-4 py-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className={labelCls}>Minimap Zoom</div>
                        <div className={subCls}>
                          Zooms the live world map scale inside the circular minimap (0.50× – 2.50×) without
                          changing the minimap&apos;s UI pixel size. Higher zoom magnifies nearby town streets,
                          station platforms, doorways, and close-range hostiles, while lower zoom pulls back to
                          reveal a wider frontier radar radius of trails, rivers, and approaching trains. Purely
                          a 2D canvas projection scale with zero effect on 3D FPS.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 shrink-0 pt-0.5">
                        {[
                          [0.75, '0.75×'],
                          [1.0, '1.0×'],
                          [1.5, '1.5×'],
                          [2.0, '2.0×'],
                        ].map(([z, label]) => (
                          <button
                            key={String(z)}
                            type="button"
                            onClick={() => onUpdateVideo({ minimapZoom: Number(z) })}
                            className={pill(Math.abs(minimapZoom - Number(z)) < 0.02)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2.5">
                      <span className="font-mono-metrics text-[10px] text-[#A89A8A]">
                        {MIN_MINIMAP_ZOOM.toFixed(2)}×
                      </span>
                      <input
                        type="range"
                        min={MIN_MINIMAP_ZOOM}
                        max={MAX_MINIMAP_ZOOM}
                        step={MINIMAP_ZOOM_STEP}
                        value={minimapZoom}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isNaN(v)) {
                            onUpdateVideo({
                              minimapZoom: Math.max(
                                MIN_MINIMAP_ZOOM,
                                Math.min(MAX_MINIMAP_ZOOM, Number(v.toFixed(2)))
                              ),
                            });
                          }
                        }}
                        className="w-40 accent-[#D4A359] cursor-pointer"
                      />
                      <span className="font-mono-metrics text-[10px] text-[#A89A8A]">
                        {MAX_MINIMAP_ZOOM.toFixed(2)}×
                      </span>
                      <NumericInput
                        value={minimapZoom}
                        min={MIN_MINIMAP_ZOOM}
                        max={MAX_MINIMAP_ZOOM}
                        decimals={2}
                        onCommit={(v) => onUpdateVideo({ minimapZoom: v })}
                        className={numInput}
                      />
                      <span className="font-mono-metrics text-xs text-[#D4A359] w-14 text-right">
                        {minimapZoom.toFixed(2)}×
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. HUD Telemetry */}
              <div>
                <div className={sectionTitle}>HUD Telemetry</div>
                <div className={sectionCard}>
                  <div className={rowCls}>
                    <div className="min-w-0">
                      <div className={labelCls}>FPS Overlay</div>
                      <div className={subCls}>
                        Displays a compact live telemetry badge in the top-right corner showing frame rate
                        (FPS), total frame time in milliseconds, main-thread CPU cost, and active dynamic
                        resolution percentage. Updates directly on the DOM every 120 ms without triggering
                        React re-renders, so its performance cost is negligible. Useful for tuning Draw
                        Distance, Ambient Occlusion, and shadows to hit your preferred frame-time target.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateVideo({ showFps: !video.showFps })}
                      className={`${pill(video.showFps)} shrink-0`}
                    >
                      {video.showFps ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'audio' && (
            <div className="max-w-2xl mx-auto">
              <div className={sectionTitle}>Sound &amp; Music</div>
              <div className={sectionCard}>
                <div className={rowCls}>
                  <div className="min-w-0">
                    <div className={labelCls}>Frontier Audio</div>
                    <div className={subCls}>
                      Instantly mutes or unmutes all procedural Web Audio synthesis and music playback,
                      including steam locomotives, hoofbeats, canyon wind, rainfall, and revolver gunplay.
                      Silencing audio pauses output gain cleanly without losing your saved volume levels.
                    </div>
                  </div>
                  <button type="button" onClick={onToggleMute} className={`${pill(!muted)} shrink-0`}>
                    <span className="flex items-center gap-1.5">
                      {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      {muted ? 'Muted' : 'Active'}
                    </span>
                  </button>
                </div>

                <div className={rowCls}>
                  <div className="min-w-0">
                    <div className={labelCls}>Master Volume</div>
                    <div className={subCls}>
                      Controls the overall loudness of all frontier sound effects—galloping hooves, saloon
                      chatter, steam whistles, distant thunderstorms, and gunfire. Applied live through the
                      audio engine's master gain bus with zero performance overhead.
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={muted ? 0 : Math.round(volume * 100)}
                      onChange={(e) => onVolumeChange(parseInt(e.target.value, 10) / 100)}
                      className="w-36 accent-[#D4A359] cursor-pointer"
                    />
                    <NumericInput
                      value={muted ? 0 : Math.round(volume * 100)}
                      min={0}
                      max={100}
                      onCommit={(v) => onVolumeChange(v / 100)}
                      className={numInput}
                    />
                    <span className="font-mono-metrics text-xs text-[#D4A359] w-10 text-right">
                      {muted ? '0%' : `${Math.round(volume * 100)}%`}
                    </span>
                  </div>
                </div>

                <div className={rowCls}>
                  <div className="min-w-0">
                    <div className={labelCls}>Ambient Soundtrack</div>
                    <div className={subCls}>
                      Adjusts the volume of the “Walk in the Wild” open-world acoustic score independently of
                      environmental effects and gunplay. Set to 0% if you prefer pure natural ambience of
                      wind, creek water, and distant steam trains across the territory.
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={muted ? 0 : Math.round(musicVolume * 100)}
                      onChange={(e) => onMusicVolumeChange(parseInt(e.target.value, 10) / 100)}
                      className="w-36 accent-[#D4A359] cursor-pointer"
                    />
                    <NumericInput
                      value={muted ? 0 : Math.round(musicVolume * 100)}
                      min={0}
                      max={100}
                      onCommit={(v) => onMusicVolumeChange(v / 100)}
                      className={numInput}
                    />
                    <span className="font-mono-metrics text-xs text-[#D4A359] w-10 text-right">
                      {muted ? '0%' : `${Math.round(musicVolume * 100)}%`}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'controls' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-3xl mx-auto">
              {CONTROL_GROUPS.map((grp) => (
                <div key={grp.heading} className="rounded-sm border border-[#F3ECE2]/10 bg-[#14110F]/65 p-4">
                  <h3 className="font-mono-metrics text-[10px] tracking-[0.22em] uppercase text-[#D4A359] pb-2 border-b border-[#F3ECE2]/10 mb-3">
                    {grp.heading}
                  </h3>
                  <dl className="space-y-2.5">
                    {grp.items.map(([key, desc]) => (
                      <div key={key} className="flex items-start justify-between gap-3 text-sm">
                        <dt className="px-1.5 py-0.5 rounded-sm bg-[#F3ECE2]/8 border border-[#F3ECE2]/12 font-mono-metrics text-[11px] text-[#F3ECE2] whitespace-nowrap shrink-0">
                          {key}
                        </dt>
                        <dd className="font-narrative text-[13px] text-[#B6A898] text-right leading-snug">
                          {desc}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Clean Footer */}
        <div className="flex items-center justify-between px-6 py-3.5 border-t border-[#F3ECE2]/12 bg-[#14110F]">
          <span className="font-mono-metrics text-[11px] text-[#A89A8A]">
            Applied live · Auto-saved
          </span>
          <div className="flex items-center gap-4">
            {onReturnToTitle && (
              <button
                type="button"
                onClick={onReturnToTitle}
                className="font-mono-metrics text-[11px] uppercase tracking-[0.16em] text-[#B6A898] hover:text-[#C84B31] transition-colors cursor-pointer"
              >
                Main Menu
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-sm bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2] font-display text-xs tracking-[0.18em] uppercase transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
