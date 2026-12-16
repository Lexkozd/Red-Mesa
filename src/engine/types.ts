import type { HorseBreedId, WeaponId } from './economy';

export type GameMode = 'title' | 'playing' | 'cutscene' | 'duel' | 'dead';

export type HorseGait = 'halt' | 'walk' | 'trot' | 'canter' | 'gallop';

export type TimeOfDay = 'dawn' | 'noon' | 'golden' | 'twilight';

export type WeatherType = 'clear' | 'overcast' | 'rain' | 'dust';

export type BeardStyle = 'stubble' | 'clean' | 'full_beard' | 'mustache';
export type HatStyle = 'black_stetson' | 'tan_rancher' | 'cavalry';

export interface BarberAppearance {
  beard: BeardStyle;
  hat: HatStyle;
}

export interface FastHudFrame {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  cameraHeading: number;
  cameraYaw: number;
  horseX: number;
  horseZ: number;
  mounted: boolean;
  trainPos: { x: number; z: number; heading: number } | null;
  trainPositions: { id: string; name: string; x: number; z: number; heading: number; color: string }[];
  objectiveTarget: WaypointTarget | null;
  customWaypoint: WaypointTarget | null;
  enemies: EnemyRadarDot[];
  npcs: NpcRadarDot[];
  fps: number;
  frameTimeMs: number;
  cpuTimeMs: number;
  activeResScale: number;
  photoMode: boolean;
  photoCamX: number;
  photoCamY: number;
  photoCamZ: number;
  photoSpeedMps: number;
}

export interface CompletionSummary {
  percent: number;
  regionsCount: number;
  regionsTotal: number;
  interiorsCount: number;
  interiorsTotal: number;
  relicsCount: number;
  relicsTotal: number;
  chaptersCompleted: number;
  chaptersTotal: number;
  weaponsOwned: number;
  weaponsTotal: number;
  horsesOwned: number;
  horsesTotal: number;
  pokerHandsWon: number;
  haircutsTaken: number;
  trainRidesTaken: number;
  npcsGreeted: number;
}

export type LodQuality = 'low' | 'medium' | 'high' | 'ultra';
export type GraphicsPreset = LodQuality | 'custom';
export type ShadowQuality = 'off' | 'low' | 'medium' | 'ultra';
export type AmbientOcclusionQuality = 'off' | 'low' | 'high';
export type RtxQuality = 'off' | 'low' | 'medium' | 'high' | 'ultra';
export type EquippedSlot = 'fists' | WeaponId;
export type DesignatedShopKind = 'gunsmith' | 'general' | 'stable' | 'barber';

export const MIN_DRAW_DISTANCE = 180;
export const MAX_DRAW_DISTANCE = 6500;
export const DRAW_DISTANCE_STEP = 20;

export const MIN_MINIMAP_SIZE = 120;
export const MAX_MINIMAP_SIZE = 280;
export const MINIMAP_SIZE_STEP = 8;
export const DEFAULT_MINIMAP_SIZE = 176;

export const MIN_MINIMAP_ZOOM = 0.5;
export const MAX_MINIMAP_ZOOM = 2.5;
export const MINIMAP_ZOOM_STEP = 0.05;
export const DEFAULT_MINIMAP_ZOOM = 1.0;

export const MIN_DYN_RES_STRENGTH = 10;
export const MAX_DYN_RES_STRENGTH = 60;
export const DYN_RES_STRENGTH_STEP = 5;
export const DEFAULT_DYN_RES_STRENGTH = 30;

export function computeTerrainDrawDistance(objectDrawDist: number): number {
  const safeDist = Number.isFinite(objectDrawDist)
    ? Math.max(MIN_DRAW_DISTANCE, objectDrawDist)
    : 1800;
  if (safeDist >= 4800) {
    return 6800;
  }
  return Math.round(safeDist * 1.38 + 200);
}

export function computeAdaptiveTreeLodDistance(
  drawDistance: number,
  lodQuality: LodQuality
): number {
  const safeDist = Number.isFinite(drawDistance)
    ? Math.max(MIN_DRAW_DISTANCE, drawDistance)
    : 1800;
  if (lodQuality === 'ultra') {
    return Math.round(safeDist);
  }
  const ratio = lodQuality === 'high' ? 0.58 : lodQuality === 'medium' ? 0.42 : 0.28;
  return Math.max(90, Math.round(safeDist * ratio));
}

export interface VideoSettings {
  preset: GraphicsPreset;
  resolutionScale: number; // custom 0.25 .. 2.00
  shadowQuality: ShadowQuality;
  shadowMapSize: number; // custom 256 .. 4096
  shadowDistance: number; // custom 35 .. 240 meters
  drawDistance: number; // unified Unturned-style draw distance (180 .. 6500 meters, step 20)
  lodQuality: LodQuality;
  modelLodDistance: number; // custom 35 .. 600 meters
  grassDensity: number; // custom 0 .. 100 percent of world grass rendered within drawDistance
  minimapSize: number; // circular minimap diameter in pixels (120 .. 280, step 8)
  minimapZoom: number; // radar map zoom factor inside the minimap circle (0.5 .. 2.5, step 0.05)
  dynamicResolutionStrength: number; // max dynamic resolution drop percent (10 .. 60, step 5)
  baseFov: number; // custom 35 .. 110 degrees
  mouseSensitivity: number; // custom 0.25 .. 3.00
  ambientOcclusion: AmbientOcclusionQuality; // screen-space ambient occlusion ('off' | 'low' | 'high')
  rtxQuality: RtxQuality; // tiered RTX lighting quality ('off' | 'low' | 'medium' | 'high' | 'ultra')
  rtxEnabled: boolean; // synced with rtxQuality !== 'off' for backwards compatibility
  cameraCulling: boolean;
  dynamicResolution: boolean;
  fpsLimit: number; // 0 = unlimited, or custom integer 5..360
  showFps: boolean;
  reducedMotion: boolean;
}

export const VIDEO_PRESETS: Record<LodQuality, Partial<VideoSettings>> = {
  low: {
    preset: 'low',
    resolutionScale: 0.7,
    shadowQuality: 'off',
    shadowMapSize: 512,
    shadowDistance: 50,
    drawDistance: 420,
    lodQuality: 'low',
    modelLodDistance: 65,
    grassDensity: 25,
    minimapZoom: DEFAULT_MINIMAP_ZOOM,
    dynamicResolutionStrength: 45,
    ambientOcclusion: 'off',
    rtxQuality: 'off',
    rtxEnabled: false,
    cameraCulling: true,
    dynamicResolution: true,
  },
  medium: {
    preset: 'medium',
    resolutionScale: 0.85,
    shadowQuality: 'low',
    shadowMapSize: 512,
    shadowDistance: 60,
    drawDistance: 900,
    lodQuality: 'medium',
    modelLodDistance: 105,
    grassDensity: 55,
    minimapZoom: DEFAULT_MINIMAP_ZOOM,
    dynamicResolutionStrength: 35,
    ambientOcclusion: 'low',
    rtxQuality: 'low',
    rtxEnabled: true,
    cameraCulling: true,
    dynamicResolution: true,
  },
  high: {
    preset: 'high',
    resolutionScale: 1.0,
    shadowQuality: 'medium',
    shadowMapSize: 1024,
    shadowDistance: 80,
    drawDistance: 1800,
    lodQuality: 'high',
    modelLodDistance: 165,
    grassDensity: 85,
    minimapZoom: DEFAULT_MINIMAP_ZOOM,
    dynamicResolutionStrength: 25,
    ambientOcclusion: 'high',
    rtxQuality: 'high',
    rtxEnabled: true,
    cameraCulling: true,
    dynamicResolution: false,
  },
  ultra: {
    preset: 'ultra',
    resolutionScale: 1.5,
    shadowQuality: 'ultra',
    shadowMapSize: 2048,
    shadowDistance: 120,
    drawDistance: 5000,
    lodQuality: 'ultra',
    modelLodDistance: 260,
    grassDensity: 100,
    minimapZoom: DEFAULT_MINIMAP_ZOOM,
    dynamicResolutionStrength: 15,
    ambientOcclusion: 'high',
    rtxQuality: 'ultra',
    rtxEnabled: true,
    cameraCulling: true,
    dynamicResolution: false,
  },
};

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = {
  preset: 'high',
  resolutionScale: 1.0,
  shadowQuality: 'medium',
  shadowMapSize: 1024,
  shadowDistance: 80,
  drawDistance: 1800,
  lodQuality: 'high',
  modelLodDistance: 165,
  grassDensity: 85,
  minimapSize: DEFAULT_MINIMAP_SIZE,
  minimapZoom: DEFAULT_MINIMAP_ZOOM,
  dynamicResolutionStrength: DEFAULT_DYN_RES_STRENGTH,
  baseFov: 54,
  mouseSensitivity: 1.0,
  ambientOcclusion: 'high',
  rtxQuality: 'high',
  rtxEnabled: true,
  cameraCulling: true,
  dynamicResolution: false,
  fpsLimit: 0,
  showFps: true,
  reducedMotion: false,
};

export type RegionId =
  | 'cinder_ridge'
  | 'hollow_creek'
  | 'drybone_gulch'
  | 'copper_wells'
  | 'silver_spur'
  | 'redrock_canyon'
  | 'ironwood_depot';

export interface RegionInfo {
  id: RegionId;
  name: string;
  subtitle: string;
  chapterTitle: string;
  chapterNumeral: string;
  x: number;
  z: number;
  radius: number;
  biome: 'pine' | 'river' | 'plains' | 'mesa' | 'plateau';
  isTown?: boolean;
}

export interface WaypointTarget {
  x: number;
  z: number;
  label: string;
  kind: 'mission' | 'custom' | 'horse';
}

export interface DeadEyeMarkView {
  id: string;
  enemyId: string;
  screenX: number;
  screenY: number;
  visible: boolean;
}

export interface EnemyRadarDot {
  id: string;
  x: number;
  z: number;
  boss: boolean;
  alive: boolean;
}

export interface NpcRadarDot {
  id: string;
  x: number;
  z: number;
  role: 'barkeep' | 'innkeeper' | 'barber' | 'dealer' | 'pianist' | 'townsfolk' | 'sheriff' | 'conductor';
}

export interface DialogueOptionView {
  id: string;
  label: string;
  tag?: string;
}

export interface ActiveDialogueView {
  npcId: string;
  npcName: string;
  npcRole: string;
  text: string;
  options: DialogueOptionView[];
}

export interface TrainSaveSnapshot {
  id: string;
  dist: number;
  speed: number;
  state: 'moving' | 'stopping' | 'stopped';
  stopTimer: number;
  timberLoadProgress?: number;
}

export interface HeroNpcSaveEntry {
  id: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  alive: boolean;
  hp: number;
}

export interface CrowdNpcSaveEntry {
  x: number;
  y: number;
  z: number;
  heading: number;
  alive: boolean;
  state: string;
  fleeTimer: number;
}

export interface NpcWorldSaveSnapshot {
  heroes: HeroNpcSaveEntry[];
  crowds: CrowdNpcSaveEntry[];
}

export interface WagonSaveSnapshot {
  id: string;
  dist: number;
  direction: 1 | -1;
  currentSpeed: number;
  stopTimer?: number;
}

export interface NpcCaptionLine {
  speaker: string;
  text: string;
  tone?: string;
}

export interface DynamicNpcInteractionFile {
  id: string;
  filename: string;
  url: string;
  label: string;
  actionKind: 'waypoint' | 'quest' | 'chat';
  targetKey?: string;
  questTitle?: string;
  captions?: NpcCaptionLine[];
  roleFilter?: 'conductor' | 'shopkeeper' | 'any';
}

export interface SideQuestState {
  id: string;
  title: string;
  detail: string;
  targetX: number;
  targetZ: number;
  targetLabel: string;
  reward: number;
  completed: boolean;
}

export interface NearbyNpcPromptState {
  npcId: string;
  npcName: string;
  roleLabel: string;
  personality: string;
  options: { id: string; label: string; kind: string }[];
  selectedIndex: number;
}

export interface CutsceneShot {
  id: string;
  speaker: string;
  text: string;
  duration: number;
  camStart: [number, number, number];
  camEnd: [number, number, number];
  lookStart: [number, number, number];
  lookEnd: [number, number, number];
  fov?: number;
  timeOfDay?: TimeOfDay;
}

export interface CutsceneDefinition {
  id: string;
  chapterNumeral?: string;
  title?: string;
  shots: CutsceneShot[];
}

export interface JournalEntry {
  id: string;
  chapter: number;
  dateLabel: string;
  title: string;
  body: string;
}

export interface DuelStateView {
  active: boolean;
  opponentName: string;
  phase: 'tension' | 'draw' | 'resolved' | 'failed';
  tension: number;
  drawTimer: number;
  prompt: string;
}

export type PhotoFilterId = 'none' | 'western' | 'golden' | 'noir' | 'vintage' | 'vivid';

export interface PhotoModeState {
  rollDeg: number;
  fov: number;
  exposure: number;
  fogScale: number;
  vignette: number;
  letterbox: boolean;
  gridOverlay: boolean;
  filter: PhotoFilterId;
  uiHidden: boolean;
  freezeWorld: boolean;
  showClouds: boolean;
  photoDrawDistance: number;
  photoFullWorld?: boolean;
  lastSavedFile: string | null;
}

export interface ToastNotice {
  id: number;
  title: string;
  detail?: string;
  accent?: 'brass' | 'crimson' | 'ivory';
}

export interface GameHudSnapshot {
  mode: GameMode;
  ready: boolean;
  contextLost: boolean;
  hasSave: boolean;
  chapter: number;
  chapterNumeral: string;
  chapterTitle: string;
  objectiveText: string;
  objectiveTarget: WaypointTarget | null;
  customWaypoint: WaypointTarget | null;

  // Performance & Video Settings
  fps: number;
  frameTimeMs: number;
  videoSettings: VideoSettings;
  pointerLocked: boolean;

  // Economy, Inventory & Equipment
  money: number;
  trainTickets: number;
  ownedWeapons: WeaponId[];
  equippedWeapon: WeaponId;
  equippedSlot: EquippedSlot;
  insideShopName: string | null;
  weaponWheelOpen: boolean;
  activeShopKind: DesignatedShopKind | null;
  activeShopName: string | null;
  ownedHorses: HorseBreedId[];
  activeHorseBreed: HorseBreedId;
  horseName: string;
  appearance: BarberAppearance;
  completion: CompletionSummary;
  visitedInteriors: string[];
  collectedRelics: string[];
  nearbyRelicName: string | null;
  nearCardTable: boolean;

  // Day/Night Clock & Weather
  dayTimeHours: number; // 0..24 continuous (15 min full cycle)
  clockLabel: string;
  weather: WeatherType;

  // Train, Photo Mode & Ragdoll State
  boardedTrain: boolean;
  boardingTrainCutscene: boolean;
  nearTrainCoach: boolean;
  trainState: 'moving' | 'stopping' | 'stopped';
  trainStationName: string | null;
  photoMode: boolean;
  photoSpeedMps: number;
  photoState: PhotoModeState;
  ragdollActive: boolean;

  // Spatial
  playerX: number;
  playerZ: number;
  playerHeading: number;
  cameraHeading: number;
  cameraYaw?: number;
  horseX: number;
  horseZ: number;
  horseDistance: number;
  mounted: boolean;
  nearHorse: boolean;
  nearHitch: boolean;
  indoorName: string | null;
  region: RegionInfo;
  discoveredRegions: RegionId[];
  regionBanner: { id: number; name: string; subtitle: string; visible: boolean } | null;

  // Dynamic World Entities
  trainPos: { x: number; z: number; heading: number } | null;
  trainPositions: { id: string; name: string; x: number; z: number; heading: number; color: string }[];
  npcs: NpcRadarDot[];
  nearbyNpcName: string | null;
  activeDialogue: ActiveDialogueView | null;
  nearbyNpcPrompt: NearbyNpcPromptState | null;
  npcSpeechSubtitle: {
    speaker: string;
    text: string;
    tone?: string;
    lineIndex?: number;
    lineCount?: number;
  } | null;
  activeSideQuest: SideQuestState | null;

  // Horse & Bond
  gait: HorseGait;
  speedKmh: number;
  horseStamina: number;
  horseStaminaCore: number;
  horseCalmness: number;
  bondLevel: number;
  bondXp: number;
  bondNextXp: number;
  spurPulseWindow: boolean;
  spurSyncStreak: number;
  whistleActive: boolean;

  // Combat & Dead Eye
  health: number;
  healthCore: number;
  deadEye: number;
  deadEyeCore: number;
  deadEyeActive: boolean;
  deadEyeFiring: boolean;
  aiming: boolean;
  ammo: number;
  maxAmmo: number;
  reloading: boolean;
  reloadProgress: number;
  hitMarkerAlpha: number;
  damageFlashAlpha: number;
  deadEyeMarks: DeadEyeMarkView[];
  enemies: EnemyRadarDot[];
  enemiesAliveCount: number;
  duel: DuelStateView;

  // Cutscene
  cutscene: {
    active: boolean;
    chapterNumeral?: string;
    title?: string;
    speaker: string;
    text: string;
    shotIndex: number;
    shotCount: number;
  } | null;

  // Cinema, Mood & Audio
  cinemaMode: boolean;
  timeOfDay: TimeOfDay;
  muted: boolean;
  volume: number;
  musicVolume: number;
  unlockedJournalIds: string[];
  toast: ToastNotice | null;
  contextActionHint: string | null;
}

export interface SaveSnapshot {
  version: number;
  gameVersion?: string;
  slotName?: string;
  savedAt: number;
  chapter: number;
  missionStage: number;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  horseX: number;
  horseZ: number;
  horseHeading: number;
  mounted: boolean;
  health: number;
  horseStamina: number;
  horseCalmness: number;
  deadEye: number;
  bondLevel: number;
  bondXp: number;
  discoveredRegions: RegionId[];
  unlockedJournalIds: string[];
  timeOfDay: TimeOfDay;
  muted: boolean;
  volume: number;
  completedDuels: string[];
  videoSettings?: VideoSettings;
  money?: number;
  trainTickets?: number;
  ownedWeapons?: WeaponId[];
  equippedWeapon?: WeaponId;
  equippedSlot?: EquippedSlot;
  ownedHorses?: HorseBreedId[];
  activeHorseBreed?: HorseBreedId;
  dayTimeHours?: number;
  weather?: WeatherType;
  visitedInteriors?: string[];
  collectedRelics?: string[];
  appearance?: BarberAppearance;
  pokerHandsWon?: number;
  haircutsTaken?: number;
  trainRidesTaken?: number;
  npcsGreeted?: number;
  boardedTrain?: boolean;
  boardedTrainIndex?: number;
  trainSnapshots?: TrainSaveSnapshot[];
  npcSnapshot?: NpcWorldSaveSnapshot | null;
  wagonSnapshots?: WagonSaveSnapshot[];
  customWaypoint?: WaypointTarget | null;
  activeSideQuest?: SideQuestState | null;
}
