import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  CloudRain,
  EyeOff,
  Grid,
  Hand,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Shield,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { WEAPONS, type WeaponId } from '../engine/economy';
import { WORLD_HALF, WORLD_SIZE } from '../engine/terrain';
import {
  DEFAULT_MINIMAP_SIZE,
  DEFAULT_MINIMAP_ZOOM,
  DRAW_DISTANCE_STEP,
  MAX_DRAW_DISTANCE,
  MAX_MINIMAP_SIZE,
  MAX_MINIMAP_ZOOM,
  MIN_DRAW_DISTANCE,
  MIN_MINIMAP_SIZE,
  MIN_MINIMAP_ZOOM,
  type EquippedSlot,
  type FastHudFrame,
  type GameHudSnapshot,
  type PhotoFilterId,
  type PhotoModeState,
  type TimeOfDay,
  type WeatherType,
} from '../engine/types';

interface HudOverlayProps {
  hud: GameHudSnapshot;
  subscribeFastHud?: (cb: (frame: FastHudFrame) => void) => () => void;
  overheadMapCanvas?: HTMLCanvasElement | null;
  onOpenMap: () => void;
  onOpenShop?: () => void;
  onOpenSettings: () => void;
  onSelectWeaponSlot?: (slot: EquippedSlot) => void;
  onCloseWeaponWheel?: () => void;
  onToggleCinema: () => void;
  onTogglePhotoMode: () => void;
  onUpdatePhotoState: (partial: Partial<PhotoModeState>) => void;
  onResetPhotoState: () => void;
  onCapturePhoto: () => Promise<void> | void;
  onSetTimeOfDay: (tod: TimeOfDay) => void;
  onSetWeather: (w: WeatherType) => void;
  onToggleMute: () => void;
  onRespawn: () => void;
}

const PHOTO_FILTERS: { id: PhotoFilterId; label: string }[] = [
  { id: 'none', label: 'Natural' },
  { id: 'western', label: 'Western' },
  { id: 'golden', label: 'Golden' },
  { id: 'noir', label: 'Noir' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'vivid', label: 'Vivid' },
];

const TIME_OPTIONS: { id: TimeOfDay; label: string }[] = [
  { id: 'dawn', label: 'Dawn' },
  { id: 'noon', label: 'Noon' },
  { id: 'golden', label: 'Golden' },
  { id: 'twilight', label: 'Night' },
];

const WEATHER_OPTIONS: { id: WeatherType; label: string }[] = [
  { id: 'clear', label: 'Clear' },
  { id: 'overcast', label: 'Cloudy' },
  { id: 'rain', label: 'Rain' },
  { id: 'dust', label: 'Dust' },
];

const GAIT_LABELS: Record<GameHudSnapshot['gait'], string> = {
  halt: 'Halt',
  walk: 'Walk',
  trot: 'Trot',
  canter: 'Canter',
  gallop: 'Gallop',
};

const CARDINALS: { deg: number; label: string; major: boolean }[] = [
  { deg: 0, label: 'N', major: true },
  { deg: 45, label: 'NE', major: false },
  { deg: 90, label: 'E', major: true },
  { deg: 135, label: 'SE', major: false },
  { deg: 180, label: 'S', major: true },
  { deg: 225, label: 'SW', major: false },
  { deg: 270, label: 'W', major: true },
  { deg: 315, label: 'NW', major: false },
];

function drawCompassCanvas(canvas: HTMLCanvasElement, f: FastHudFrame) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = 560;
  const h = 44;
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // Dark editorial tape backing
  ctx.fillStyle = 'rgba(20, 17, 15, 0.8)';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(243, 236, 226, 0.18)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);

  // Center caret line
  ctx.strokeStyle = 'rgba(212, 163, 89, 0.65)';
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.stroke();

  ctx.fillStyle = '#D4A359';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 4, 0);
  ctx.lineTo(w / 2 + 4, 0);
  ctx.lineTo(w / 2, 5);
  ctx.closePath();
  ctx.fill();

  const camYaw = Number.isFinite(f.cameraYaw) ? f.cameraYaw : f.cameraHeading;
  const camDeg = (((-camYaw * 180) / Math.PI) % 360 + 360) % 360;
  const fovSpan = 140;
  const angleDiff = (targetDeg: number) => {
    let d = targetDeg - camDeg;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return d;
  };
  const toX = (diff: number) => (0.5 + diff / fovSpan) * w;

  // 15-degree tick marks
  for (let deg = 0; deg < 360; deg += 15) {
    const diff = angleDiff(deg);
    if (Math.abs(diff) > fovSpan * 0.52) continue;
    const x = toX(diff);
    const major = deg % 45 === 0;
    ctx.strokeStyle = major ? 'rgba(243,236,226,0.48)' : 'rgba(243,236,226,0.18)';
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, major ? 8 : 5);
    ctx.stroke();
  }

  // Cardinal labels
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const b of CARDINALS) {
    const diff = angleDiff(b.deg);
    if (Math.abs(diff) > fovSpan * 0.5) continue;
    const x = toX(diff);
    ctx.font = b.major ? '600 12px "IBM Plex Mono", monospace' : '500 10px "IBM Plex Mono", monospace';
    ctx.fillStyle = b.label === 'N' ? '#D4A359' : b.major ? '#F3ECE2' : 'rgba(182,168,152,0.78)';
    ctx.fillText(b.label, x, 17);
  }

  const drawWaypoint = (
    wx: number,
    wz: number,
    color: string,
    yPos: number,
    isDiamond: boolean
  ) => {
    const dx = wx - f.playerX;
    const dz = wz - f.playerZ;
    const dist = Math.round(Math.hypot(dx, dz));
    const bearingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    const diff = angleDiff(bearingDeg);
    const maxD = fovSpan * 0.46;
    const clamped = Math.max(-maxD, Math.min(maxD, diff));
    const x = toX(clamped);

    ctx.save();
    ctx.translate(x, yPos);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#F3ECE2';
    ctx.lineWidth = 1.2;
    if (isDiamond) {
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-4.5, -4.5, 9, 9);
      ctx.strokeRect(-4.5, -4.5, 9, 9);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.fillStyle = isDiamond ? '#F3ECE2' : '#D4A359';
    ctx.textAlign = 'left';
    const labelX = x > w - 58 ? x - 44 : x + 9;
    ctx.fillText(`${dist}m`, labelX, yPos + 0.5);
  };

  if (f.objectiveTarget) {
    drawWaypoint(f.objectiveTarget.x, f.objectiveTarget.z, '#C84B31', 33, true);
  }
  if (f.customWaypoint) {
    drawWaypoint(f.customWaypoint.x, f.customWaypoint.z, '#D4A359', 14, false);
  }
}

function drawRadarCanvas(
  canvas: HTMLCanvasElement,
  f: FastHudFrame,
  overheadMap: HTMLCanvasElement | null,
  size: number,
  minimapZoom: number
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const safeSize = Math.max(MIN_MINIMAP_SIZE, Math.min(MAX_MINIMAP_SIZE, Math.round(size)));
  const safeZoom = Math.max(
    MIN_MINIMAP_ZOOM,
    Math.min(MAX_MINIMAP_ZOOM, Number.isFinite(minimapZoom) ? minimapZoom : DEFAULT_MINIMAP_ZOOM)
  );
  const half = safeSize / 2;
  const range = 175 / safeZoom;
  const edgeMargin = Math.min(14, range * 0.045);
  const uiScale = Math.max(0.78, Math.min(1.38, safeSize / DEFAULT_MINIMAP_SIZE));
  const rimPad = Math.max(6, Math.round(7 * uiScale));
  const pixelDim = Math.round(safeSize * dpr);
  if (canvas.width !== pixelDim || canvas.height !== pixelDim) {
    canvas.width = pixelDim;
    canvas.height = pixelDim;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, safeSize, safeSize);

  // Outer brass-trimmed circle backing
  ctx.beginPath();
  ctx.arc(half, half, half - 2, 0, Math.PI * 2);
  ctx.fillStyle = '#181411';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 163, 89, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.arc(half, half, half - 4, 0, Math.PI * 2);
  ctx.clip();

  const camYaw = Number.isFinite(f.cameraYaw) ? f.cameraYaw : f.cameraHeading;

  // Real overhead orthographic 3D satellite map of the live world (zoomed & rotated to camera look yaw!)
  if (overheadMap) {
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(camYaw);
    const mapScale = ((half - rimPad) / range) * (WORLD_SIZE / overheadMap.width);
    const playerU = ((f.playerX + WORLD_HALF) / WORLD_SIZE) * overheadMap.width;
    const playerV = ((f.playerZ + WORLD_HALF) / WORLD_SIZE) * overheadMap.height;
    ctx.scale(mapScale, mapScale);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(overheadMap, -playerU, -playerV);
    ctx.restore();

    // Subtle dark edge vignette so brass rim & radar markers read sharply against bright desert sand
    const vig = ctx.createRadialGradient(half, half, half * 0.45, half, half, half - 3);
    vig.addColorStop(0, 'rgba(16, 13, 10, 0.06)');
    vig.addColorStop(1, 'rgba(16, 13, 10, 0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, safeSize, safeSize);
  }

  // Subtle concentric rings & crosshairs
  ctx.strokeStyle = overheadMap ? 'rgba(243, 236, 226, 0.14)' : 'rgba(243, 236, 226, 0.08)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.65, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(half, half, half * 0.34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(half, 4);
  ctx.lineTo(half, safeSize - 4);
  ctx.moveTo(4, half);
  ctx.lineTo(safeSize - 4, half);
  ctx.stroke();

  const cos = Math.cos(camYaw);
  const sin = Math.sin(camYaw);
  const radarRadius = half - rimPad;
  const toRadar = (wx: number, wz: number) => {
    const dx = wx - f.playerX;
    const dz = wz - f.playerZ;
    const rx = dx * cos - dz * sin;
    const ry = dx * sin + dz * cos;
    const dist = Math.hypot(rx, ry);
    const clamped = Math.min(dist, range - edgeMargin);
    const scale = dist > 0.001 ? clamped / dist : 0;
    return {
      x: half + ((rx * scale) / range) * radarRadius,
      y: half + ((ry * scale) / range) * radarRadius,
      inRange: dist <= range - edgeMargin,
    };
  };

  // Nearby friendly NPCs
  for (const n of f.npcs) {
    const d = Math.hypot(n.x - f.playerX, n.z - f.playerZ);
    if (d > range) continue;
    const pt = toRadar(n.x, n.z);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 2.3 * uiScale, 0, Math.PI * 2);
    ctx.fillStyle = n.role === 'barkeep' || n.role === 'innkeeper' || n.role === 'barber' ? '#8cc99b' : '#b8d0dc';
    ctx.fill();
  }

  // Live moving Twin-Track Steam Trains (both opposite-direction locomotives!)
  const trainsToDraw =
    f.trainPositions && f.trainPositions.length > 0
      ? f.trainPositions
      : f.trainPos
      ? [{ id: 't1', name: 'T1', ...f.trainPos, color: '#F3ECE2' }]
      : [];
  const trainHalf = 3.8 * uiScale;
  for (const tr of trainsToDraw) {
    const pt = toRadar(tr.x, tr.z);
    if (pt.inRange) {
      ctx.fillStyle = tr.color;
      ctx.strokeStyle = '#F3ECE2';
      ctx.lineWidth = 1.2;
      ctx.fillRect(pt.x - trainHalf, pt.y - trainHalf, trainHalf * 2, trainHalf * 2);
      ctx.strokeRect(pt.x - trainHalf, pt.y - trainHalf, trainHalf * 2, trainHalf * 2);
    }
  }

  // Active Hostiles
  for (const e of f.enemies) {
    const pt = toRadar(e.x, e.z);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, (e.boss ? 4.2 : 3.0) * uiScale, 0, Math.PI * 2);
    ctx.fillStyle = '#C84B31';
    ctx.fill();
  }

  // Unmounted horse
  if (!f.mounted) {
    const pt = toRadar(f.horseX, f.horseZ);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 3.6 * uiScale, 0, Math.PI * 2);
    ctx.fillStyle = '#D4A359';
    ctx.fill();
  }

  // Active Mission Diamond
  if (f.objectiveTarget) {
    const pt = toRadar(f.objectiveTarget.x, f.objectiveTarget.z);
    const diamondHalf = 4 * uiScale;
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#C84B31';
    ctx.strokeStyle = '#F3ECE2';
    ctx.lineWidth = 1.1;
    ctx.fillRect(-diamondHalf, -diamondHalf, diamondHalf * 2, diamondHalf * 2);
    ctx.strokeRect(-diamondHalf, -diamondHalf, diamondHalf * 2, diamondHalf * 2);
    ctx.restore();
  }

  // Custom Brass Waypoint
  if (f.customWaypoint) {
    const pt = toRadar(f.customWaypoint.x, f.customWaypoint.z);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 3.8 * uiScale, 0, Math.PI * 2);
    ctx.fillStyle = '#D4A359';
    ctx.fill();
  }

  // Center Player Directional Chevron (points along playerHeading relative to cameraYaw!)
  ctx.save();
  ctx.translate(half, half);
  ctx.rotate(camYaw - f.playerHeading);
  ctx.fillStyle = '#F3ECE2';
  ctx.strokeStyle = '#14110F';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -7.2 * uiScale);
  ctx.lineTo(5 * uiScale, 5.5 * uiScale);
  ctx.lineTo(0, 2.8 * uiScale);
  ctx.lineTo(-5 * uiScale, 5.5 * uiScale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();

  // Rotating N / E / S / W Compass Rim Badges aligned to cameraYaw
  const rimOffset = half - Math.max(8, Math.round(9 * uiScale));
  const rimCardinals: readonly [string, number, number, boolean][] = [
    ['N', sin, -cos, true],
    ['E', cos, sin, false],
    ['S', -sin, cos, false],
    ['W', -cos, -sin, false],
  ];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [label, ux, uy, isNorth] of rimCardinals) {
    const bx = half + ux * rimOffset;
    const by = half + uy * rimOffset;
    const badgeR = (isNorth ? 6.5 : 5.1) * uiScale;
    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = isNorth ? '#14110F' : 'rgba(20, 17, 15, 0.84)';
    ctx.fill();
    ctx.strokeStyle = isNorth ? 'rgba(212, 163, 89, 0.55)' : 'rgba(243, 236, 226, 0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = isNorth ? '#D4A359' : '#B6A898';
    ctx.font = `600 ${Math.max(6.5, Math.round((isNorth ? 8 : 6.8) * uiScale))}px "IBM Plex Mono", monospace`;
    ctx.fillText(label, bx, by + 0.5);
  }
}

const CoreRingGauge: React.FC<{
  label: string;
  value: number;
  coreValue: number;
  ringColor: string;
  icon: 'heart' | 'horse' | 'eye';
}> = ({ label, value, coreValue, ringColor, icon }) => {
  const r = 17;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value)) / 100;
  const offset = circ * (1 - pct);
  const coreLow = coreValue < 30;

  return (
    <div className="flex flex-col items-center gap-0.5" title={`${label}: ${Math.round(value)}%`}>
      <svg width="42" height="42" viewBox="0 0 42 42">
        <circle cx="21" cy="21" r="19" fill="rgba(20, 17, 15, 0.82)" />
        <circle cx="21" cy="21" r={r} fill="none" stroke="rgba(243, 236, 226, 0.16)" strokeWidth="2.6" />
        <circle
          cx="21"
          cy="21"
          r={r}
          fill="none"
          stroke={ringColor}
          strokeWidth="2.6"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          strokeLinecap="butt"
          transform="rotate(-90 21 21)"
        />
        {icon === 'heart' && (
          <path
            d="M21 27.2l-5.4-5.1c-1.8-1.7-1.8-4.5 0-6.1 1.5-1.4 3.9-1.2 5.4.5 1.5-1.7 3.9-1.9 5.4-.5 1.8 1.6 1.8 4.4 0 6.1L21 27.2z"
            fill={coreLow ? '#C84B31' : '#F3ECE2'}
            opacity={0.45 + (coreValue / 100) * 0.55}
          />
        )}
        {icon === 'horse' && (
          <path
            d="M15.5 26.5c0-3.5 1.6-6.2 3.2-7.8l-.6-2.5 2.5 1.3c1.6-.6 3.9.2 4.9 2.2l1.2 2.4-2.3.9-.7-1.4c-1.2.4-2.1 1.6-2.1 4.9h-6.1z"
            fill={coreLow ? '#C84B31' : '#D4A359'}
            opacity={0.45 + (coreValue / 100) * 0.55}
          />
        )}
        {icon === 'eye' && (
          <g fill={coreLow ? '#C84B31' : '#F3ECE2'} opacity={0.45 + (coreValue / 100) * 0.55}>
            <path d="M12.8 21c2.1-3.3 5-5 8.2-5s6.1 1.7 8.2 5c-2.1 3.3-5 5-8.2 5s-6.1-1.7-8.2-5z" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <circle cx="21" cy="21" r="3" />
          </g>
        )}
      </svg>
      <span className="font-mono-metrics text-[9px] tracking-[0.14em] uppercase text-[#B6A898]">
        {label}
      </span>
    </div>
  );
};

const RevolverCylinder: React.FC<{ ammo: number; maxAmmo: number; reloading: boolean }> = ({
  ammo,
  maxAmmo,
  reloading,
}) => {
  const chambers = [];
  for (let i = 0; i < maxAmmo; i++) {
    const angle = (i / maxAmmo) * Math.PI * 2 - Math.PI / 2;
    const cx = 22 + Math.cos(angle) * 11;
    const cy = 22 + Math.sin(angle) * 11;
    const loaded = i < ammo;
    chambers.push(
      <circle
        key={i}
        cx={cx}
        cy={cy}
        r="3.2"
        fill={loaded ? '#D4A359' : 'rgba(243, 236, 226, 0.12)'}
        stroke={loaded ? '#F3ECE2' : 'rgba(243, 236, 226, 0.25)'}
        strokeWidth="0.9"
      />
    );
  }
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" className={reloading ? 'opacity-60' : ''}>
      <circle cx="22" cy="22" r="19" fill="rgba(20, 17, 15, 0.8)" stroke="rgba(243, 236, 226, 0.18)" strokeWidth="1.2" />
      <circle cx="22" cy="22" r="2.6" fill="rgba(243, 236, 226, 0.35)" />
      {chambers}
    </svg>
  );
};

const WEAPON_WHEEL_FIREARMS: readonly { keyNum: number; id: WeaponId }[] = [
  { keyNum: 2, id: 'schofield' },
  { keyNum: 3, id: 'volcanic' },
  { keyNum: 4, id: 'winchester' },
  { keyNum: 5, id: 'coach_shotgun' },
];

export const HudOverlay: React.FC<HudOverlayProps> = ({
  hud,
  subscribeFastHud,
  overheadMapCanvas = null,
  onOpenMap,
  onOpenSettings,
  onSelectWeaponSlot,
  onCloseWeaponWheel,
  onToggleCinema,
  onTogglePhotoMode,
  onUpdatePhotoState,
  onResetPhotoState,
  onCapturePhoto,
  onSetTimeOfDay,
  onSetWeather,
  onToggleMute,
  onRespawn,
}) => {
  const [stripCollapsed, setStripCollapsed] = useState(false);
  const [shutterFlash, setShutterFlash] = useState(false);
  const compassCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fpsValRef = useRef<HTMLSpanElement | null>(null);
  const frameMsRef = useRef<HTMLSpanElement | null>(null);
  const cpuMsRef = useRef<HTMLSpanElement | null>(null);
  const dynResRef = useRef<HTMLSpanElement | null>(null);
  const photoCoordsRef = useRef<HTMLSpanElement | null>(null);
  const photoSpeedRef = useRef<HTMLSpanElement | null>(null);
  const lastPerfDomUpdateRef = useRef<number>(0);
  const minimapPx = Math.max(
    MIN_MINIMAP_SIZE,
    Math.min(
      MAX_MINIMAP_SIZE,
      Math.round(
        Number.isFinite(hud.videoSettings.minimapSize)
          ? hud.videoSettings.minimapSize
          : DEFAULT_MINIMAP_SIZE
      )
    )
  );
  const minimapSizeRef = useRef<number>(minimapPx);
  minimapSizeRef.current = minimapPx;
  const minimapZoom = Math.max(
    MIN_MINIMAP_ZOOM,
    Math.min(
      MAX_MINIMAP_ZOOM,
      Number.isFinite(hud.videoSettings.minimapZoom)
        ? hud.videoSettings.minimapZoom
        : DEFAULT_MINIMAP_ZOOM
    )
  );
  const minimapZoomRef = useRef<number>(minimapZoom);
  minimapZoomRef.current = minimapZoom;

  // Native 60–120 FPS canvas + direct DOM telemetry subscription (zero React re-renders for fast HUD!)
  useEffect(() => {
    if (!subscribeFastHud || hud.mode === 'title' || hud.mode === 'cutscene') return;
    return subscribeFastHud((frame) => {
      if (compassCanvasRef.current) drawCompassCanvas(compassCanvasRef.current, frame);
      if (radarCanvasRef.current) {
        drawRadarCanvas(
          radarCanvasRef.current,
          frame,
          overheadMapCanvas,
          minimapSizeRef.current,
          minimapZoomRef.current
        );
      }
      const now = performance.now();
      if (now - lastPerfDomUpdateRef.current >= 120) {
        lastPerfDomUpdateRef.current = now;
        if (fpsValRef.current) {
          fpsValRef.current.textContent = `${frame.fps} FPS`;
          fpsValRef.current.style.color =
            frame.frameTimeMs <= 16.9 ? '#7bd88f' : frame.frameTimeMs <= 25 ? '#D4A359' : '#C84B31';
        }
        if (frameMsRef.current) {
          frameMsRef.current.textContent = `${frame.frameTimeMs.toFixed(1)} ms`;
        }
        if (cpuMsRef.current) {
          cpuMsRef.current.textContent = `CPU ${frame.cpuTimeMs.toFixed(1)} ms`;
        }
        if (dynResRef.current) {
          dynResRef.current.textContent = `${Math.round(frame.activeResScale * 100)}%`;
        }
        if (frame.photoMode) {
          if (photoCoordsRef.current) {
            photoCoordsRef.current.textContent = `X ${frame.photoCamX} · Y ${frame.photoCamY} · Z ${frame.photoCamZ}`;
          }
          if (photoSpeedRef.current) {
            photoSpeedRef.current.textContent = `${frame.photoSpeedMps} m/s`;
          }
        }
      }
    });
  }, [subscribeFastHud, overheadMapCanvas, hud.mode, hud.cinemaMode, hud.photoMode, hud.boardingTrainCutscene]);

  if (hud.mode === 'title' || hud.mode === 'cutscene') return null;

  const equippedSlot: EquippedSlot = hud.equippedSlot ?? 'fists';
  const isUnarmed = equippedSlot === 'fists';
  const equippedWeaponDef = WEAPONS[hud.equippedWeapon] ?? WEAPONS.schofield;
  const effectivePhotoDrawDist = hud.photoState.photoFullWorld
    ? MAX_DRAW_DISTANCE
    : Math.max(
        MIN_DRAW_DISTANCE,
        Math.min(
          MAX_DRAW_DISTANCE,
          Math.round(
            Number.isFinite(hud.photoState.photoDrawDistance)
              ? hud.photoState.photoDrawDistance
              : hud.videoSettings.drawDistance
          )
        )
      );
  const photoCloudsOn = hud.photoState.showClouds !== false;
  const missionDist = hud.objectiveTarget
    ? Math.round(Math.hypot(hud.objectiveTarget.x - hud.playerX, hud.objectiveTarget.z - hud.playerZ))
    : null;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
      {/* Dead Eye Warm Sepia-Amber Vignette */}
      {hud.deadEyeActive && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-200"
          style={{
            background:
              'radial-gradient(circle at center, rgba(212, 145, 58, 0.08) 38%, rgba(92, 42, 16, 0.44) 100%)',
            boxShadow: 'inset 0 0 120px rgba(32, 14, 6, 0.72)',
          }}
        />
      )}

      {/* Damage Flash Vignette */}
      {hud.damageFlashAlpha > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            opacity: hud.damageFlashAlpha * 0.65,
            background: 'radial-gradient(circle at center, transparent 48%, rgba(180, 42, 24, 0.85) 100%)',
          }}
        />
      )}

      {/* Dead Eye Screen-Space Crimson × Target Marks */}
      {hud.deadEyeMarks.map(
        (m) =>
          m.visible && (
            <div
              key={m.id}
              className="fixed -translate-x-1/2 -translate-y-1/2 pointer-events-none"
              style={{ left: `${m.screenX}%`, top: `${m.screenY}%` }}
            >
              <svg width="26" height="26" viewBox="0 0 26 26">
                <line x1="5" y1="5" x2="21" y2="21" stroke="#C84B31" strokeWidth="3.2" />
                <line x1="21" y1="5" x2="5" y2="21" stroke="#C84B31" strokeWidth="3.2" />
                <circle cx="13" cy="13" r="10" fill="none" stroke="#F3ECE2" strokeWidth="0.9" opacity="0.7" />
              </svg>
            </div>
          )
      )}

      {/* Live FPS, Frame Time (ms) & CPU Profiler Counter (hidden when Photo Mode UI is hidden!) */}
      {hud.videoSettings.showFps &&
        hud.mode !== 'dead' &&
        !(hud.photoMode && hud.photoState.uiHidden) && (
        <div
          className="fixed top-4 right-5 hud-panel px-3 py-1.5 font-mono-metrics text-[11px] tracking-wider text-[#F3ECE2] flex items-center gap-2"
          aria-label="Performance profiler"
        >
          <span
            ref={fpsValRef}
            className={
              hud.frameTimeMs <= 16.9 ? 'text-[#7bd88f]' : hud.fps >= 30 ? 'text-[#D4A359]' : 'text-[#C84B31]'
            }
          >
            {hud.fps} FPS
          </span>
          <span className="text-[#F3ECE2]/25">·</span>
          <span ref={frameMsRef} className="text-[#B6A898]">
            {hud.frameTimeMs.toFixed(1)} ms
          </span>
          <span className="text-[#F3ECE2]/25">·</span>
          <span ref={cpuMsRef} className="text-[#B6A898]/80">
            CPU 3.0 ms
          </span>
          {hud.videoSettings.dynamicResolution && (
            <>
              <span className="text-[#F3ECE2]/25">·</span>
              <span ref={dynResRef} className="text-[#D4A359]/90" title="Dynamic Resolution Scale">
                100%
              </span>
            </>
          )}
        </div>
      )}

      {/* Always-Centered Crosshair (hidden in Cinema, Photo Mode, Weapon Wheel, Boarding Cutscene, or riding train!) */}
      {!hud.cinemaMode &&
        !hud.photoMode &&
        !hud.weaponWheelOpen &&
        !hud.boardingTrainCutscene &&
        !hud.boardedTrain &&
        !hud.activeDialogue &&
        hud.mode !== 'dead' && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center">
          <svg width="44" height="44" viewBox="0 0 44 44">
            {!isUnarmed && !hud.insideShopName && (hud.aiming || hud.deadEyeActive) && (
              <circle
                cx="22"
                cy="22"
                r={hud.deadEyeActive ? 13 : 9.5}
                fill="none"
                stroke={hud.deadEyeActive ? '#D4A359' : 'rgba(243, 236, 226, 0.72)'}
                strokeWidth="1.2"
              />
            )}
            {!isUnarmed && !hud.insideShopName && (() => {
              const gap = hud.deadEyeActive ? 5.5 : hud.aiming ? 4.5 : 7.5;
              const len = hud.aiming || hud.deadEyeActive ? 5.5 : 4.5;
              const strokeCol = hud.deadEyeActive
                ? '#D4A359'
                : hud.aiming
                ? '#F3ECE2'
                : 'rgba(243, 236, 226, 0.72)';
              return (
                <g stroke={strokeCol} strokeWidth="1.4" strokeLinecap="square">
                  <line x1="22" y1={22 - gap - len} x2="22" y2={22 - gap} />
                  <line x1="22" y1={22 + gap} x2="22" y2={22 + gap + len} />
                  <line x1={22 - gap - len} y1="22" x2={22 - gap} y2="22" />
                  <line x1={22 + gap} y1="22" x2={22 + gap + len} y2="22" />
                </g>
              );
            })()}
            <circle
              cx="22"
              cy="22"
              r={hud.aiming || hud.deadEyeActive ? 1.8 : 1.5}
              fill={hud.deadEyeActive ? '#C84B31' : '#F3ECE2'}
              stroke="rgba(20, 17, 15, 0.7)"
              strokeWidth="0.6"
            />
            {hud.hitMarkerAlpha > 0.05 && (
              <g stroke="#C84B31" strokeWidth="2.2" opacity={hud.hitMarkerAlpha}>
                <line x1="11" y1="11" x2="16.5" y2="16.5" />
                <line x1="33" y1="11" x2="27.5" y2="16.5" />
                <line x1="11" y1="33" x2="16.5" y2="27.5" />
                <line x1="33" y1="33" x2="27.5" y2="27.5" />
              </g>
            )}
          </svg>
          {hud.deadEyeActive && (
            <div className="text-center font-mono-metrics text-[10px] tracking-[0.2em] uppercase text-[#D4A359] mt-0.5 whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
              {hud.deadEyeFiring
                ? 'VOLLEY'
                : `DEAD EYE · ${hud.deadEyeMarks.length}/${hud.ammo} MARKED · [CLICK / X] FIRE`}
            </div>
          )}
        </div>
      )}

      {/* WESTERN WEAPON SELECTOR MENU ([Tab]) */}
      {hud.weaponWheelOpen && hud.mode === 'playing' && !hud.cinemaMode && !hud.photoMode && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#120F0D]/68 p-4 pointer-events-auto"
          onClick={() => onCloseWeaponWheel?.()}
        >
          <div
            className="hud-panel-solid w-[620px] max-w-[94vw] border border-[#D4A359]/45 shadow-2xl animate-modal-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#F3ECE2]/12 bg-[#14110F]">
              <div>
                <div className="font-mono-metrics text-[10px] tracking-[0.24em] uppercase text-[#D4A359]">
                  Silas Vance · Holster &amp; Saddlebag
                </div>
                <h3 className="font-display text-lg tracking-[0.14em] uppercase text-[#F3ECE2] mt-0.5">
                  Weapon Selector
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onCloseWeaponWheel?.()}
                className="flex items-center gap-1.5 font-mono-metrics text-[11px] uppercase tracking-wider text-[#B6A898] hover:text-[#F3ECE2] cursor-pointer"
              >
                <span>[Tab / Esc]</span>
                <X className="w-4 h-4" />
              </button>
            </div>

            {hud.insideShopName && (
              <div className="px-6 py-2.5 bg-[#D4A359]/14 border-b border-[#D4A359]/35 flex items-center gap-2 font-mono-metrics text-xs text-[#D4A359]">
                <Shield className="w-4 h-4 shrink-0" />
                <span>Weapons Holstered · Inside {hud.insideShopName} (Firearms Disabled)</span>
              </div>
            )}

            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Slot [1]: Unarmed Fists */}
              <button
                type="button"
                onClick={() => {
                  onSelectWeaponSlot?.('fists');
                  onCloseWeaponWheel?.();
                }}
                className={`sm:col-span-2 p-4 text-left border transition-colors cursor-pointer flex items-center justify-between gap-4 ${
                  equippedSlot === 'fists'
                    ? 'bg-[#D4A359]/14 border-[#D4A359]'
                    : 'bg-[#14110F] border-[#F3ECE2]/14 hover:border-[#D4A359]/55'
                }`}
              >
                <div className="flex items-center gap-3.5">
                  <span className="w-9 h-9 flex items-center justify-center bg-[#1E1916] border border-[#D4A359]/40 text-[#D4A359]">
                    <Hand className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-metrics text-[11px] text-[#D4A359]">[1]</span>
                      <span className="font-display text-sm tracking-[0.12em] uppercase text-[#F3ECE2]">
                        Unarmed · Fists
                      </span>
                    </div>
                    <div className="font-narrative text-xs text-[#B6A898] mt-0.5">
                      Holster all firearms · Left-Click for alternating Western jab &amp; cross (32 melee DMG)
                    </div>
                  </div>
                </div>
                <span
                  className={`font-mono-metrics text-[10px] uppercase tracking-wider px-2 py-0.5 border shrink-0 ${
                    equippedSlot === 'fists'
                      ? 'border-[#D4A359] text-[#D4A359]'
                      : 'border-[#F3ECE2]/18 text-[#B6A898]'
                  }`}
                >
                  {equippedSlot === 'fists' ? 'Equipped' : 'Ready'}
                </span>
              </button>

              {/* Slots [2] - [5]: Firearms */}
              {WEAPON_WHEEL_FIREARMS.map(({ keyNum, id }) => {
                const def = WEAPONS[id];
                const owned = hud.ownedWeapons.includes(id);
                const active = equippedSlot === id;
                const blockedByShop = Boolean(hud.insideShopName);
                const disabled = !owned || blockedByShop;
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      if (disabled) return;
                      onSelectWeaponSlot?.(id);
                      onCloseWeaponWheel?.();
                    }}
                    className={`p-3.5 text-left border transition-colors flex flex-col justify-between gap-2.5 ${
                      active
                        ? 'bg-[#D4A359]/14 border-[#D4A359] cursor-pointer'
                        : disabled
                        ? 'bg-[#14110F]/60 border-[#F3ECE2]/8 opacity-55 cursor-not-allowed'
                        : 'bg-[#14110F] border-[#F3ECE2]/14 hover:border-[#D4A359]/55 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-metrics text-[11px] text-[#D4A359]">[{keyNum}]</span>
                          <span className="font-display text-xs tracking-[0.12em] uppercase text-[#F3ECE2]">
                            {def.name}
                          </span>
                        </div>
                        <div className="font-narrative text-[11px] text-[#B6A898] mt-0.5">
                          {def.subtitle}
                        </div>
                      </div>
                      {!owned ? (
                        <span className="flex items-center gap-1 font-mono-metrics text-[10px] uppercase text-[#B6A898] border border-[#F3ECE2]/14 px-1.5 py-0.5 shrink-0">
                          <Lock className="w-2.5 h-2.5" />
                          Locked
                        </span>
                      ) : active ? (
                        <span className="font-mono-metrics text-[10px] uppercase text-[#D4A359] border border-[#D4A359] px-1.5 py-0.5 shrink-0">
                          Equipped
                        </span>
                      ) : (
                        <span className="font-mono-metrics text-[10px] uppercase text-[#7bd88f] border border-[#7bd88f]/40 px-1.5 py-0.5 shrink-0">
                          Owned
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between font-mono-metrics text-[10px] text-[#B6A898]">
                      <span>
                        Ammo:{' '}
                        <span className="text-[#F3ECE2]">
                          {active ? `${hud.ammo}/${hud.maxAmmo}` : `${def.maxAmmo} rd`}
                        </span>
                      </span>
                      <span>
                        DMG <span className="text-[#F3ECE2]">{def.damageBody}</span> · {def.range}m
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* High-Noon Duel Overlay */}
      {hud.mode === 'duel' && hud.duel.active && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 w-full max-w-md px-6 text-center pointer-events-none">
          <div className="font-display text-xs tracking-[0.26em] uppercase text-[#D4A359]">
            High-Noon Showdown · {hud.duel.opponentName}
          </div>
          <div className="font-display text-lg tracking-[0.12em] uppercase text-[#F3ECE2] mt-1">
            {hud.duel.prompt}
          </div>
          <div className="mt-3 h-1.5 w-full bg-[#14110F]/85 border border-[#F3ECE2]/20 overflow-hidden">
            <div
              className="h-full transition-all duration-75"
              style={{
                width: `${Math.round((hud.duel.phase === 'tension' ? hud.duel.tension : hud.duel.drawTimer) * 100)}%`,
                backgroundColor: hud.duel.phase === 'tension' ? '#D4A359' : '#C84B31',
              }}
            />
          </div>
        </div>
      )}

      {/* Cinema Mode Exit */}
      {hud.cinemaMode && hud.mode === 'playing' && (
        <div className="fixed bottom-6 right-8 pointer-events-auto">
          <button
            type="button"
            onClick={onToggleCinema}
            className="font-mono-metrics text-xs tracking-[0.2em] uppercase text-[#F3ECE2]/75 hover:text-[#F3ECE2] cursor-pointer"
          >
            Cinema Mode · [C] Exit
          </button>
        </div>
      )}

      {/* Train Boarding Cutscene Subtle Widescreen Letterbox */}
      {hud.boardingTrainCutscene && hud.mode === 'playing' && (
        <>
          <div className="fixed top-0 inset-x-0 h-14 bg-[#0e0b09]/92 border-b border-[#D4A359]/25 pointer-events-none" />
          <div className="fixed bottom-0 inset-x-0 h-16 bg-[#0e0b09]/92 border-t border-[#D4A359]/25 flex items-center justify-between px-8 pointer-events-none">
            <span className="font-display text-xs tracking-[0.22em] uppercase text-[#D4A359]">
              Boarding Express Train
            </span>
            <span className="font-mono-metrics text-[11px] tracking-[0.16em] uppercase text-[#B6A898]">
              [SPACE] Skip
            </span>
          </div>
        </>
      )}

      {/* FULL PHOTO MODE STUDIO (Whole 4.4km World, Camera Tilt, Filters, Hide UI & PNG Screenshot Saving!) */}
      {hud.photoMode && hud.mode === 'playing' && (
        <>
          {/* Live Cinematic Vignette Preview (matches saved PNG 1:1) */}
          {hud.photoState.vignette > 0 && (
            <div
              className="fixed inset-0 pointer-events-none"
              style={{
                background: `radial-gradient(circle at center, rgba(0,0,0,0) 36%, rgba(8,6,4,${(
                  (hud.photoState.vignette / 100) *
                  0.78
                ).toFixed(3)}) 100%)`,
              }}
            />
          )}

          {/* Live 2.39:1 Widescreen Letterbox Bars (baked into saved PNG when enabled) */}
          {hud.photoState.letterbox && (
            <>
              <div className="fixed top-0 inset-x-0 h-[11.5vh] bg-[#080706] pointer-events-none" />
              <div className="fixed bottom-0 inset-x-0 h-[11.5vh] bg-[#080706] pointer-events-none" />
            </>
          )}

          {/* Rule-of-Thirds Composition Grid (framing aid only — never saved into PNG) */}
          {hud.photoState.gridOverlay && !hud.photoState.uiHidden && (
            <div className="fixed inset-0 pointer-events-none">
              <div className="absolute inset-y-0 left-1/3 w-px bg-[#F3ECE2]/28" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-[#F3ECE2]/28" />
              <div className="absolute inset-x-0 top-1/3 h-px bg-[#F3ECE2]/28" />
              <div className="absolute inset-x-0 top-2/3 h-px bg-[#F3ECE2]/28" />
            </div>
          )}

          {/* Camera Shutter Flash */}
          {shutterFlash && (
            <div className="fixed inset-0 bg-[#F3ECE2]/65 pointer-events-none transition-opacity duration-150" />
          )}

          {/* Studio Controls (completely hidden when [H] Hide UI is active!) */}
          {!hud.photoState.uiHidden && (
            <>
              {/* Top-Left Photo Studio Control Sidebar */}
              <div className="fixed top-5 left-5 w-[290px] max-h-[calc(100vh-110px)] overflow-y-auto hud-panel border border-[#D4A359]/35 p-3.5 pointer-events-auto flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-[#F3ECE2]/12 pb-2">
                  <div>
                    <div className="font-display text-xs tracking-[0.2em] uppercase text-[#D4A359] flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5" />
                      <span>Photo Studio</span>
                    </div>
                    <div className="font-mono-metrics text-[9px] tracking-[0.14em] uppercase text-[#7bd88f] mt-0.5">
                      {hud.photoState.photoFullWorld ? 'Full 4.4km World' : 'Gameplay Settings'} ·{' '}
                      {hud.photoState.freezeWorld ? 'World Frozen' : 'Live Motion'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onResetPhotoState}
                    title="Reset Camera & Filters [R]"
                    className="p-1.5 text-[#B6A898] hover:text-[#F3ECE2] border border-[#F3ECE2]/15 hover:border-[#D4A359]/50 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Primary Shutter Capture Button */}
                <button
                  type="button"
                  onClick={async () => {
                    setShutterFlash(true);
                    window.setTimeout(() => setShutterFlash(false), 160);
                    await onCapturePhoto();
                  }}
                  className="w-full py-2 px-3 bg-[#D4A359] hover:bg-[#e3b56c] text-[#14110F] font-display text-xs tracking-[0.18em] uppercase font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Take Screenshot [F]</span>
                </button>
                {hud.photoState.lastSavedFile && (
                  <div className="font-mono-metrics text-[10px] text-[#7bd88f] truncate -mt-1.5">
                    Saved: screenshots/{hud.photoState.lastSavedFile}
                  </div>
                )}

                {/* Quick Studio Toggles */}
                <div className="grid grid-cols-3 gap-1.5 font-mono-metrics text-[10px] uppercase">
                  <button
                    type="button"
                    onClick={() => onUpdatePhotoState({ uiHidden: true })}
                    className="py-1.5 px-2 border border-[#F3ECE2]/18 hover:border-[#D4A359]/60 text-[#F3ECE2] flex items-center justify-center gap-1 cursor-pointer"
                    title="Hide All UI [H]"
                  >
                    <EyeOff className="w-3 h-3" />
                    <span>Hide [H]</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdatePhotoState({ freezeWorld: !hud.photoState.freezeWorld })}
                    className={`py-1.5 px-2 border flex items-center justify-center gap-1 cursor-pointer ${
                      hud.photoState.freezeWorld
                        ? 'border-[#D4A359] bg-[#D4A359]/20 text-[#D4A359]'
                        : 'border-[#F3ECE2]/18 hover:border-[#D4A359]/60 text-[#F3ECE2]'
                    }`}
                    title="Freeze / Unfreeze World Motion [T]"
                  >
                    {hud.photoState.freezeWorld ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                    <span>{hud.photoState.freezeWorld ? 'Unfreeze' : 'Freeze'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdatePhotoState({ gridOverlay: !hud.photoState.gridOverlay })}
                    className={`py-1.5 px-2 border flex items-center justify-center gap-1 cursor-pointer ${
                      hud.photoState.gridOverlay
                        ? 'border-[#D4A359] bg-[#D4A359]/20 text-[#D4A359]'
                        : 'border-[#F3ECE2]/18 hover:border-[#D4A359]/60 text-[#F3ECE2]'
                    }`}
                    title="Rule-of-Thirds Grid [G]"
                  >
                    <Grid className="w-3 h-3" />
                    <span>Grid</span>
                  </button>
                </div>

                {/* Camera Lens Sliders: Tilt, FOV, Exposure, Fog & Vignette */}
                <div className="flex flex-col gap-2.5 font-mono-metrics text-[10px]">
                  <label className="flex flex-col gap-1">
                    <div className="flex justify-between text-[#B6A898]">
                      <span>Camera Tilt (Q / E)</span>
                      <button
                        type="button"
                        onClick={() => onUpdatePhotoState({ rollDeg: 0 })}
                        className="text-[#D4A359] hover:underline cursor-pointer"
                        title="Click to level horizon (0°)"
                      >
                        {hud.photoState.rollDeg > 0 ? '+' : ''}
                        {Math.round(hud.photoState.rollDeg)}°
                      </button>
                    </div>
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      step={1}
                      value={Math.round(hud.photoState.rollDeg)}
                      onChange={(e) => onUpdatePhotoState({ rollDeg: Number(e.target.value) })}
                      className="w-full accent-[#D4A359] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <div className="flex justify-between text-[#B6A898]">
                      <span>Field of View (Zoom)</span>
                      <span className="text-[#F3ECE2]">{Math.round(hud.photoState.fov)}°</span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={115}
                      step={1}
                      value={Math.round(hud.photoState.fov)}
                      onChange={(e) => onUpdatePhotoState({ fov: Number(e.target.value) })}
                      className="w-full accent-[#D4A359] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <div className="flex justify-between text-[#B6A898]">
                      <span>Exposure</span>
                      <span className="text-[#F3ECE2]">{hud.photoState.exposure.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={hud.photoState.exposure}
                      onChange={(e) => onUpdatePhotoState({ exposure: Number(e.target.value) })}
                      className="w-full accent-[#D4A359] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <div className="flex justify-between text-[#B6A898]">
                      <span>Atmospheric Haze</span>
                      <span className="text-[#F3ECE2]">{Math.round(hud.photoState.fogScale * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.2}
                      step={0.05}
                      value={hud.photoState.fogScale}
                      onChange={(e) => onUpdatePhotoState({ fogScale: Number(e.target.value) })}
                      className="w-full accent-[#D4A359] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <div className="flex justify-between text-[#B6A898]">
                      <span>Vignette</span>
                      <span className="text-[#F3ECE2]">{Math.round(hud.photoState.vignette)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={2}
                      value={Math.round(hud.photoState.vignette)}
                      onChange={(e) => onUpdatePhotoState({ vignette: Number(e.target.value) })}
                      className="w-full accent-[#D4A359] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <div className="flex justify-between text-[#B6A898]">
                      <span>View / Draw Distance</span>
                      <span className="text-[#F3ECE2]">
                        {effectivePhotoDrawDist >= 5000
                          ? `${effectivePhotoDrawDist} m · Full Map`
                          : `${effectivePhotoDrawDist} m`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={MIN_DRAW_DISTANCE}
                      max={MAX_DRAW_DISTANCE}
                      step={DRAW_DISTANCE_STEP}
                      value={effectivePhotoDrawDist}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        onUpdatePhotoState({
                          photoDrawDistance: Math.max(MIN_DRAW_DISTANCE, Math.min(MAX_DRAW_DISTANCE, v)),
                          photoFullWorld: false,
                        });
                      }}
                      className="w-full accent-[#D4A359] cursor-pointer"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => onUpdatePhotoState({ showClouds: !photoCloudsOn })}
                    className={`w-full py-1.5 px-2 border text-left flex justify-between items-center uppercase cursor-pointer ${
                      photoCloudsOn
                        ? 'border-[#D4A359] bg-[#D4A359]/20 text-[#D4A359]'
                        : 'border-[#F3ECE2]/18 text-[#B6A898] hover:text-[#F3ECE2]'
                    }`}
                    title="Toggle sky clouds on or off in Photo Mode"
                  >
                    <span>Clouds</span>
                    <span>{photoCloudsOn ? 'ON' : 'OFF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nextFull = !hud.photoState.photoFullWorld;
                      onUpdatePhotoState({
                        photoFullWorld: nextFull,
                        ...(nextFull ? { photoDrawDistance: MAX_DRAW_DISTANCE } : {}),
                      });
                    }}
                    className={`w-full py-1.5 px-2 border text-left flex justify-between items-center uppercase cursor-pointer ${
                      hud.photoState.photoFullWorld
                        ? 'border-[#D4A359] bg-[#D4A359]/20 text-[#D4A359]'
                        : 'border-[#F3ECE2]/18 text-[#B6A898] hover:text-[#F3ECE2]'
                    }`}
                    title="Override Draw Distance to render the entire 4.4 km world unculled"
                  >
                    <span>Full 4.4km World</span>
                    <span>{hud.photoState.photoFullWorld ? 'ON' : 'OFF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdatePhotoState({ letterbox: !hud.photoState.letterbox })}
                    className={`w-full py-1.5 px-2 border text-left flex justify-between items-center uppercase cursor-pointer ${
                      hud.photoState.letterbox
                        ? 'border-[#D4A359] bg-[#D4A359]/20 text-[#D4A359]'
                        : 'border-[#F3ECE2]/18 text-[#B6A898] hover:text-[#F3ECE2]'
                    }`}
                  >
                    <span>Widescreen Bars (2.39:1)</span>
                    <span>{hud.photoState.letterbox ? 'ON' : 'OFF'}</span>
                  </button>
                </div>

                {/* Color Filters */}
                <div className="flex flex-col gap-1.5">
                  <div className="font-mono-metrics text-[10px] uppercase tracking-wider text-[#B6A898]">
                    Color Filter
                  </div>
                  <div className="grid grid-cols-3 gap-1 font-mono-metrics text-[10px]">
                    {PHOTO_FILTERS.map((flt) => (
                      <button
                        key={flt.id}
                        type="button"
                        onClick={() => onUpdatePhotoState({ filter: flt.id })}
                        className={`py-1 px-1.5 border uppercase cursor-pointer ${
                          hud.photoState.filter === flt.id
                            ? 'border-[#D4A359] bg-[#D4A359]/20 text-[#D4A359]'
                            : 'border-[#F3ECE2]/15 text-[#B6A898] hover:text-[#F3ECE2]'
                        }`}
                      >
                        {flt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quick Time of Day & Weather Staging */}
                <div className="flex flex-col gap-1.5 border-t border-[#F3ECE2]/12 pt-2">
                  <div className="font-mono-metrics text-[10px] uppercase tracking-wider text-[#B6A898]">
                    Time &amp; Weather Staging
                  </div>
                  <div className="grid grid-cols-4 gap-1 font-mono-metrics text-[10px]">
                    {TIME_OPTIONS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onSetTimeOfDay(t.id)}
                        className={`py-1 border uppercase cursor-pointer ${
                          hud.timeOfDay === t.id
                            ? 'border-[#D4A359] bg-[#D4A359]/20 text-[#D4A359]'
                            : 'border-[#F3ECE2]/15 text-[#B6A898] hover:text-[#F3ECE2]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-4 gap-1 font-mono-metrics text-[10px]">
                    {WEATHER_OPTIONS.map((w) => {
                      const active = hud.weather === w.id;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => onSetWeather(w.id)}
                          className={`py-1 border uppercase transition-colors cursor-pointer ${
                            active
                              ? 'border-[#D4A359] bg-[#D4A359]/25 text-[#F3ECE2] font-semibold'
                              : 'border-[#F3ECE2]/15 text-[#B6A898] hover:text-[#F3ECE2] hover:border-[#F3ECE2]/35'
                          }`}
                        >
                          {w.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Bottom Flight Telemetry & Keybind Strip */}
              <div className="fixed bottom-5 left-1/2 -translate-x-1/2 pointer-events-auto flex flex-col items-center gap-1.5">
                <div className="hud-panel px-4 py-2 flex flex-wrap items-center justify-center gap-3 font-mono-metrics text-[11px] text-[#B6A898] border border-[#D4A359]/35">
                  <span className="font-display text-[11px] tracking-[0.18em] uppercase text-[#D4A359]">
                    Photo Mode
                  </span>
                  <span className="text-[#F3ECE2]/25">·</span>
                  <span>Hold Right-Click Look · WASD Fly · Space/C Up-Down · Q/E Tilt · Shift Fast · Alt Micro · Scroll Speed</span>
                  <span className="text-[#F3ECE2]/25">·</span>
                  <span ref={photoSpeedRef} className="text-[#F3ECE2]">
                    {hud.photoSpeedMps} m/s
                  </span>
                  <span className="text-[#F3ECE2]/25">·</span>
                  <span ref={photoCoordsRef} className="text-[#D4A359]">
                    X 0 · Y 0 · Z 0
                  </span>
                  <span className="text-[#F3ECE2]/25">·</span>
                  <button
                    type="button"
                    onClick={onTogglePhotoMode}
                    className="text-[#F3ECE2] hover:text-[#D4A359] uppercase cursor-pointer"
                  >
                    [P / Esc] Exit
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* Standard Gameplay HUD */}
      {!hud.cinemaMode && !hud.photoMode && !hud.boardingTrainCutscene && hud.mode !== 'dead' && (
        <>
          {/* TOP-CENTER: NATIVE-FPS CANVAS LONG COMPASS TAPE + LOCATION / CLOCK / DOLLARS */}
          <div className="fixed top-3 left-1/2 -translate-x-1/2 flex flex-col items-center w-full max-w-[580px] px-3">
            <canvas
              ref={compassCanvasRef}
              className="w-full max-w-[560px] h-[44px]"
              aria-label="Frontier Compass"
            />
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2 font-mono-metrics text-[11px] text-[#F3ECE2] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
              <span className="font-display text-[12px] tracking-[0.14em] uppercase">
                {hud.indoorName ? `${hud.indoorName} · ${hud.region.name}` : hud.region.name}
              </span>
              <span className="text-[#F3ECE2]/35">·</span>
              <span className="text-[#D4A359]">{hud.clockLabel}</span>
              <span className="text-[#F3ECE2]/35">·</span>
              <span className="uppercase text-[#B6A898]">{hud.weather}</span>
              <span className="text-[#F3ECE2]/35">·</span>
              <span className="text-[#D4A359] font-semibold">${hud.money}</span>
            </div>
          </div>

          {/* TOP-LEFT: CLEAR ACTIVE MISSION & 100% EXPLORATION TRACKER CARD */}
          <div className="fixed top-4 left-5 flex flex-col gap-1.5 max-w-[265px]">
            <div className="hud-panel px-3.5 py-2.5 border-l-2 border-l-[#C84B31]">
              <div className="flex items-center justify-between gap-2 font-mono-metrics text-[10px] tracking-[0.16em] uppercase">
                <span className="text-[#C84B31] font-semibold">
                  {hud.chapterNumeral} · Mission
                </span>
                {missionDist !== null && (
                  <span className="text-[#F3ECE2]">{missionDist}m</span>
                )}
              </div>
              <div className="font-display text-xs tracking-[0.08em] uppercase text-[#F3ECE2] mt-0.5">
                {hud.chapterTitle}
              </div>
              <div className="font-narrative text-[12px] text-[#B6A898] leading-snug mt-1">
                {hud.objectiveText}
              </div>
              {hud.objectiveTarget && (
                <div className="mt-1.5 font-mono-metrics text-[10px] text-[#D4A359]">
                  ◆ Follow Crimson Beacon → {hud.objectiveTarget.label}
                </div>
              )}
              {hud.enemiesAliveCount > 0 && hud.mode === 'playing' && (
                <div className="mt-1 font-mono-metrics text-[10px] text-[#C84B31] font-semibold">
                  ● {hud.enemiesAliveCount} Hostile{hud.enemiesAliveCount > 1 ? 's' : ''} Remaining
                </div>
              )}
            </div>

            {/* Active Dynamic Side Quest Compact Tracker */}
            {hud.activeSideQuest && !hud.activeSideQuest.completed && (
              <div className="hud-panel px-3 py-2 border-l-2 border-l-[#D4A359] bg-[#14110F]/86">
                <div className="flex items-center justify-between gap-2 font-mono-metrics text-[10px] tracking-[0.14em] uppercase">
                  <span className="text-[#D4A359] font-semibold">Side Quest</span>
                  <span className="text-[#F3ECE2]">
                    +${hud.activeSideQuest.reward} ·{' '}
                    {Math.round(
                      Math.hypot(
                        hud.activeSideQuest.targetX - hud.playerX,
                        hud.activeSideQuest.targetZ - hud.playerZ
                      )
                    )}
                    m
                  </span>
                </div>
                <div className="font-display text-[11px] tracking-[0.08em] uppercase text-[#F3ECE2] mt-0.5 truncate">
                  {hud.activeSideQuest.title}
                </div>
                <div className="font-mono-metrics text-[10px] text-[#B6A898] truncate mt-0.5">
                  → {hud.activeSideQuest.targetLabel}
                </div>
              </div>
            )}

            {/* 100% Frontier Exploration Progress Mini-Bar */}
            <div className="hud-panel px-3 py-1.5 flex items-center justify-between gap-3 font-mono-metrics text-[10px] text-[#B6A898]">
              <span>Exploration {hud.completion.percent}%</span>
              <span className="text-[#D4A359]">
                Relics {hud.completion.relicsCount}/{hud.completion.relicsTotal}
              </span>
            </div>

            {!hud.pointerLocked && hud.mode === 'playing' && !hud.activeDialogue && (
              <div className="font-mono-metrics text-[10px] tracking-[0.12em] uppercase text-[#B6A898]/85 px-1">
                Click Viewport to Lock Aim · [Esc] Unlock
              </div>
            )}
          </div>

          {/* SMOOTH FADE-IN / FADE-OUT LOCATION & INTERIOR ARRIVAL BANNER */}
          {hud.regionBanner?.visible && (
            <div
              key={hud.regionBanner.id}
              className="fixed top-28 left-1/2 text-center animate-location-banner pointer-events-none"
            >
              <div className="flex items-center justify-center gap-4">
                <span className="h-[1px] w-14 bg-[#D4A359]/80" />
                <span className="font-display text-2xl md:text-3xl tracking-[0.2em] uppercase text-[#F3ECE2] drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                  {hud.regionBanner.name}
                </span>
                <span className="h-[1px] w-14 bg-[#D4A359]/80" />
              </div>
              <div className="font-mono-metrics text-[11px] tracking-[0.24em] uppercase text-[#D4A359] mt-1 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                {hud.regionBanner.subtitle}
              </div>
            </div>
          )}

          {/* ANIMATED FADE-IN / FADE-OUT EDITORIAL TOAST */}
          {hud.toast && (
            <div
              key={hud.toast.id}
              className="fixed top-16 right-5 hud-panel px-4 py-3 max-w-xs animate-toast-life"
              style={{
                borderLeftWidth: '3px',
                borderLeftColor:
                  hud.toast.accent === 'crimson'
                    ? '#C84B31'
                    : hud.toast.accent === 'brass'
                    ? '#D4A359'
                    : '#F3ECE2',
              }}
            >
              <div className="font-display text-xs tracking-[0.14em] uppercase text-[#F3ECE2]">
                {hud.toast.title}
              </div>
              {hud.toast.detail && (
                <div className="font-narrative text-xs text-[#B6A898] mt-0.5 leading-snug">
                  {hud.toast.detail}
                </div>
              )}
            </div>
          )}

          {/* BOTTOM-LEFT: NATIVE-FPS CANVAS RADAR + CORE GAUGES */}
          <div className="fixed bottom-5 left-6 flex items-end gap-4">
            <canvas
              ref={radarCanvasRef}
              style={{ width: minimapPx, height: minimapPx }}
              className="shrink-0"
              aria-label="Frontier Mini-Map Radar"
            />
            <div className="flex flex-col gap-2 pb-1">
              <div className="flex items-center gap-2.5">
                <CoreRingGauge label="Health" value={hud.health} coreValue={hud.healthCore} ringColor="#F3ECE2" icon="heart" />
                <CoreRingGauge label={hud.horseName} value={hud.horseStamina} coreValue={hud.horseStaminaCore} ringColor="#D4A359" icon="horse" />
                <CoreRingGauge label="Dead Eye" value={hud.deadEye} coreValue={hud.deadEyeCore} ringColor="#C84B31" icon="eye" />
              </div>
              <div className="font-mono-metrics text-[11px] text-[#B6A898] tracking-wide">
                Bond Lv.{hud.bondLevel}
                <span className="mx-1.5 text-[#F3ECE2]/25">·</span>
                Calm {Math.round(hud.horseCalmness)}%
                {!hud.mounted && (
                  <>
                    <span className="mx-1.5 text-[#F3ECE2]/25">·</span>
                    {hud.horseName} {Math.round(hud.horseDistance)}m
                  </>
                )}
              </div>
            </div>
          </div>

          {/* BOTTOM-RIGHT: RDR2-STYLE IN-RANGE NPC INTERACTION PROMPT, SAFE-ZONE, WEAPON HUD & GAIT */}
          <div className="fixed bottom-5 right-6 flex flex-col items-end gap-2">
            {hud.nearbyNpcPrompt &&
              hud.nearbyNpcPrompt.options.length > 0 &&
              hud.mode === 'playing' &&
              !hud.weaponWheelOpen &&
              !hud.activeDialogue && (
                <div className="hud-panel w-[312px] max-w-[86vw] border border-[#D4A359]/45 bg-[#14110F]/92 shadow-xl overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-[#F3ECE2]/12 bg-[#1A1512]/90">
                    <div className="font-display text-xs tracking-[0.14em] uppercase text-[#F3ECE2] truncate">
                      {hud.nearbyNpcPrompt.npcName}
                    </div>
                    <div className="font-mono-metrics text-[10px] tracking-[0.12em] uppercase text-[#D4A359] mt-0.5 truncate">
                      {hud.nearbyNpcPrompt.roleLabel} · {hud.nearbyNpcPrompt.personality}
                    </div>
                  </div>
                  <div className="py-1.5 px-2 flex flex-col gap-1">
                    {hud.nearbyNpcPrompt.options.map((opt, idx) => {
                      const isSelected = idx === hud.nearbyNpcPrompt!.selectedIndex;
                      return (
                        <div
                          key={opt.id}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 border-l-2 transition-colors ${
                            isSelected
                              ? 'border-l-[#D4A359] bg-[#D4A359]/16 text-[#F3ECE2]'
                              : 'border-l-transparent text-[#B6A898]'
                          }`}
                        >
                          <span className="font-narrative text-xs leading-snug truncate">
                            {opt.label}
                          </span>
                          {isSelected && (
                            <span className="font-mono-metrics text-[10px] tracking-wider uppercase px-1.5 py-0.5 bg-[#D4A359] text-[#14110F] font-semibold shrink-0">
                              E
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="px-3.5 py-1.5 border-t border-[#F3ECE2]/10 bg-[#120F0D]/80 font-mono-metrics text-[10px] tracking-[0.1em] uppercase text-[#B6A898] flex items-center justify-between gap-2">
                    <span>[X] / [↑↓] Select Option</span>
                    <span className="text-[#D4A359]">[E] Interact</span>
                  </div>
                </div>
              )}

            {hud.insideShopName && (
              <div className="hud-panel px-3 py-1.5 border border-[#D4A359]/60 bg-[#14110F]/90 flex items-center gap-2 font-mono-metrics text-[11px] text-[#D4A359]">
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span>Weapons Holstered · Inside {hud.insideShopName}</span>
              </div>
            )}
            {hud.mounted && (hud.gait === 'canter' || hud.gait === 'gallop') && (
              <div className="font-mono-metrics text-[11px] tracking-[0.16em] uppercase flex items-center gap-2">
                <span className={hud.spurPulseWindow ? 'text-[#D4A359]' : 'text-[#B6A898]/60'}>
                  {hud.spurPulseWindow ? '● TAP [SHIFT] IN RHYTHM' : '○ HOOFBEAT CADENCE'}
                </span>
                {hud.spurSyncStreak >= 2 && (
                  <span className="text-[#D4A359]">· Sync ×{hud.spurSyncStreak}</span>
                )}
              </div>
            )}
            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="font-display text-sm tracking-[0.14em] uppercase text-[#F3ECE2]">
                  {hud.boardedTrain ? 'Aboard Express' : hud.mounted ? GAIT_LABELS[hud.gait] : 'On Foot'}
                </div>
                {isUnarmed ? (
                  <div className="font-mono-metrics text-xs text-[#B6A898]">
                    <span className="text-[#D4A359]">Fists (Unarmed)</span>
                    <span className="mx-1.5 text-[#F3ECE2]/25">·</span>
                    <span>[LMB] Punch</span>
                    <span className="mx-1.5 text-[#F3ECE2]/25">·</span>
                    <span>[Tab] Weapons</span>
                  </div>
                ) : (
                  <div className="font-mono-metrics text-xs text-[#B6A898]">
                    {hud.mounted ? `${Math.round(hud.speedKmh)} km/h` : equippedWeaponDef.name}
                    <span className="mx-1.5 text-[#F3ECE2]/25">·</span>
                    {hud.reloading ? (
                      <span className="text-[#D4A359]">Reloading</span>
                    ) : (
                      <span>
                        {hud.ammo}/{hud.maxAmmo}
                      </span>
                    )}
                    <span className="mx-1.5 text-[#F3ECE2]/25">·</span>
                    <span className="text-[#B6A898]/80">[Tab] Weapons</span>
                  </div>
                )}
              </div>
              {isUnarmed ? (
                <div
                  className="w-11 h-11 rounded-full bg-[#14110F]/80 border border-[#D4A359]/35 flex items-center justify-center text-[#D4A359]"
                  title="Unarmed · Fists"
                >
                  <Hand className="w-5 h-5" />
                </div>
              ) : (
                <RevolverCylinder ammo={hud.ammo} maxAmmo={Math.min(8, hud.maxAmmo)} reloading={hud.reloading} />
              )}
            </div>
          </div>

          {/* CINEMATIC FRONTIER ONSCREEN CAPTIONS / NPC SPEECH SUBTITLE */}
          {hud.npcSpeechSubtitle && hud.mode === 'playing' && !hud.activeDialogue && (() => {
            const sub = hud.npcSpeechSubtitle;
            const isSilas = sub.speaker.trim().toLowerCase() === 'silas' || sub.speaker.trim().toLowerCase() === 'player';
            const showStep = typeof sub.lineCount === 'number' && sub.lineCount > 1;
            const stepNum = Math.min(sub.lineCount ?? 1, Math.max(1, (sub.lineIndex ?? 0) + 1));
            return (
              <div className="fixed bottom-24 left-1/2 -translate-x-1/2 max-w-[700px] w-[92vw] pointer-events-none flex justify-center">
                <div className="px-5 py-3 bg-[#120F0D]/90 border border-[#D4A359]/40 shadow-2xl flex flex-col items-center gap-1.5 text-center">
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    <span
                      className={`px-2 py-0.5 rounded-sm border font-mono-metrics text-[10px] tracking-[0.16em] uppercase font-semibold ${
                        isSilas
                          ? 'border-[#D4A359]/55 bg-[#D4A359]/16 text-[#D4A359]'
                          : 'border-[#F3ECE2]/30 bg-[#F3ECE2]/10 text-[#F3ECE2]'
                      }`}
                    >
                      {sub.speaker}
                    </span>
                    {sub.tone && (
                      <span className="font-narrative italic text-xs text-[#B6A898]">
                        ({sub.tone})
                      </span>
                    )}
                    {showStep && (
                      <span className="font-mono-metrics text-[10px] tracking-[0.12em] text-[#B6A898]/80 px-1.5 py-0.5 bg-[#1E1916] border border-[#F3ECE2]/12 rounded-sm">
                        {stepNum}/{sub.lineCount}
                      </span>
                    )}
                  </div>
                  <div className="font-narrative text-[15px] text-[#F3ECE2] leading-relaxed">
                    “{sub.text}”
                  </div>
                </div>
              </div>
            );
          })()}

          {/* BOTTOM-CENTER: CONTEXT ACTION HINT + COMPACT UTILITY STRIP */}
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 pointer-events-auto">
            {hud.contextActionHint && (
              <div className="font-mono-metrics text-[11px] tracking-[0.12em] text-[#F3ECE2] hud-panel px-3.5 py-1 mb-14 lg:mb-0 whitespace-nowrap animate-fade-up">
                {hud.contextActionHint}
              </div>
            )}

            <div className="hud-panel px-3 py-1.5 flex items-center gap-2.5 font-mono-metrics text-[11px] text-[#B6A898]">
              {!stripCollapsed && (
                <>
                  <button type="button" onClick={onOpenMap} className="flex items-center gap-1.5 hover:text-[#F3ECE2] cursor-pointer">
                    <BookOpen className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>[M] Map</span>
                  </button>
                  <span className="text-[#F3ECE2]/20">·</span>
                  <button type="button" onClick={onToggleCinema} className="flex items-center gap-1.5 hover:text-[#F3ECE2] cursor-pointer">
                    <Camera className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">[C] Cinema</span>
                  </button>
                  <span className="text-[#F3ECE2]/20">·</span>
                  <button
                    type="button"
                    onClick={onTogglePhotoMode}
                    className="flex items-center gap-1.5 hover:text-[#F3ECE2] cursor-pointer"
                    title="Basic Photo Mode Free-Fly Camera"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span className="hidden sm:inline">[P] Photo</span>
                  </button>
                  <span className="hidden lg:inline text-[#F3ECE2]/20">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = TIME_OPTIONS.findIndex((t) => t.id === hud.timeOfDay);
                      onSetTimeOfDay(TIME_OPTIONS[(idx + 1) % TIME_OPTIONS.length].id);
                    }}
                    className="hidden lg:flex items-center gap-1.5 hover:text-[#F3ECE2] cursor-pointer"
                    title="Cycle Time of Day"
                  >
                    <Sun className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span className="uppercase text-[#D4A359]">{hud.timeOfDay === 'twilight' ? 'Night' : hud.timeOfDay}</span>
                  </button>
                  <span className="hidden lg:inline text-[#F3ECE2]/20">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = WEATHER_OPTIONS.findIndex((w) => w.id === hud.weather);
                      onSetWeather(WEATHER_OPTIONS[(idx + 1) % WEATHER_OPTIONS.length].id);
                    }}
                    className="hidden lg:flex items-center gap-1.5 hover:text-[#F3ECE2] cursor-pointer"
                    title="Cycle Frontier Weather"
                  >
                    <CloudRain className="w-3.5 h-3.5 text-[#B6A898]" />
                    <span className="uppercase text-[#F3ECE2]">{hud.weather}</span>
                  </button>
                  <span className="text-[#F3ECE2]/20">·</span>
                  <button type="button" onClick={onToggleMute} className="hover:text-[#F3ECE2] cursor-pointer" aria-label={hud.muted ? 'Unmute' : 'Mute'}>
                    {hud.muted ? <VolumeX className="w-3.5 h-3.5 text-[#C84B31]" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                  <button type="button" onClick={onOpenSettings} className="flex items-center gap-1 hover:text-[#F3ECE2] cursor-pointer" aria-label="Settings">
                    <Settings className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">[O] Settings</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setStripCollapsed((v) => !v)}
                className="text-[#B6A898] hover:text-[#F3ECE2] cursor-pointer"
                aria-label={stripCollapsed ? 'Expand utility strip' : 'Collapse utility strip'}
              >
                {stripCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </>
      )}

      {/* FALLEN OVERLAY */}
      {hud.mode === 'dead' && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#14110F]/86 pointer-events-auto animate-fade-up">
          <div className="font-mono-metrics text-xs tracking-[0.26em] uppercase text-[#C84B31]">
            Outdrawn in Red Mesa Territory
          </div>
          <h2 className="font-display text-4xl md:text-5xl tracking-[0.14em] uppercase text-[#F3ECE2] mt-2">
            SILAS FELL
          </h2>
          <p className="font-narrative text-base text-[#B6A898] mt-3 max-w-md text-center">
            Steady your aim and trigger Dead Eye [X] to paint targets before unleashing your volley.
          </p>
          <button
            type="button"
            onClick={onRespawn}
            className="mt-7 px-8 py-3 bg-[#C84B31] hover:bg-[#d8583d] text-[#F3ECE2] font-display text-sm tracking-[0.18em] uppercase cursor-pointer"
          >
            Retry Encounter
          </button>
        </div>
      )}

      {/* WebGL Context Lost Guard */}
      {hud.contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14110F]/95 pointer-events-auto">
          <div className="hud-panel-solid px-8 py-6 text-center max-w-md">
            <h3 className="font-display text-xl text-[#F3ECE2]">Graphics Context Paused</h3>
            <p className="font-narrative text-sm text-[#B6A898] mt-2">
              Restoring the frontier renderer automatically…
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
