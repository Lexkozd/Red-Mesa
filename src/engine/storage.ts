import type { HorseBreedId, WeaponId } from './economy';
import { REGIONS, nearestRegion } from './terrain';
import {
  DEFAULT_DYN_RES_STRENGTH,
  DEFAULT_MINIMAP_SIZE,
  DEFAULT_MINIMAP_ZOOM,
  DEFAULT_VIDEO_SETTINGS,
  DRAW_DISTANCE_STEP,
  MAX_DRAW_DISTANCE,
  MAX_DYN_RES_STRENGTH,
  MAX_MINIMAP_SIZE,
  MAX_MINIMAP_ZOOM,
  MIN_DRAW_DISTANCE,
  MIN_DYN_RES_STRENGTH,
  MIN_MINIMAP_SIZE,
  MIN_MINIMAP_ZOOM,
  VIDEO_PRESETS,
  type AmbientOcclusionQuality,
  type BarberAppearance,
  type BeardStyle,
  type EquippedSlot,
  type GraphicsPreset,
  type HatStyle,
  type LodQuality,
  type RegionId,
  type RtxQuality,
  type SaveSnapshot,
  type ShadowQuality,
  type SideQuestState,
  type TimeOfDay,
  type TrainSaveSnapshot,
  type VideoSettings,
  type WagonSaveSnapshot,
  type WaypointTarget,
  type WeatherType,
  type CrowdNpcSaveEntry,
  type HeroNpcSaveEntry,
  type NpcWorldSaveSnapshot,
} from './types';

const STORAGE_KEY = 'red_mesa_dust_redemption_save_v1';
const SLOTS_STORAGE_KEY = 'red_mesa_save_slots_v3';
const BACKUPS_STORAGE_KEY = 'red_mesa_save_backups_v3';
const SETTINGS_KEY = 'red_mesa_video_settings_v1';

export const CURRENT_GAME_VERSION = '1.7.0';
export const SAVE_VERSION = 5;

export type SaveStorageMode = 'disk' | 'directory' | 'local';

export interface SaveSlotRecord {
  slotId: string;
  slotName: string;
  gameVersion: string;
  schemaVersion: number;
  savedAt: number;
  chapter: number;
  regionName: string;
  money: number;
  completionPercent: number;
  isLegacy: boolean;
  storageMode: SaveStorageMode;
  snapshot: SaveSnapshot;
}

interface FsWritableLike {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

interface FsFileHandleLike {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<FsWritableLike>;
}

interface FsDirectoryHandleLike {
  kind: 'directory';
  name: string;
  entries: () => AsyncIterable<[string, FsFileHandleLike | FsDirectoryHandleLike]>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FsFileHandleLike>;
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<FsDirectoryHandleLike>;
  removeEntry: (name: string) => Promise<void>;
}

interface LocalSlotEntry {
  slotId: string;
  rawJson: string;
  savedAt: number;
}

interface LocalBackupEntry {
  key: string;
  slotId: string;
  oldVersion: string;
  backedUpAt: number;
  rawJson: string;
}

const VALID_PRESETS: readonly GraphicsPreset[] = ['low', 'medium', 'high', 'ultra', 'custom'];
const VALID_LODS: readonly LodQuality[] = ['low', 'medium', 'high', 'ultra'];
const VALID_SHADOWS: readonly ShadowQuality[] = ['off', 'low', 'medium', 'ultra'];
const VALID_AO: readonly AmbientOcclusionQuality[] = ['off', 'low', 'high'];
const VALID_RTX: readonly RtxQuality[] = ['off', 'low', 'medium', 'high', 'ultra'];
const VALID_TIMES: readonly TimeOfDay[] = ['dawn', 'noon', 'golden', 'twilight'];
const VALID_WEATHERS: readonly WeatherType[] = ['clear', 'overcast', 'rain', 'dust'];
const VALID_WEAPONS: readonly WeaponId[] = ['schofield', 'volcanic', 'winchester', 'coach_shotgun'];
const VALID_HORSES: readonly HorseBreedId[] = [
  'cinder_bay',
  'ghost_arabian',
  'obsidian_war',
  'sunburst_palomino',
];
const VALID_BEARDS: readonly BeardStyle[] = ['stubble', 'clean', 'full_beard', 'mustache'];
const VALID_HATS: readonly HatStyle[] = ['black_stetson', 'tan_rancher', 'cavalry'];
const VALID_REGIONS: readonly RegionId[] = REGIONS.map((r) => r.id);
const VALID_TRAIN_STATES: readonly TrainSaveSnapshot['state'][] = ['moving', 'stopping', 'stopped'];

const LEGACY_VIEW_DISTANCE_METERS: Record<string, number> = {
  near: 420,
  balanced: 900,
  far: 1800,
  ultra: 5000,
  max: MAX_DRAW_DISTANCE,
};

let diskApiAvailable: boolean | null = null;
let connectedDirHandle: FsDirectoryHandleLike | null = null;
let activeStorageMode: SaveStorageMode = 'local';
let lastBackupNotice: string | null = null;
let autosaveDiskInFlight = false;
let queuedAutosavePayload: SaveSnapshot | null = null;

function isHttpProtocol(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'http:' || window.location.protocol === 'https:';
}

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function clampDrawDistance(meters: number, snapToStep = false): number {
  if (!Number.isFinite(meters)) return DEFAULT_VIDEO_SETTINGS.drawDistance;
  const rounded = snapToStep
    ? Math.round(meters / DRAW_DISTANCE_STEP) * DRAW_DISTANCE_STEP
    : Math.round(meters);
  return Math.max(MIN_DRAW_DISTANCE, Math.min(MAX_DRAW_DISTANCE, rounded));
}

function deriveLegacyDrawDistance(raw: Record<string, unknown>, preset: GraphicsPreset): number {
  if (typeof raw.drawDistance === 'number' && Number.isFinite(raw.drawDistance)) {
    return clampDrawDistance(raw.drawDistance);
  }

  // Non-custom presets map directly to their new preset drawDistance defaults
  if (preset !== 'custom') {
    const presetDist = VIDEO_PRESETS[preset].drawDistance;
    if (typeof presetDist === 'number' && Number.isFinite(presetDist)) {
      return clampDrawDistance(presetDist);
    }
  }

  // Prefer legacy multiplier if present (0.7 -> ~340, 1.0 -> 540, 1.4 -> ~820, 2.1 -> ~1300, 2.8 -> 1800)
  if (typeof raw.drawDistanceMultiplier === 'number' && Number.isFinite(raw.drawDistanceMultiplier)) {
    const estimated = raw.drawDistanceMultiplier * 700 - 160;
    return clampDrawDistance(estimated, true);
  }

  // Fallback to legacy named viewDistance preset
  if (typeof raw.viewDistance === 'string' && raw.viewDistance in LEGACY_VIEW_DISTANCE_METERS) {
    return clampDrawDistance(LEGACY_VIEW_DISTANCE_METERS[raw.viewDistance]);
  }

  // Fallback to legacy per-category distances if saved without multiplier/viewDistance
  const legacySamples = [raw.buildingDrawDistance, raw.treeDrawDistance].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  );
  if (legacySamples.length > 0) {
    const avg = legacySamples.reduce((sum, n) => sum + n, 0) / legacySamples.length;
    return clampDrawDistance(avg, true);
  }

  return DEFAULT_VIDEO_SETTINGS.drawDistance;
}

export function migrateVideoSettings(input: unknown): VideoSettings {
  if (!input || typeof input !== 'object') {
    return { ...DEFAULT_VIDEO_SETTINGS };
  }
  const raw = input as Record<string, unknown>;

  const preset: GraphicsPreset =
    typeof raw.preset === 'string' && (VALID_PRESETS as readonly string[]).includes(raw.preset)
      ? (raw.preset as GraphicsPreset)
      : DEFAULT_VIDEO_SETTINGS.preset;

  const shadowQuality: ShadowQuality =
    typeof raw.shadowQuality === 'string' &&
    (VALID_SHADOWS as readonly string[]).includes(raw.shadowQuality)
      ? (raw.shadowQuality as ShadowQuality)
      : DEFAULT_VIDEO_SETTINGS.shadowQuality;

  const lodQuality: LodQuality =
    typeof raw.lodQuality === 'string' && (VALID_LODS as readonly string[]).includes(raw.lodQuality)
      ? (raw.lodQuality as LodQuality)
      : DEFAULT_VIDEO_SETTINGS.lodQuality;

  const ambientOcclusion: AmbientOcclusionQuality =
    typeof raw.ambientOcclusion === 'string' &&
    (VALID_AO as readonly string[]).includes(raw.ambientOcclusion)
      ? (raw.ambientOcclusion as AmbientOcclusionQuality)
      : DEFAULT_VIDEO_SETTINGS.ambientOcclusion;

  let rtxQuality: RtxQuality;
  if (typeof raw.rtxQuality === 'string' && (VALID_RTX as readonly string[]).includes(raw.rtxQuality)) {
    rtxQuality = raw.rtxQuality as RtxQuality;
  } else if (typeof raw.rtxEnabled === 'boolean') {
    if (!raw.rtxEnabled) {
      rtxQuality = 'off';
    } else if (preset === 'ultra') {
      rtxQuality = 'ultra';
    } else if (preset === 'medium' || preset === 'low') {
      rtxQuality = 'low';
    } else {
      rtxQuality = 'high';
    }
  } else if (preset !== 'custom' && VIDEO_PRESETS[preset].rtxQuality) {
    rtxQuality = VIDEO_PRESETS[preset].rtxQuality!;
  } else {
    rtxQuality = DEFAULT_VIDEO_SETTINGS.rtxQuality;
  }

  const fpsLimitRaw =
    typeof raw.fpsLimit === 'number' && Number.isFinite(raw.fpsLimit)
      ? Math.round(raw.fpsLimit)
      : DEFAULT_VIDEO_SETTINGS.fpsLimit;
  const fpsLimit = fpsLimitRaw <= 0 ? 0 : Math.max(5, Math.min(360, fpsLimitRaw));

  return {
    preset,
    resolutionScale: clampFinite(raw.resolutionScale, 0.25, 2.0, DEFAULT_VIDEO_SETTINGS.resolutionScale),
    shadowQuality,
    shadowMapSize: Math.round(
      clampFinite(raw.shadowMapSize, 256, 4096, DEFAULT_VIDEO_SETTINGS.shadowMapSize)
    ),
    shadowDistance: Math.round(
      clampFinite(raw.shadowDistance, 35, 240, DEFAULT_VIDEO_SETTINGS.shadowDistance)
    ),
    drawDistance: deriveLegacyDrawDistance(raw, preset),
    lodQuality,
    modelLodDistance: Math.round(
      clampFinite(raw.modelLodDistance, 35, 600, DEFAULT_VIDEO_SETTINGS.modelLodDistance)
    ),
    grassDensity: Math.round(
      clampFinite(raw.grassDensity, 0, 100, DEFAULT_VIDEO_SETTINGS.grassDensity)
    ),
    minimapSize: Math.round(
      clampFinite(raw.minimapSize, MIN_MINIMAP_SIZE, MAX_MINIMAP_SIZE, DEFAULT_MINIMAP_SIZE)
    ),
    minimapZoom: Number(
      clampFinite(raw.minimapZoom, MIN_MINIMAP_ZOOM, MAX_MINIMAP_ZOOM, DEFAULT_MINIMAP_ZOOM).toFixed(2)
    ),
    dynamicResolutionStrength: Math.round(
      clampFinite(
        raw.dynamicResolutionStrength,
        MIN_DYN_RES_STRENGTH,
        MAX_DYN_RES_STRENGTH,
        DEFAULT_DYN_RES_STRENGTH
      )
    ),
    baseFov: Math.round(clampFinite(raw.baseFov, 35, 110, DEFAULT_VIDEO_SETTINGS.baseFov)),
    mouseSensitivity: clampFinite(
      raw.mouseSensitivity,
      0.25,
      3.0,
      DEFAULT_VIDEO_SETTINGS.mouseSensitivity
    ),
    ambientOcclusion,
    rtxQuality,
    rtxEnabled: rtxQuality !== 'off',
    cameraCulling:
      typeof raw.cameraCulling === 'boolean' ? raw.cameraCulling : DEFAULT_VIDEO_SETTINGS.cameraCulling,
    dynamicResolution:
      typeof raw.dynamicResolution === 'boolean'
        ? raw.dynamicResolution
        : DEFAULT_VIDEO_SETTINGS.dynamicResolution,
    fpsLimit,
    showFps: typeof raw.showFps === 'boolean' ? raw.showFps : DEFAULT_VIDEO_SETTINGS.showFps,
    reducedMotion:
      typeof raw.reducedMotion === 'boolean' ? raw.reducedMotion : DEFAULT_VIDEO_SETTINGS.reducedMotion,
  };
}

export function sanitizeSlotId(input: string): string {
  return input
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

function sanitizeVersionTag(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^v+/i, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return cleaned || 'legacy';
}

function inferLegacyGameVersion(schemaVersion: number): string {
  if (schemaVersion <= 1) return '1.0.0';
  if (schemaVersion === 2) return '1.4.0';
  if (schemaVersion === 3) return '1.5.0';
  if (schemaVersion === 4) return '1.6.0';
  return CURRENT_GAME_VERSION;
}

function migrateNpcWorldSnapshot(raw: unknown): NpcWorldSaveSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.heroes) && !Array.isArray(obj.crowds)) return null;

  const heroes: HeroNpcSaveEntry[] = [];
  if (Array.isArray(obj.heroes)) {
    for (const item of obj.heroes) {
      if (!item || typeof item !== 'object') continue;
      const h = item as Record<string, unknown>;
      if (typeof h.id !== 'string' || !h.id.trim()) continue;
      heroes.push({
        id: h.id.trim(),
        x: clampFinite(h.x, -2100, 2100, 0),
        y: clampFinite(h.y, -50, 400, 0),
        z: clampFinite(h.z, -2100, 2100, 0),
        heading: clampFinite(h.heading, -Math.PI * 4, Math.PI * 4, 0),
        alive: typeof h.alive === 'boolean' ? h.alive : true,
        hp: clampFinite(h.hp, 0, 1000, 100),
      });
    }
  }

  const crowds: CrowdNpcSaveEntry[] = [];
  if (Array.isArray(obj.crowds)) {
    for (const item of obj.crowds) {
      if (!item || typeof item !== 'object') continue;
      const c = item as Record<string, unknown>;
      crowds.push({
        x: clampFinite(c.x, -2100, 2100, 0),
        y: clampFinite(c.y, -50, 400, 0),
        z: clampFinite(c.z, -2100, 2100, 0),
        heading: clampFinite(c.heading, -Math.PI * 4, Math.PI * 4, 0),
        alive: typeof c.alive === 'boolean' ? c.alive : true,
        state: typeof c.state === 'string' && c.state.trim() ? c.state.trim() : 'walk',
        fleeTimer: clampFinite(c.fleeTimer, 0, 120, 0),
      });
    }
  }

  return { heroes, crowds };
}

function migrateWagonSnapshots(raw: unknown): WagonSaveSnapshot[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: WagonSaveSnapshot[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const w = item as Record<string, unknown>;
    const id = typeof w.id === 'string' && w.id.trim() ? w.id.trim() : `wagon_${i}`;
    const dist = typeof w.dist === 'number' && Number.isFinite(w.dist) ? w.dist : 0;
    const direction: 1 | -1 = w.direction === -1 ? -1 : 1;
    const currentSpeed = clampFinite(w.currentSpeed, 0, 40, 4);
    const stopTimer =
      typeof w.stopTimer === 'number' && Number.isFinite(w.stopTimer)
        ? clampFinite(w.stopTimer, 0, 120, 0)
        : undefined;
    out.push({
      id,
      dist,
      direction,
      currentSpeed,
      ...(stopTimer !== undefined ? { stopTimer } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

function migrateCustomWaypoint(raw: unknown): WaypointTarget | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const wp = raw as Record<string, unknown>;
  if (
    typeof wp.x !== 'number' ||
    !Number.isFinite(wp.x) ||
    typeof wp.z !== 'number' ||
    !Number.isFinite(wp.z)
  ) {
    return null;
  }
  const kind: WaypointTarget['kind'] =
    wp.kind === 'mission' || wp.kind === 'horse' ? wp.kind : 'custom';
  return {
    x: clampFinite(wp.x, -1980, 1980, 0),
    z: clampFinite(wp.z, -1980, 1980, 0),
    label: typeof wp.label === 'string' && wp.label.trim() ? wp.label.trim() : 'Waypoint',
    kind,
  };
}

function migrateTrainSnapshots(raw: unknown): TrainSaveSnapshot[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: TrainSaveSnapshot[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim().length > 0 ? obj.id.trim() : `train_${i}`;
    const dist = typeof obj.dist === 'number' && Number.isFinite(obj.dist) ? obj.dist : 0;
    const speed = clampFinite(obj.speed, 0, 80, 0);
    const state: TrainSaveSnapshot['state'] =
      typeof obj.state === 'string' &&
      (VALID_TRAIN_STATES as readonly string[]).includes(obj.state)
        ? (obj.state as TrainSaveSnapshot['state'])
        : 'moving';
    const stopTimer = clampFinite(obj.stopTimer, 0, 120, 0);
    const timberLoadProgress =
      typeof obj.timberLoadProgress === 'number' && Number.isFinite(obj.timberLoadProgress)
        ? clampFinite(obj.timberLoadProgress, 0, 1, 0)
        : undefined;
    out.push({
      id,
      dist,
      speed,
      state,
      stopTimer,
      ...(timberLoadProgress !== undefined ? { timberLoadProgress } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

function migrateSideQuestState(raw: unknown): SideQuestState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    typeof obj.title !== 'string' ||
    typeof obj.targetX !== 'number' ||
    !Number.isFinite(obj.targetX) ||
    typeof obj.targetZ !== 'number' ||
    !Number.isFinite(obj.targetZ)
  ) {
    return null;
  }
  return {
    id: obj.id,
    title: obj.title,
    detail: typeof obj.detail === 'string' ? obj.detail : '',
    targetX: clampFinite(obj.targetX, -1980, 1980, 0),
    targetZ: clampFinite(obj.targetZ, -1980, 1980, 0),
    targetLabel: typeof obj.targetLabel === 'string' ? obj.targetLabel : obj.title,
    reward: Math.max(0, Math.round(clampFinite(obj.reward, 0, 10000, 45))),
    completed: typeof obj.completed === 'boolean' ? obj.completed : false,
  };
}

function presetToDefaultHour(tod: TimeOfDay): number {
  switch (tod) {
    case 'dawn':
      return 6.4;
    case 'golden':
      return 17.5;
    case 'twilight':
      return 20.6;
    case 'noon':
    default:
      return 10.25;
  }
}

export function computeSnapshotCompletionPercent(snap: Partial<SaveSnapshot>): number {
  const regions = Array.isArray(snap.discoveredRegions) ? snap.discoveredRegions.length : 1;
  const interiors = Array.isArray(snap.visitedInteriors) ? snap.visitedInteriors.length : 0;
  const relics = Array.isArray(snap.collectedRelics) ? snap.collectedRelics.length : 0;
  const chapter = typeof snap.chapter === 'number' && Number.isFinite(snap.chapter) ? snap.chapter : 1;
  const chaptersCompleted = Math.min(5, Math.max(0, chapter - 1));
  const weapons = Array.isArray(snap.ownedWeapons) ? snap.ownedWeapons.length : 1;
  const horses = Array.isArray(snap.ownedHorses) ? snap.ownedHorses.length : 1;
  const poker = typeof snap.pokerHandsWon === 'number' && snap.pokerHandsWon > 0 ? 3 : 0;
  const haircuts = typeof snap.haircutsTaken === 'number' && snap.haircutsTaken > 0 ? 2 : 0;
  const trainRides = typeof snap.trainRidesTaken === 'number' && snap.trainRidesTaken > 0 ? 3 : 0;

  const score =
    (Math.min(REGIONS.length, regions) / REGIONS.length) * 20 +
    (Math.min(9, interiors) / 9) * 20 +
    (Math.min(12, relics) / 12) * 25 +
    (chaptersCompleted / 5) * 15 +
    (Math.min(4, weapons) / 4) * 6 +
    (Math.min(4, horses) / 4) * 6 +
    poker +
    haircuts +
    trainRides;
  return Math.min(100, Math.max(0, Math.round(score)));
}

/**
 * Migrates v1, v2, v3, or partially populated SaveSnapshot data into a complete,
 * forward-compatible SaveSnapshot.
 */
export function migrateSaveSnapshot(
  input: unknown,
  options?: { preserveOriginalVersion?: boolean }
): SaveSnapshot {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const rawSchema =
    typeof raw.version === 'number' && Number.isFinite(raw.version) ? Math.floor(raw.version) : 1;
  const rawGameVersion =
    typeof raw.gameVersion === 'string' && raw.gameVersion.trim().length > 0
      ? raw.gameVersion.trim()
      : inferLegacyGameVersion(rawSchema);

  const timeOfDay: TimeOfDay =
    typeof raw.timeOfDay === 'string' && (VALID_TIMES as readonly string[]).includes(raw.timeOfDay)
      ? (raw.timeOfDay as TimeOfDay)
      : 'noon';

  const weather: WeatherType =
    typeof raw.weather === 'string' && (VALID_WEATHERS as readonly string[]).includes(raw.weather)
      ? (raw.weather as WeatherType)
      : 'clear';

  const ownedWeaponsRaw = Array.isArray(raw.ownedWeapons)
    ? raw.ownedWeapons.filter(
        (w): w is WeaponId => typeof w === 'string' && (VALID_WEAPONS as readonly string[]).includes(w)
      )
    : [];
  const ownedWeapons: WeaponId[] = ownedWeaponsRaw.length > 0 ? Array.from(new Set(ownedWeaponsRaw)) : ['schofield'];
  const equippedWeapon: WeaponId =
    typeof raw.equippedWeapon === 'string' && ownedWeapons.includes(raw.equippedWeapon as WeaponId)
      ? (raw.equippedWeapon as WeaponId)
      : ownedWeapons[0];
  const equippedSlot: EquippedSlot =
    raw.equippedSlot === 'fists'
      ? 'fists'
      : typeof raw.equippedSlot === 'string' && ownedWeapons.includes(raw.equippedSlot as WeaponId)
        ? (raw.equippedSlot as WeaponId)
        : 'fists';

  const ownedHorsesRaw = Array.isArray(raw.ownedHorses)
    ? raw.ownedHorses.filter(
        (h): h is HorseBreedId => typeof h === 'string' && (VALID_HORSES as readonly string[]).includes(h)
      )
    : [];
  const ownedHorses: HorseBreedId[] =
    ownedHorsesRaw.length > 0 ? Array.from(new Set(ownedHorsesRaw)) : ['cinder_bay'];
  const activeHorseBreed: HorseBreedId =
    typeof raw.activeHorseBreed === 'string' && ownedHorses.includes(raw.activeHorseBreed as HorseBreedId)
      ? (raw.activeHorseBreed as HorseBreedId)
      : ownedHorses[0];

  const discoveredRegionsRaw = Array.isArray(raw.discoveredRegions)
    ? raw.discoveredRegions.filter(
        (r): r is RegionId => typeof r === 'string' && (VALID_REGIONS as readonly string[]).includes(r)
      )
    : [];
  const discoveredRegions: RegionId[] =
    discoveredRegionsRaw.length > 0 ? Array.from(new Set(discoveredRegionsRaw)) : ['cinder_ridge'];

  const unlockedJournalIds = Array.isArray(raw.unlockedJournalIds)
    ? Array.from(new Set(raw.unlockedJournalIds.filter((j): j is string => typeof j === 'string')))
    : ['j_ch1'];
  if (unlockedJournalIds.length === 0) unlockedJournalIds.push('j_ch1');

  const completedDuels = Array.isArray(raw.completedDuels)
    ? Array.from(new Set(raw.completedDuels.filter((d): d is string => typeof d === 'string')))
    : [];

  const visitedInteriors = Array.isArray(raw.visitedInteriors)
    ? Array.from(new Set(raw.visitedInteriors.filter((v): v is string => typeof v === 'string')))
    : [];

  const collectedRelics = Array.isArray(raw.collectedRelics)
    ? Array.from(new Set(raw.collectedRelics.filter((r): r is string => typeof r === 'string')))
    : [];

  const rawAppearance =
    raw.appearance && typeof raw.appearance === 'object'
      ? (raw.appearance as Record<string, unknown>)
      : {};
  const appearance: BarberAppearance = {
    beard:
      typeof rawAppearance.beard === 'string' &&
      (VALID_BEARDS as readonly string[]).includes(rawAppearance.beard)
        ? (rawAppearance.beard as BeardStyle)
        : 'stubble',
    hat:
      typeof rawAppearance.hat === 'string' &&
      (VALID_HATS as readonly string[]).includes(rawAppearance.hat)
        ? (rawAppearance.hat as HatStyle)
        : 'black_stetson',
  };

  const defaultRegion = REGIONS[0];
  const playerX = clampFinite(raw.playerX, -1980, 1980, defaultRegion.x);
  const playerZ = clampFinite(raw.playerZ, -1980, 1980, defaultRegion.z);
  const horseX = clampFinite(raw.horseX, -1980, 1980, playerX + 4);
  const horseZ = clampFinite(raw.horseZ, -1980, 1980, playerZ - 4);

  const dayTimeHoursRaw =
    typeof raw.dayTimeHours === 'number' && Number.isFinite(raw.dayTimeHours)
      ? ((raw.dayTimeHours % 24) + 24) % 24
      : presetToDefaultHour(timeOfDay);

  const migrated: SaveSnapshot = {
    version: options?.preserveOriginalVersion ? rawSchema : SAVE_VERSION,
    gameVersion: options?.preserveOriginalVersion ? rawGameVersion : CURRENT_GAME_VERSION,
    slotName:
      typeof raw.slotName === 'string' && raw.slotName.trim().length > 0
        ? raw.slotName.trim()
        : undefined,
    savedAt:
      typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt) ? raw.savedAt : Date.now(),
    chapter: Math.round(clampFinite(raw.chapter, 1, 6, 1)),
    missionStage: Math.max(0, Math.round(clampFinite(raw.missionStage, 0, 20, 0))),
    playerX,
    playerZ,
    playerHeading: clampFinite(raw.playerHeading, -Math.PI * 4, Math.PI * 4, -0.78),
    horseX,
    horseZ,
    horseHeading: clampFinite(raw.horseHeading, -Math.PI * 4, Math.PI * 4, -0.78),
    mounted: typeof raw.mounted === 'boolean' ? raw.mounted : true,
    health: clampFinite(raw.health, 1, 100, 100),
    horseStamina: clampFinite(raw.horseStamina, 0, 100, 100),
    horseCalmness: clampFinite(raw.horseCalmness, 0, 100, 95),
    deadEye: clampFinite(raw.deadEye, 0, 100, 100),
    bondLevel: Math.round(clampFinite(raw.bondLevel, 1, 4, 1)),
    bondXp: Math.max(0, Math.round(clampFinite(raw.bondXp, 0, 100000, 15))),
    discoveredRegions,
    unlockedJournalIds,
    timeOfDay,
    muted: typeof raw.muted === 'boolean' ? raw.muted : false,
    volume: clampFinite(raw.volume, 0, 1, 0.72),
    completedDuels,
    videoSettings: raw.videoSettings ? migrateVideoSettings(raw.videoSettings) : undefined,
    money: Math.max(0, Math.round(clampFinite(raw.money, 0, 9999999, 140))),
    trainTickets: Math.max(0, Math.round(clampFinite(raw.trainTickets, 0, 999, 1))),
    ownedWeapons,
    equippedWeapon,
    equippedSlot,
    ownedHorses,
    activeHorseBreed,
    dayTimeHours: dayTimeHoursRaw,
    weather,
    visitedInteriors,
    collectedRelics,
    appearance,
    pokerHandsWon: Math.max(0, Math.round(clampFinite(raw.pokerHandsWon, 0, 100000, 0))),
    haircutsTaken: Math.max(0, Math.round(clampFinite(raw.haircutsTaken, 0, 100000, 0))),
    trainRidesTaken: Math.max(0, Math.round(clampFinite(raw.trainRidesTaken, 0, 100000, 0))),
    npcsGreeted: Math.max(0, Math.round(clampFinite(raw.npcsGreeted, 0, 100000, 0))),
    boardedTrain: typeof raw.boardedTrain === 'boolean' ? raw.boardedTrain : false,
    boardedTrainIndex: Math.max(0, Math.round(clampFinite(raw.boardedTrainIndex, 0, 8, 0))),
    trainSnapshots: migrateTrainSnapshots(raw.trainSnapshots),
    activeSideQuest: migrateSideQuestState(raw.activeSideQuest),
    npcSnapshot: migrateNpcWorldSnapshot(raw.npcSnapshot),
    wagonSnapshots: migrateWagonSnapshots(raw.wagonSnapshots),
    customWaypoint: migrateCustomWaypoint(raw.customWaypoint),
  };

  return migrated;
}

export function buildSaveSlotRecord(
  slotId: string,
  rawSnapshot: unknown,
  storageMode: SaveStorageMode
): SaveSlotRecord {
  const rawObj = (rawSnapshot && typeof rawSnapshot === 'object' ? rawSnapshot : {}) as Record<
    string,
    unknown
  >;
  const schemaVersion =
    typeof rawObj.version === 'number' && Number.isFinite(rawObj.version)
      ? Math.floor(rawObj.version)
      : 1;
  const gameVersion =
    typeof rawObj.gameVersion === 'string' && rawObj.gameVersion.trim().length > 0
      ? rawObj.gameVersion.trim()
      : inferLegacyGameVersion(schemaVersion);
  const preservedSnap = migrateSaveSnapshot(rawObj, { preserveOriginalVersion: true });
  const slotName =
    typeof rawObj.slotName === 'string' && rawObj.slotName.trim().length > 0
      ? rawObj.slotName.trim()
      : slotId;
  const isLegacy = schemaVersion < SAVE_VERSION || gameVersion !== CURRENT_GAME_VERSION;

  return {
    slotId,
    slotName,
    gameVersion,
    schemaVersion,
    savedAt: preservedSnap.savedAt,
    chapter: preservedSnap.chapter,
    regionName: nearestRegion(preservedSnap.playerX, preservedSnap.playerZ).name,
    money: preservedSnap.money ?? 140,
    completionPercent: computeSnapshotCompletionPercent(preservedSnap),
    isLegacy,
    storageMode,
    snapshot: preservedSnap,
  };
}

function readLocalSlotStore(): Record<string, LocalSlotEntry> {
  try {
    const raw = window.localStorage.getItem(SLOTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, LocalSlotEntry>;
  } catch {
    return {};
  }
}

function writeLocalSlotStore(store: Record<string, LocalSlotEntry>): void {
  try {
    window.localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore localStorage quota errors
  }
}

function writeLocalBackupEntry(slotId: string, oldVersion: string, rawJson: string): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const key = `${slotId}_v${sanitizeVersionTag(oldVersion)}_${timestamp}.json`;
  try {
    const raw = window.localStorage.getItem(BACKUPS_STORAGE_KEY);
    const list: LocalBackupEntry[] = raw ? (JSON.parse(raw) as LocalBackupEntry[]) : [];
    const safeList = Array.isArray(list) ? list : [];
    safeList.unshift({
      key,
      slotId,
      oldVersion,
      backedUpAt: Date.now(),
      rawJson,
    });
    // Retain up to 24 recent backups in browser storage
    window.localStorage.setItem(BACKUPS_STORAGE_KEY, JSON.stringify(safeList.slice(0, 24)));
  } catch {
    // Ignore quota errors
  }
  return `local-backups/${key}`;
}

export function getActiveStorageMode(): SaveStorageMode {
  return activeStorageMode;
}

export function getConnectedSavesFolderName(): string | null {
  return connectedDirHandle?.name ?? null;
}

export function getLastBackupNotice(): string | null {
  return lastBackupNotice;
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

export async function connectSavesDirectory(): Promise<{
  ok: boolean;
  folderName?: string;
  error?: string;
}> {
  if (!supportsDirectoryPicker()) {
    return { ok: false, error: 'Your browser does not support direct local folder access.' };
  }
  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: {
          id?: string;
          mode?: 'read' | 'readwrite';
        }) => Promise<FsDirectoryHandleLike>;
      }
    ).showDirectoryPicker;
    const handle = await picker({ id: 'red-mesa-saves', mode: 'readwrite' });
    connectedDirHandle = handle;
    activeStorageMode = 'directory';
    return { ok: true, folderName: handle.name };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: 'Folder selection canceled.' };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to link Saves folder.',
    };
  }
}

export function disconnectSavesDirectory(): void {
  connectedDirHandle = null;
  activeStorageMode = diskApiAvailable ? 'disk' : 'local';
}

async function tryListDiskSaves(): Promise<SaveSlotRecord[] | null> {
  if (!isHttpProtocol()) {
    diskApiAvailable = false;
    return null;
  }
  try {
    const res = await fetch('/api/saves', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) {
      diskApiAvailable = false;
      return null;
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      diskApiAvailable = false;
      return null;
    }
    const data = (await res.json()) as {
      ok?: boolean;
      slots?: Array<{
        slotId: string;
        snapshot: unknown;
      }>;
    };
    if (!data || !data.ok || !Array.isArray(data.slots)) {
      diskApiAvailable = false;
      return null;
    }
    diskApiAvailable = true;
    activeStorageMode = 'disk';
    const records = data.slots.map((s) => buildSaveSlotRecord(s.slotId, s.snapshot, 'disk'));
    records.sort((a, b) => b.savedAt - a.savedAt);
    return records;
  } catch {
    diskApiAvailable = false;
    return null;
  }
}

async function listDirectorySaves(dir: FsDirectoryHandleLike): Promise<SaveSlotRecord[]> {
  const records: SaveSlotRecord[] = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind !== 'file') continue;
    if (!name.toLowerCase().endsWith('.json')) continue;
    try {
      const file = await handle.getFile();
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const slotId = sanitizeSlotId(name.slice(0, -5)) || name.slice(0, -5);
      records.push(buildSaveSlotRecord(slotId, parsed, 'directory'));
    } catch {
      // Skip malformed save files
    }
  }
  records.sort((a, b) => b.savedAt - a.savedAt);
  activeStorageMode = 'directory';
  return records;
}

function listLocalStorageSaves(): SaveSlotRecord[] {
  const store = readLocalSlotStore();
  const records: SaveSlotRecord[] = [];
  for (const [slotId, entry] of Object.entries(store)) {
    try {
      const parsed: unknown = JSON.parse(entry.rawJson);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      records.push(buildSaveSlotRecord(slotId, parsed, 'local'));
    } catch {
      // Skip malformed entry
    }
  }
  records.sort((a, b) => b.savedAt - a.savedAt);
  activeStorageMode = 'local';
  return records;
}

export async function listSaveSlots(): Promise<SaveSlotRecord[]> {
  // 1. Prefer real Vite Disk API (`Saves/`) when running on HTTP/Vite
  const diskSlots = await tryListDiskSaves();
  if (diskSlots !== null) {
    return diskSlots;
  }

  // 2. If user linked a local `Saves` folder via Chrome showDirectoryPicker (e.g. standalone file://)
  if (connectedDirHandle) {
    try {
      return await listDirectorySaves(connectedDirHandle);
    } catch {
      // Fall back gracefully if permission was revoked
    }
  }

  // 3. Fallback to multi-slot browser localStorage
  return listLocalStorageSaves();
}

export async function saveToSlot(
  slotName: string,
  snapshot: SaveSnapshot,
  existingSlotId?: string
): Promise<SaveSlotRecord> {
  const cleanName = slotName.trim() || 'Frontier Save';
  const derivedId = existingSlotId ? sanitizeSlotId(existingSlotId) : sanitizeSlotId(cleanName);
  const slotId = derivedId || `save_${Date.now()}`;

  const stamped: SaveSnapshot = {
    ...migrateSaveSnapshot(snapshot),
    version: SAVE_VERSION,
    gameVersion: CURRENT_GAME_VERSION,
    slotName: cleanName,
    savedAt: Date.now(),
  };

  // Keep quick-continue localStorage synced on manual save (without clobbering Saves/autosave.json)
  writeSaveSnapshot(stamped, false);

  // 1. Try Vite disk API when on HTTP
  if (isHttpProtocol() && diskApiAvailable !== false) {
    try {
      const res = await fetch('/api/saves/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slotId, snapshot: stamped }),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; slotId?: string };
        if (data.ok) {
          diskApiAvailable = true;
          activeStorageMode = 'disk';
          return buildSaveSlotRecord(data.slotId ?? slotId, stamped, 'disk');
        }
      }
    } catch {
      diskApiAvailable = false;
    }
  }

  // 2. Try connected File System Access directory handle
  if (connectedDirHandle) {
    const fileHandle = await connectedDirHandle.getFileHandle(`${slotId}.json`, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(stamped, null, 2));
    await writable.close();
    activeStorageMode = 'directory';
    return buildSaveSlotRecord(slotId, stamped, 'directory');
  }

  // 3. Local multi-slot store fallback
  const store = readLocalSlotStore();
  store[slotId] = {
    slotId,
    rawJson: JSON.stringify(stamped),
    savedAt: stamped.savedAt,
  };
  writeLocalSlotStore(store);
  activeStorageMode = 'local';
  return buildSaveSlotRecord(slotId, stamped, 'local');
}

/**
 * Safely archives an untouched backup of an older save into `Saves/backups/` (or backup storage),
 * upgrades the save slot to `CURRENT_GAME_VERSION` / `SAVE_VERSION`, writes the upgraded slot,
 * and returns the migrated `SaveSnapshot` ready to load.
 */
export async function upgradeAndLoadSlot(slot: SaveSlotRecord): Promise<SaveSnapshot> {
  const safeSlotId = sanitizeSlotId(slot.slotId) || `save_${Date.now()}`;
  const oldVer = slot.gameVersion || inferLegacyGameVersion(slot.schemaVersion);
  lastBackupNotice = null;

  // Step 1: Archive untouched backup BEFORE upgrading
  if (slot.storageMode === 'disk' && isHttpProtocol()) {
    try {
      const res = await fetch('/api/saves/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slotId: safeSlotId,
          oldVersion: oldVer,
          rawSnapshot: slot.snapshot,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; backupPath?: string };
        if (data.ok && data.backupPath) {
          lastBackupNotice = data.backupPath;
        }
      }
    } catch {
      // Fall through to local backup mirror below if needed
    }
  } else if (slot.storageMode === 'directory' && connectedDirHandle) {
    try {
      let untouchedText = JSON.stringify(slot.snapshot, null, 2);
      try {
        const origHandle = await connectedDirHandle.getFileHandle(`${safeSlotId}.json`);
        const origFile = await origHandle.getFile();
        untouchedText = await origFile.text();
      } catch {
        // Use in-memory snapshot JSON if original file handle wasn't readable
      }
      const backupsDir = await connectedDirHandle.getDirectoryHandle('backups', { create: true });
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const backupName = `${safeSlotId}_v${sanitizeVersionTag(oldVer)}_${ts}.json`;
      const backupHandle = await backupsDir.getFileHandle(backupName, { create: true });
      const writable = await backupHandle.createWritable();
      await writable.write(untouchedText);
      await writable.close();
      lastBackupNotice = `${connectedDirHandle.name}/backups/${backupName}`;
    } catch {
      lastBackupNotice = writeLocalBackupEntry(
        safeSlotId,
        oldVer,
        JSON.stringify(slot.snapshot, null, 2)
      );
    }
  } else {
    const store = readLocalSlotStore();
    const rawOriginal = store[safeSlotId]?.rawJson ?? JSON.stringify(slot.snapshot, null, 2);
    lastBackupNotice = writeLocalBackupEntry(safeSlotId, oldVer, rawOriginal);
  }

  // Step 2: Migrate to current game version / schema version and overwrite the slot cleanly
  const upgraded: SaveSnapshot = {
    ...migrateSaveSnapshot(slot.snapshot),
    version: SAVE_VERSION,
    gameVersion: CURRENT_GAME_VERSION,
    slotName: slot.slotName,
    savedAt: Date.now(),
  };

  await saveToSlot(slot.slotName, upgraded, safeSlotId);
  return upgraded;
}

/**
 * Migrates an older save in memory ONLY for safe play WITHOUT modifying or overwriting
 * the original older save file on disk or in browser storage.
 */
export function loadSlotAsCompatibility(slot: SaveSlotRecord): SaveSnapshot {
  const migratedInMemory = migrateSaveSnapshot(slot.snapshot);
  return {
    ...migratedInMemory,
    slotName: slot.slotName,
  };
}

export async function deleteSaveSlot(slotId: string): Promise<void> {
  const safeSlotId = sanitizeSlotId(slotId);
  if (!safeSlotId) return;

  if (isHttpProtocol() && diskApiAvailable !== false) {
    try {
      const res = await fetch(`/api/saves/${encodeURIComponent(safeSlotId)}`, {
        method: 'DELETE',
      });
      if (res.ok || res.status === 404) {
        diskApiAvailable = true;
        return;
      }
    } catch {
      diskApiAvailable = false;
    }
  }

  if (connectedDirHandle) {
    try {
      await connectedDirHandle.removeEntry(`${safeSlotId}.json`);
      return;
    } catch {
      // Continue to local fallback cleanup
    }
  }

  const store = readLocalSlotStore();
  if (safeSlotId in store) {
    delete store[safeSlotId];
    writeLocalSlotStore(store);
  }
}

export function downloadSaveFile(snapshot: SaveSnapshot, name?: string): void {
  const safeBase = sanitizeSlotId(name || snapshot.slotName || `red_mesa_save_${Date.now()}`) || 'red_mesa_save';
  const filename = `${safeBase}.json`;
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Parses and validates an imported `.json` save file, preserving its original `version`
 * and `gameVersion` so callers can detect legacy saves and offer Upgrade + Backup vs Compatibility Play.
 */
export function parseImportedSaveFile(text: string): SaveSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Save file must contain a JSON object.');
  }

  const raw = parsed as Record<string, unknown>;
  const looksLikeSave =
    typeof raw.chapter === 'number' ||
    typeof raw.playerX === 'number' ||
    typeof raw.version === 'number' ||
    Array.isArray(raw.discoveredRegions);

  if (!looksLikeSave) {
    throw new Error('File does not look like a Red Mesa save snapshot.');
  }

  return migrateSaveSnapshot(raw, { preserveOriginalVersion: true });
}

export function loadSaveSnapshot(): SaveSnapshot | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return migrateSaveSnapshot(parsed);
  } catch {
    return null;
  }
}

function flushAutosaveToDisk(payload: SaveSnapshot): void {
  // On file:// standalone Play Red Mesa.html, NEVER fire failing HTTP fetch() calls!
  // Instead, write directly to a linked Saves folder (Chrome showDirectoryPicker) if connected,
  // or mirror cleanly into the multi-slot localStorage store so Autosave appears in Load Game.
  if (!isHttpProtocol()) {
    if (connectedDirHandle) {
      if (autosaveDiskInFlight) {
        queuedAutosavePayload = payload;
        return;
      }
      autosaveDiskInFlight = true;
      const dir = connectedDirHandle;
      void dir
        .getFileHandle('autosave.json', { create: true })
        .then((fh) => fh.createWritable())
        .then(async (writable) => {
          await writable.write(JSON.stringify(payload, null, 2));
          await writable.close();
        })
        .catch(() => {
          // Ignore permission errors on standalone file://
        })
        .finally(() => {
          autosaveDiskInFlight = false;
          const next = queuedAutosavePayload;
          if (next) {
            queuedAutosavePayload = null;
            flushAutosaveToDisk(next);
          }
        });
    } else {
      const store = readLocalSlotStore();
      store.autosave = {
        slotId: 'autosave',
        rawJson: JSON.stringify(payload),
        savedAt: payload.savedAt,
      };
      writeLocalSlotStore(store);
    }
    return;
  }

  if (diskApiAvailable === false) return;
  if (autosaveDiskInFlight) {
    queuedAutosavePayload = payload;
    return;
  }
  autosaveDiskInFlight = true;
  void fetch('./api/saves/write', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slotId: 'autosave',
      snapshot: payload,
    }),
  })
    .then((res) => {
      if (res.ok) {
        diskApiAvailable = true;
      }
    })
    .catch(() => {
      // Silent catch when offline or running without Vite disk middleware
    })
    .finally(() => {
      autosaveDiskInFlight = false;
      const next = queuedAutosavePayload;
      if (next) {
        queuedAutosavePayload = null;
        flushAutosaveToDisk(next);
      }
    });
}

export function writeSaveSnapshot(snapshot: SaveSnapshot, exportAutosaveToDisk = true): void {
  const stamped: SaveSnapshot = {
    ...snapshot,
    version: SAVE_VERSION,
    gameVersion: CURRENT_GAME_VERSION,
    savedAt:
      typeof snapshot.savedAt === 'number' && Number.isFinite(snapshot.savedAt)
        ? snapshot.savedAt
        : Date.now(),
  };

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stamped));
  } catch {
    // Ignore storage quota errors
  }

  if (exportAutosaveToDisk) {
    flushAutosaveToDisk({
      ...stamped,
      slotName: stamped.slotName || 'Autosave',
    });
  }
}

export function clearSaveSnapshot(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function hasSavedJourney(): boolean {
  if (loadSaveSnapshot() !== null) return true;
  return Object.keys(readLocalSlotStore()).length > 0;
}

export function loadVideoSettings(): VideoSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_VIDEO_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    return migrateVideoSettings(parsed);
  } catch {
    return { ...DEFAULT_VIDEO_SETTINGS };
  }
}

export function writeVideoSettings(settings: VideoSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(migrateVideoSettings(settings)));
  } catch {
    // Ignore
  }
}
