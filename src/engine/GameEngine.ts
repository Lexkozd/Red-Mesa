import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FrontierAudio } from './audio';
import { CHAPTERS, CHAPTER_ENEMIES, getObjectiveForState } from './campaign';
import { CombatSystem } from './combat';
import { CutsceneDirector, JOURNAL_ENTRIES, buildCutscene } from './cutscenes';
import {
  HORSE_BREEDS,
  WEAPONS,
  WEAPON_LIST,
  type HorseBreedId,
  type WeaponId,
} from './economy';
import { MustangHorse } from './horse';
import { getShopZoneAt, isInsideIndoorZone } from './interiors';
import {
  FrontierNpcSystem,
  parseNpcInteractionFilename,
  parseNpcInteractionsTranscript,
  type NpcWorldContext,
} from './npcs';
import { FrontierParticles } from './particles';
import { RiderCharacter } from './rider';
import { RtxLightingPipeline } from './rtxLighting';
import {
  CURRENT_GAME_VERSION,
  clearSaveSnapshot,
  hasSavedJourney,
  loadSaveSnapshot,
  loadVideoSettings,
  SAVE_VERSION,
  writeSaveSnapshot,
  writeVideoSettings,
} from './storage';
import {
  REGIONS,
  REGION_SHIFT,
  WATER_LEVEL,
  WORLD_HALF,
  forestFactorAt,
  groundHeightAt,
  isInWater,
  nearestRegion,
  waterDepthAt,
} from './terrain';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import {
  MIN_DRAW_DISTANCE,
  MAX_DRAW_DISTANCE,
  computeTerrainDrawDistance,
  type AmbientOcclusionQuality,
  type BarberAppearance,
  type BeardStyle,
  type CompletionSummary,
  type DesignatedShopKind,
  type DynamicNpcInteractionFile,
  type EquippedSlot,
  type FastHudFrame,
  type GameHudSnapshot,
  type GameMode,
  type HatStyle,
  type LodQuality,
  type NearbyNpcPromptState,
  type NpcCaptionLine,
  type PhotoFilterId,
  type PhotoModeState,
  type RegionId,
  type RtxQuality,
  type SaveSnapshot,
  type SideQuestState,
  type TimeOfDay,
  type ToastNotice,
  type VideoSettings,
  type WaypointTarget,
  type WeatherType,
} from './types';
import { createFrontierWorld, presetToHour, type FrontierWorld } from './world';
import { type TrainLightingContext } from './train';
import { FrontierWagonSystem, type WagonWorldContext } from './wagons';

const DAY_CYCLE_SECONDS = 900; // Full 24-hour frontier day/night cycle every 15 real minutes!
const DEFAULT_GAMEPLAY_EXPOSURE = 1.04;
const WEATHER_TOASTS: Record<WeatherType, [string, string]> = {
  clear: ['Frontier Skies Clearing', 'Warm sunlight breaks across Red Mesa.'],
  overcast: ['Storm Clouds Gathering', 'Cool winds roll across the horizon.'],
  rain: ['Frontier Thunderstorm', 'Rain & rolling thunder sweep across the valley.'],
  dust: ['Desert Dust Storm', 'Hot frontier winds kick up blinding golden sand.'],
};

function formatFrontierClock(hours: number): string {
  const hNorm = ((hours % 24) + 24) % 24;
  const hInt = Math.floor(hNorm);
  const mins = Math.floor((hNorm - hInt) * 60);
  const ampm = hInt >= 12 ? 'PM' : 'AM';
  const h12 = hInt % 12 === 0 ? 12 : hInt % 12;
  return `${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${ampm}`;
}

function hoursToPreset(hours: number): TimeOfDay {
  const h = ((hours % 24) + 24) % 24;
  if (h >= 5 && h < 8.5) return 'dawn';
  if (h >= 8.5 && h < 16) return 'noon';
  if (h >= 16 && h < 19.5) return 'golden';
  return 'twilight';
}

export class GameEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: GameHudSnapshot) => void;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private pmrem?: THREE.PMREMGenerator;
  private envRT?: THREE.WebGLRenderTarget;

  private textures!: ProceduralTextureSet;
  private world!: FrontierWorld;
  private horse!: MustangHorse;
  private rider!: RiderCharacter;
  private particles!: FrontierParticles;
  private combat!: CombatSystem;
  private npcs!: FrontierNpcSystem;
  private wagons!: FrontierWagonSystem;
  private rtx!: RtxLightingPipeline;
  private muzzlePosTmp = new THREE.Vector3();
  private cutscenes = new CutsceneDirector();
  private audio = new FrontierAudio();
  private onLoadingProgress?: (progress: number, stage: string) => void;

  private rafId = 0;
  private timerId = 0;
  private lastTime = 0;
  private nextFrameDeadlineMs = 0;
  private elapsed = 0;
  private hudEmitTimer = 0;
  private autoSaveTimer = 0;
  private emberTimer = 0;
  private disposed = false;
  private reducedMotion = false;
  private isSoftwareGl = false;
  private isTransitionLoading = false;

  // Performance FPS & Video Settings
  private fpsSmoothed = 60;
  private frameTimeSmoothed = 16.6;
  private renderFrameCounter = 0;
  private videoSettings: VideoSettings = loadVideoSettings();

  // High-level game state
  private mode: GameMode = 'title';
  private contextLost = false;
  private ready = false;
  private chapter = 1;
  private missionStage = 0;
  private discoveredRegions = new Set<RegionId>(['cinder_ridge']);
  private unlockedJournalIds = new Set<string>(['j_ch1']);
  private completedDuels = new Set<string>();
  private currentRegionId: RegionId = 'cinder_ridge';
  private regionBanner: { id: number; name: string; subtitle: string; timer: number } | null = null;
  private regionBannerCounter = 0;
  private customWaypoint: WaypointTarget | null = null;
  private cinemaMode = false;
  private cinemaAngleIndex = 0;
  private cinemaSwitchTimer = 0;
  private timeOfDay: TimeOfDay = 'noon';
  private dayTimeHours = 10.25; // Crisp blue-sky morning start (15-min continuous day/night cycle)
  private weather: WeatherType = 'clear';
  private weatherTimer = 75;
  private currentWetness = 0;
  private overheadMapCanvas: HTMLCanvasElement | null = null;
  private overheadMapDataUrl: string | null = null;
  private pausedByModal = false;

  // Economy, Weapons, Stable Horses & Train Boarding
  private money = 140;
  private trainTickets = 1;
  private ownedWeapons = new Set<WeaponId>(['schofield']);
  private equippedWeapon: WeaponId = 'schofield';
  private equippedSlot: EquippedSlot = 'fists';
  private insideShopName: string | null = null;
  private activeShopKind: DesignatedShopKind | null = null;
  private activeShopName: string | null = null;
  private weaponWheelOpen = false;
  private nearbyNpcPrompt: NearbyNpcPromptState | null = null;
  private readonly nearbyNpcPromptScratch: NearbyNpcPromptState = {
    npcId: '',
    npcName: '',
    roleLabel: '',
    personality: 'friendly',
    options: [],
    selectedIndex: 0,
  };
  private nearbyNpcId: string | null = null;
  private nearbyNpcSelectedIdx = 0;
  private npcSpeechSubtitle: GameHudSnapshot['npcSpeechSubtitle'] = null;
  private captionLines: NpcCaptionLine[] = [];
  private captionDurations: number[] = [];
  private captionLineIdx = 0;
  private captionLineTimer = 0;
  private activeSideQuest: SideQuestState | null = null;
  private ownedHorses = new Set<HorseBreedId>(['cinder_bay']);
  private activeHorseBreed: HorseBreedId = 'cinder_bay';
  private boardedTrain = false;
  private trainBoardingActive = false;
  private trainBoardingTimer = 0;
  private readonly trainBoardingDuration = 2.85;
  private trainBoardingStartPos = new THREE.Vector3();
  private trainBoardingCamStart = new THREE.Vector3();
  private trainBoardingCamStartLook = new THREE.Vector3();
  private trainBoardingApproachTmp = new THREE.Vector3();
  private trainBoardingBoardTmp = new THREE.Vector3();
  private trainBoardingFocusTmp = new THREE.Vector3();
  private trainBoardingRiderTmp = new THREE.Vector3();
  private photoMode = false;
  private photoCamPos = new THREE.Vector3();
  private photoCamYaw = 0;
  private photoCamPitch = 0;
  private photoBaseSpeed = 60; // Half non-sprinting speed for fine micro-adjustments (Shift = 15.6x = 936 m/s!)
  private photoCurrentSpeed = 0;
  private photoState: PhotoModeState = {
    rollDeg: 0,
    fov: 62,
    exposure: DEFAULT_GAMEPLAY_EXPOSURE,
    fogScale: 1.0,
    vignette: 0,
    letterbox: false,
    gridOverlay: false,
    filter: 'none',
    uiHidden: false,
    freezeWorld: false,
    photoFullWorld: false,
    showClouds: true,
    photoDrawDistance: 1800,
    lastSavedFile: null,
  };
  private photoCapturing = false;
  private photoDragging = false;
  private pointerLocked = false;
  private trainHitCooldown = 0;
  private wasReloading = false;
  private swimSplashTimer = 0;
  private readOnlyCompatSave = false;
  private onOpenShopRequest?: (shopKind: DesignatedShopKind, shopName?: string) => void;
  private onOpenCardsRequest?: (saloonName: string) => void;
  private onPauseRequested?: () => void;
  private programmaticUnlock = false;

  // 100% Frontier Exploration & Appearance State
  private visitedInteriors = new Set<string>();
  private collectedRelics = new Set<string>();
  private greetedNpcIds = new Set<string>();
  private pokerHandsWon = 0;
  private haircutsTaken = 0;
  private trainRidesTaken = 0;
  private appearance: BarberAppearance = { beard: 'stubble', hat: 'black_stetson' };

  // Zero-lag native-FPS HUD subscribers (Compass + Mini-Map Canvas run at exact game FPS!)
  private fastHudListeners = new Set<(frame: FastHudFrame) => void>();

  // Toast feedback
  private toast: ToastNotice | null = null;
  private toastTimer = 0;
  private toastCounter = 0;

  // Camera state
  private camYaw = -0.78;
  private camPitch = 0.2;
  private camZoom = 1.0;
  private camZoomCurrent = 1.0;
  private camCurrentPos = new THREE.Vector3();
  private camCurrentLook = new THREE.Vector3();
  private camRecoilPitch = 0;
  private camShake = 0;
  private hasMousePos = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private hipFireTimer = 0;

  // Input state (pre-allocated objects to eliminate per-frame GC allocations!)
  private keys = new Set<string>();
  private rightMouseDown = false;
  private toggleAim = false;
  private duelFocusHeld = false;
  private careCooldown = 0;
  private hasSaveFlag = hasSavedJourney();
  private cpuTimeSmoothed = 3.5;
  private dynamicResFactor = 1.0;
  private dynamicResTimer = 0;
  private appliedResScale = 1.0;
  private readonly idleInput = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprintHeld: false,
    aiming: false,
    duelStance: false,
  };
  private readonly activeInputScratch = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprintHeld: false,
    aiming: false,
    duelStance: false,
  };
  private readonly fastTrainPos = { x: 0, z: 0, heading: 0 };
  private readonly fastHudFrame: FastHudFrame = {
    playerX: 0,
    playerZ: 0,
    playerHeading: 0,
    cameraHeading: 0,
    cameraYaw: 0,
    horseX: 0,
    horseZ: 0,
    mounted: true,
    trainPos: null,
    trainPositions: [],
    objectiveTarget: null,
    customWaypoint: null,
    enemies: [],
    npcs: [],
    fps: 60,
    frameTimeMs: 16.6,
    cpuTimeMs: 3.5,
    activeResScale: 1.0,
    photoMode: false,
    photoCamX: 0,
    photoCamY: 0,
    photoCamZ: 0,
    photoSpeedMps: 75,
  };
  private readonly camTmpPos = new THREE.Vector3();
  private readonly camTmpLook = new THREE.Vector3();
  private camSpringArmLen = 6.4;
  private readonly camPivotTmp = new THREE.Vector3();
  private readonly camDesiredTmp = new THREE.Vector3();
  private readonly camRayTargetTmp = new THREE.Vector3();
  private readonly camWhiskerRightTmp = new THREE.Vector3();
  private readonly shotDirTmp = new THREE.Vector3();
  private readonly volleyDirTmp = new THREE.Vector3();
  private readonly shutterRayOrigin = new THREE.Vector3();
  private readonly shutterRayDir = new THREE.Vector3();
  private readonly shutterHitPos = new THREE.Vector3();
  private readonly shutterHitNormal = new THREE.Vector3();
  private readonly punchOriginTmp = new THREE.Vector3();
  private readonly punchDirTmp = new THREE.Vector3();
  private readonly lastGunshot = { x: 0, z: 0, age: 999 };
  private readonly wagonWorldCtx: WagonWorldContext = {
    dayTimeHours: 10.25,
    weather: 'clear',
  };
  private readonly npcWorldCtx: NpcWorldContext = {
    dayTimeHours: 10.25,
    weather: 'clear',
    gunshotPos: null,
    wagonPositions: undefined,
  };
  private readonly trainLightingCtx: TrainLightingContext = {
    dayTimeHours: 10.25,
    rtxEnabled: false,
    highLighting: true,
    steamScale: 1.8,
    overcast: false,
  };
  private readonly rtxRenderOpts = {
    enabled: false,
    rtxQuality: 'high' as RtxQuality,
    elapsed: 0,
    sunWorldPos: new THREE.Vector3(),
    sunColor: new THREE.Color('#fff2d6'),
    bounceColor: new THREE.Color('#d9a87a'),
    sunVisible: true,
    muzzleWorldPos: new THREE.Vector3(),
    muzzleFlashIntensity: 0,
    wetness: 0,
    nightFactor: 0,
    ambientOcclusion: 'high' as AmbientOcclusionQuality,
  };

  // Bound DOM listeners for clean teardown
  private boundResize: () => void;
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundMouseDown: (e: MouseEvent) => void;
  private boundMouseUp: (e: MouseEvent) => void;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundWheel: (e: WheelEvent) => void;
  private boundContextMenu: (e: MouseEvent) => void;
  private boundWindowContextMenu: (e: MouseEvent) => void;
  private boundWindowBlur: () => void;
  private boundContextLost: (e: Event) => void;
  private boundContextRestored: () => void;
  private boundPointerLockChange: () => void;
  private boundUnlockAudio: () => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: GameHudSnapshot) => void,
    onOpenShopRequest?: (shopKind: DesignatedShopKind, shopName?: string) => void,
    onOpenCardsRequest?: (saloonName: string) => void,
    onLoadingProgress?: (progress: number, stage: string) => void,
    onPauseRequested?: () => void
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onOpenShopRequest = onOpenShopRequest;
    this.onOpenCardsRequest = onOpenCardsRequest;
    this.onLoadingProgress = onLoadingProgress;
    this.onPauseRequested = onPauseRequested;
    this.reducedMotion =
      this.videoSettings.reducedMotion ||
      (typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    this.boundResize = () => this.handleResize();
    this.boundKeyDown = (e) => this.handleKeyDown(e);
    this.boundKeyUp = (e) => this.handleKeyUp(e);
    this.boundMouseDown = (e) => this.handleMouseDown(e);
    this.boundMouseUp = (e) => this.handleMouseUp(e);
    this.boundMouseMove = (e) => this.handleMouseMove(e);
    this.boundWheel = (e) => this.handleWheel(e);
    this.boundContextMenu = (e) => e.preventDefault();
    this.boundWindowContextMenu = (e) => {
      if (this.photoMode || this.photoDragging) {
        e.preventDefault();
      }
    };
    this.boundWindowBlur = () => {
      const wasPhotoDragging = this.photoDragging;
      this.photoDragging = false;
      this.rightMouseDown = false;
      this.duelFocusHeld = false;
      this.keys.clear();
      if (wasPhotoDragging || this.photoMode) {
        this.unlockPointer();
      }
    };
    this.boundContextLost = (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.emitHud();
    };
    this.boundContextRestored = () => {
      this.contextLost = false;
      this.emitHud();
    };
    this.boundUnlockAudio = () => {
      if (this.mode === 'title') {
        this.audio.setMainMenuMusicActive(true);
      }
      this.audio.unlock();
    };
    this.boundPointerLockChange = () => {
      const wasLocked = this.pointerLocked;
      this.pointerLocked = document.pointerLockElement === this.renderer?.domElement;
      if (this.photoMode && !this.pointerLocked) {
        this.photoDragging = false;
      }
      if (
        wasLocked &&
        !this.pointerLocked &&
        !this.programmaticUnlock &&
        this.mode === 'playing' &&
        !this.pausedByModal &&
        !this.npcs?.activeNpcId &&
        !this.photoMode &&
        !this.weaponWheelOpen
      ) {
        // User pressed Escape while pointer-locked -> open Pause Menu cleanly on first press!
        this.onPauseRequested?.();
      }
      this.programmaticUnlock = false;
      this.emitHud();
    };

    void this.initSceneAsync();
  }

  /**
   * Yields through two real browser paint frames + optional settle duration so
   * every loading percentage bar step visibly paints onto the screen before heavy GPU/CPU work runs.
   */
  private yieldForPaint(minMs = 45): Promise<void> {
    const start = performance.now();
    return new Promise((resolve) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const remaining = minMs - (performance.now() - start);
          if (remaining > 4) {
            window.setTimeout(resolve, remaining);
          } else {
            resolve();
          }
        });
      });
    });
  }

  private async initSceneAsync() {
    this.onLoadingProgress?.(4, 'Initializing WebGL2 & RTX Lighting Engine...');
    await this.yieldForPaint(80);
    if (this.disposed) return;

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });

    // Software WebGL / SwiftShader guard for smooth frame pacing
    const gl = this.renderer.getContext();
    let isSoftwareGl = false;
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
      isSoftwareGl = /swiftshader|llvmpipe|software|angle.*basic/i.test(rendererName);
    } catch {
      isSoftwareGl = false;
    }
    this.isSoftwareGl = isSoftwareGl;

    const initialDpr = Math.min(
      window.devicePixelRatio || 1,
      isSoftwareGl ? 1.0 : this.videoSettings.resolutionScale
    );
    this.renderer.setPixelRatio(initialDpr);
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = DEFAULT_GAMEPLAY_EXPOSURE;
    this.renderer.shadowMap.enabled = !isSoftwareGl && this.videoSettings.shadowQuality !== 'off';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#d8b48a');

    // Subtle PBR environment reflections via RoomEnvironment
    try {
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envRT = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 0.34;
    } catch {
      // Safe fallback if PMREM fails
    }

    this.camera = new THREE.PerspectiveCamera(this.videoSettings.baseFov, w / h, 0.25, 9200);
    this.rtx = new RtxLightingPipeline(this.renderer, w, h);
    this.rtx.setSize(w, h, initialDpr);

    this.onLoadingProgress?.(14, 'Synthesizing 512px Procedural PBR Maps & Normal Textures...');
    await this.yieldForPaint(80);
    if (this.disposed) return;

    this.textures = createProceduralTextures();

    this.onLoadingProgress?.(22, 'Loading Foliage Assets & Uploading PBR Mipmaps to VRAM...');
    await this.yieldForPaint(70);
    if (this.disposed) return;

    await this.textures.waitForExternalImages();
    if (this.disposed) return;

    // Eagerly upload EVERY procedural texture & external PNG (LOD Tree.png, grass.png) to VRAM up front
    // so turning the camera toward new materials in gameplay never causes a mipmap upload stall!
    try {
      for (const val of Object.values(this.textures)) {
        if (val instanceof THREE.Texture) {
          this.renderer.initTexture(val);
        }
      }
      if (this.envRT?.texture) {
        this.renderer.initTexture(this.envRT.texture);
      }
    } catch {
      // Ignore if driver defers texture init
    }

    this.onLoadingProgress?.(34, 'Sculpting 4.4 km Frontier, Timberwolf Range & Twin-Track Railway...');
    await this.yieldForPaint(80);
    if (this.disposed) return;

    this.world = createFrontierWorld(this.scene, this.textures);

    this.onLoadingProgress?.(48, 'Building High-Poly Mustang, Silas Vance, Weapons & Combat Engine...');
    await this.yieldForPaint(80);
    if (this.disposed) return;

    this.horse = new MustangHorse(this.scene, this.textures);
    this.rider = new RiderCharacter(this.scene, this.textures);
    this.rider.setWeaponVisual('fists');
    this.particles = new FrontierParticles(this.scene);
    this.combat = new CombatSystem(this.scene);

    this.onLoadingProgress?.(58, 'Populating 366 Townsfolk, Grand Station Crowds & Frontier AI...');
    await this.yieldForPaint(80);
    if (this.disposed) return;

    this.npcs = new FrontierNpcSystem(
      this.scene,
      this.world.railway.stationZones,
      this.world.indoorZones
    );
    this.wagons = new FrontierWagonSystem(this.scene, this.textures);
    void this.loadDynamicNpcInteractions();

    this.onLoadingProgress?.(66, 'Pre-buffering Ambient Soundtrack & Realistic Locomotive Audio...');
    await this.yieldForPaint(60);
    if (this.disposed) return;

    await this.audio.preloadAssets();
    if (this.disposed) return;

    this.onLoadingProgress?.(74, 'Warming Simulation Buffers, Particles & Outlaw Combat Shaders...');
    await this.yieldForPaint(70);
    if (this.disposed) return;

    this.applyVideoSettings(this.videoSettings, false);
    this.audio.setMainMenuMusicActive(true);
    this.stageTitleCamp();
    this.attachEvents();

    // Populate ALL instanced GPU buffers (train cars, 366 NPCs, particles, blood decals, and outlaw enemy meshes)
    // before compiling & rendering so NONE of them stall on their first gameplay frame!
    const campPos = this.horse.position;
    this.world.railway.update(0.016, campPos, this.syncTrainLightingCtx());
    this.wagons.update(0.016, campPos, this.world.railway.getTrainHudPoses(), this.syncWagonWorldCtx());
    this.npcs.update(
      0.016,
      0.1,
      campPos,
      this.world.colliders,
      this.world.railway.getStoppedTrainDoors(),
      this.syncNpcWorldCtx()
    );
    this.horse.update(0.016, 0.1, false, this.idleInput, this.world.colliders);
    this.rider.update(0.016, 0.1, this.horse, this.camYaw, this.idleInput, this.world.colliders);
    this.particles.prewarm(campPos.x, campPos.y, campPos.z);
    this.combat.spawnEnemies(CHAPTER_ENEMIES[2]);

    this.onLoadingProgress?.(82, 'Compiling WebGL2 Shaders, Instanced Depth & Shadow Pipelines...');
    await this.yieldForPaint(80);
    if (this.disposed) return;

    // Force EVERY region, town, station, train, LOD tree, and entity visible for complete shader compilation
    this.world.showAllForWarmup();
    try {
      this.renderer.compile(this.scene, this.camera);
    } catch {
      // Safe fallback if driver skips explicit compile
    }

    this.onLoadingProgress?.(88, 'Preloading Lighting Passes, Shadows & RTX Raytracing Pipelines...');
    await this.yieldForPaint(80);
    if (this.disposed) return;

    // Warm ALL 4 time-of-day lighting rigs (dawn, noon, golden, night) + both RTX-on & direct pipelines!
    const lightingPassHours = [6.3, 12.0, 17.6, 22.5];
    for (let li = 0; li < lightingPassHours.length; li++) {
      if (this.disposed) return;
      const hrs = lightingPassHours[li];
      this.world.update(0.016, 0.2 + li * 0.1, hrs, 'clear', campPos, this.camera.position);
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.rider.getMuzzleWorldPosition(this.muzzlePosTmp);
      if (!this.isSoftwareGl) {
        this.rtx.render(this.scene, this.camera, {
          enabled: true,
          elapsed: 0.2 + li * 0.1,
          sunWorldPos: this.world.sunDisc.position,
          sunColor: this.world.sunLight.color,
          bounceColor: this.world.bounceLight.color,
          sunVisible: this.world.sunDisc.visible,
          muzzleWorldPos: this.muzzlePosTmp,
          muzzleFlashIntensity: li === 0 ? 0.5 : 0,
          nightFactor: this.computeNightFactor(hrs),
        });
      }
      this.renderer.render(this.scene, this.camera);
      await this.yieldForPaint(35);
    }

    this.onLoadingProgress?.(93, 'Pre-streaming All 7 Frontier Regions, Grand Stations & Trains...');
    await this.yieldForPaint(70);
    if (this.disposed) return;

    // Sweep camera briefly across key frontier landmarks with all meshes visible so every VBO/IBO/texture
    // across the entire 4.4 km map is uploaded and resident in GPU memory before the Main Menu appears!
    const warmupVantages: [number, number, number, number][] = [
      [115, -35, 250, -35], // Drybone Gulch & Grand Station
      [-1060, -750, -1060, -1010], // Copper Wells & Timberwolf Foothills
      [1100, 950, 1100, 1170], // Silver Spur & Grand Station
      [980, -800, 1520, -1420], // 2x Redrock Mesa Canyon & Ironwood Depot
    ];
    this.world.update(0.016, 0.5, 10.5, 'clear', campPos, this.camera.position);
    for (let vi = 0; vi < warmupVantages.length; vi++) {
      if (this.disposed) return;
      const [cx, cz, lx, lz] = warmupVantages[vi];
      const cy = groundHeightAt(cx, cz) + 42;
      const ly = groundHeightAt(lx, lz) + 6;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(lx, ly, lz);
      this.camera.updateMatrixWorld(true);
      this.world.update(0.016, 0.5 + vi * 0.05, 10.5, 'clear', this.camera.position, this.camera.position);
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.renderFrameWithRtx();
      await this.yieldForPaint(30);
    }

    this.onLoadingProgress?.(95, 'Capturing Overhead 3D Satellite World Map...');
    await this.yieldForPaint(40);
    if (this.disposed) return;
    this.captureOverheadWorldMap();

    this.onLoadingProgress?.(97, 'Flushing GPU Pipeline & Stabilizing Frame Pacing...');
    await this.yieldForPaint(70);
    if (this.disposed) return;

    // Clean up temporary warmup entities, restore Title Camp & user grass loading, flush GPU command queue & settle 4 live frames!
    this.particles.clear();
    this.combat.clearEnemies();
    this.world.setGrassDensity(this.videoSettings.grassDensity ?? 85);
    this.audio.setMainMenuMusicActive(true);
    this.stageTitleCamp();
    this.dayTimeHours = 10.5;
    this.timeOfDay = 'noon';
    this.lastGunshot.age = 999;

    const [crDx, crDz] = REGION_SHIFT.cinder_ridge;
    const tCx = -340 + crDx + 16.5;
    const tCz = 290 + crDz;
    this.camera.position.set(tCx, groundHeightAt(tCx, tCz) + 4.4, tCz);
    this.camera.lookAt(
      -336.5 + crDx,
      groundHeightAt(-336.5 + crDx, 287.5 + crDz) + 1.5,
      287.5 + crDz
    );
    this.camera.updateMatrixWorld(true);

    for (let f = 0; f < 4; f++) {
      if (this.disposed) return;
      this.world.update(0.016, f * 0.016, this.dayTimeHours, this.weather, this.horse.position, this.camera.position);
      this.updateCameraCulling();
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.renderFrameWithRtx();
      await this.yieldForPaint(24);
    }
    try {
      gl.finish();
    } catch {
      // Ignore if driver disallows gl.finish
    }

    this.ready = true;
    this.emitHud();
    this.lastTime = performance.now();
    this.onLoadingProgress?.(100, 'Welcome to Red Mesa Territory');
    this.scheduleNextFrame(0);
  }

  private scheduleNextFrame(_workMs: number) {
    if (this.disposed) return;
    if (document.hidden) {
      this.nextFrameDeadlineMs = 0;
      this.timerId = window.setTimeout(() => this.loop(performance.now()), 250);
      return;
    }
    // Always tick via requestAnimationFrame; phase-locked deadline pacing in loop() handles
    // Unlimited (0) and custom caps cleanly with zero Windows setTimeout (~15.6ms) undershoot!
    this.rafId = requestAnimationFrame(this.loop);
  }

  private stageTitleCamp() {
    const [crDx, crDz] = REGION_SHIFT.cinder_ridge;
    this.horse.placeAt(-334.2 + crDx, 285.6 + crDz, -0.82);
    this.rider.mounted = false;
    this.rider.position.set(
      -337.4 + crDx,
      groundHeightAt(-337.4 + crDx, 288.2 + crDz),
      288.2 + crDz
    );
    this.rider.heading = -0.68;
    this.rider.group.position.copy(this.rider.position);
    this.rider.group.rotation.y = this.rider.heading;
    this.dayTimeHours = 10.5;
    this.timeOfDay = 'noon';
    this.lastGunshot.age = 999;
    this.camCurrentPos.set(
      -348 + crDx,
      groundHeightAt(-348 + crDx, 302 + crDz) + 5.4,
      302 + crDz
    );
    this.camCurrentLook.set(
      -336 + crDx,
      groundHeightAt(-336 + crDx, 287 + crDz) + 1.6,
      287 + crDz
    );
    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);
  }

  private attachEvents() {
    window.addEventListener('resize', this.boundResize);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    this.renderer.domElement.addEventListener('mousedown', this.boundMouseDown);
    window.addEventListener('mouseup', this.boundMouseUp);
    window.addEventListener('mousemove', this.boundMouseMove);
    this.renderer.domElement.addEventListener('wheel', this.boundWheel, { passive: false });
    this.renderer.domElement.addEventListener('contextmenu', this.boundContextMenu);
    window.addEventListener('contextmenu', this.boundWindowContextMenu);
    window.addEventListener('blur', this.boundWindowBlur);
    this.renderer.domElement.addEventListener('webglcontextlost', this.boundContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.boundContextRestored);
    window.addEventListener('pointerdown', this.boundUnlockAudio, { passive: true });
    document.addEventListener('pointerlockchange', this.boundPointerLockChange);
  }

  private handleResize() {
    if (this.disposed || !this.renderer || !this.camera) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    const dpr = this.renderer.getPixelRatio();
    this.rtx?.setSize(w, h, dpr);
  }

  private getObjectDrawDistance(): number {
    const raw = this.videoSettings.drawDistance;
    return typeof raw === 'number' && Number.isFinite(raw)
      ? THREE.MathUtils.clamp(raw, MIN_DRAW_DISTANCE, MAX_DRAW_DISTANCE)
      : 1800;
  }

  private getActiveDrawDistance(): number {
    if (this.photoMode) {
      if (this.photoState.photoFullWorld) return MAX_DRAW_DISTANCE;
      const rawPhoto = this.photoState.photoDrawDistance;
      if (typeof rawPhoto === 'number' && Number.isFinite(rawPhoto)) {
        return THREE.MathUtils.clamp(rawPhoto, MIN_DRAW_DISTANCE, MAX_DRAW_DISTANCE);
      }
    }
    return this.getObjectDrawDistance();
  }

  private syncDrawDistanceAndFog() {
    const activeDrawDist = this.getActiveDrawDistance();
    const terrainDrawDist = computeTerrainDrawDistance(activeDrawDist);
    // Keep camera.far >= 8500 so the 7400m sky dome & 6900m sun/moon discs NEVER clip even at full 6500m draw distance!
    const targetFar = Math.max(8500, terrainDrawDist + 1600);
    if (this.camera && Math.abs(this.camera.far - targetFar) > 20) {
      this.camera.far = targetFar;
      this.camera.updateProjectionMatrix();
    }
    const fogMult = this.photoMode ? this.photoState.fogScale : 1.0;
    this.world?.setFogScale(activeDrawDist, fogMult);
    this.particles?.setDrawDistance(activeDrawDist);
  }

  private updateCameraCulling() {
    const isPhotoFullWorld = this.photoMode && !!this.photoState.photoFullWorld;
    if (isPhotoFullWorld) {
      // Photo Mode Full 4.4km World opt-in: renders the whole frontier at full 3D detail (no culling!)
      this.world.applyCameraCulling(this.camera, this.camera.position, false, MAX_DRAW_DISTANCE, true);
      this.particles?.setDrawDistance(MAX_DRAW_DISTANCE);
      const isInView = this.world.isSphereInView;
      this.world.railway.applyCameraCulling(isInView, false, true, 9999);
      this.npcs.applyCameraCulling(isInView, false, 9999);
      this.wagons?.applyCameraCulling(isInView, false, 9999);
      this.combat.applyCameraCulling(isInView, false);
      return;
    }
    const enabled = this.videoSettings.cameraCulling;
    const activeDrawDist = this.getActiveDrawDistance();
    this.world.applyCameraCulling(
      this.camera,
      this.camera.position,
      enabled,
      activeDrawDist,
      false
    );
    this.particles?.setDrawDistance(activeDrawDist);
    // Also cull ALL dynamic world entities (Trains, Stations, Lumberyard, Trestles, Hero NPCs, Town Crowds, Roaming Wagons, & Outlaws!)
    const isInView = this.world.isSphereInView;
    this.world.railway.applyCameraCulling(
      isInView,
      enabled,
      this.boardedTrain || this.trainBoardingActive,
      activeDrawDist
    );
    this.npcs.applyCameraCulling(isInView, enabled, activeDrawDist);
    this.wagons?.applyCameraCulling(isInView, enabled, activeDrawDist);
    this.combat.applyCameraCulling(isInView, enabled);
  }

  private renderFrameWithRtx() {
    // On Low shadow quality, update directional shadow map every 2nd rendered frame (50% shadow pass savings!)
    if (this.renderer.shadowMap.enabled && !this.renderer.shadowMap.autoUpdate) {
      if (this.renderFrameCounter % 2 === 0) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
    this.renderFrameCounter++;
    const opts = this.rtxRenderOpts;
    const rtxQuality: RtxQuality = this.isSoftwareGl
      ? 'off'
      : this.videoSettings.rtxQuality ?? (this.videoSettings.rtxEnabled ? 'high' : 'off');
    opts.rtxQuality = rtxQuality;
    opts.enabled = rtxQuality !== 'off';
    opts.elapsed = this.elapsed;
    opts.sunWorldPos.copy(this.world.sunDisc.position);
    opts.sunColor.copy(this.world.sunLight.color);
    opts.bounceColor.copy(this.world.bounceLight.color);
    opts.sunVisible = this.world.sunDisc.visible;
    this.rider.getMuzzleWorldPosition(opts.muzzleWorldPos);
    opts.muzzleFlashIntensity = this.rider.getMuzzleFlashNormalized();
    opts.wetness = this.currentWetness;
    opts.nightFactor = this.computeNightFactor(this.dayTimeHours);
    opts.ambientOcclusion = this.isSoftwareGl ? 'off' : this.videoSettings.ambientOcclusion ?? 'high';
    this.rtx.render(this.scene, this.camera, opts);
  }

  /**
   * Captures a live 1024x1024 orthographic top-down 3D render of the entire 4.4km Red Mesa world
   * right before gameplay starts so the Mini-Map & Frontier Map always show real up-to-date terrain,
   * sandy plains, forests, flowing river, bridges, towns, roads, and twin-track railways!
   */
  private captureOverheadWorldMap() {
    try {
      const dim = 1024;
      const orthoCam = new THREE.OrthographicCamera(
        -WORLD_HALF,
        WORLD_HALF,
        WORLD_HALF,
        -WORLD_HALF,
        10,
        1600
      );
      orthoCam.position.set(0, 760, 0);
      orthoCam.up.set(0, 0, -1); // Strictly North (-Z) UP, East (+X) RIGHT
      orthoCam.lookAt(0, 0, 0);
      orthoCam.updateMatrixWorld(true);

      const rt = new THREE.WebGLRenderTarget(dim, dim, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
      });

      const prevFog = this.scene.fog;
      const prevBg = this.scene.background;
      const prevTarget = this.renderer.getRenderTarget();
      const prevRiderVis = this.rider.group.visible;
      const prevHorseVis = this.horse.group.visible;
      const prevShadowEnabled = this.renderer.shadowMap.enabled;

      // Crisp balanced overhead daylight (tuned for linear UnsignedByte RT so sandy desert never blows out!)
      this.world.showAllForWarmup();
      this.world.update(0.016, 1.0, 12.6, 'clear', new THREE.Vector3(0, 0, 0), orthoCam.position);
      this.world.sunLight.intensity = 1.1;
      this.world.sunLight.position.set(160, 420, -140);
      this.world.sunLight.target.position.set(0, 0, 0);
      this.world.hemiLight.intensity = 0.72;
      this.world.bounceLight.intensity = 0.2;
      this.world.setMapCaptureMode(true);
      this.scene.fog = null;
      this.scene.background = new THREE.Color('#2a231c');
      this.rider.group.visible = false;
      this.horse.group.visible = false;
      this.renderer.shadowMap.enabled = false;

      this.renderer.setRenderTarget(rt);
      this.renderer.clear(true, true, true);
      this.renderer.render(this.scene, orthoCam);

      const rawPixels = new Uint8Array(dim * dim * 4);
      this.renderer.readRenderTargetPixels(rt, 0, 0, dim, dim, rawPixels);

      // Restore live scene state cleanly
      this.renderer.setRenderTarget(prevTarget);
      this.renderer.shadowMap.enabled = prevShadowEnabled;
      this.scene.fog = prevFog;
      this.scene.background = prevBg;
      this.rider.group.visible = prevRiderVis;
      this.horse.group.visible = prevHorseVis;
      this.world.setMapCaptureMode(false);
      rt.dispose();

      // Convert linear render-target pixels -> crisp sRGB & flip Y so North (-Z) is at canvas y=0
      const srgbLut = new Uint8Array(256);
      for (let i = 0; i < 256; i++) {
        const c = i / 255;
        const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
        srgbLut[i] = Math.max(0, Math.min(255, Math.round(s * 255)));
      }

      const canvas = document.createElement('canvas');
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const imgData = ctx.createImageData(dim, dim);
        const dst = imgData.data;
        const rowBytes = dim * 4;
        for (let y = 0; y < dim; y++) {
          const srcRow = (dim - 1 - y) * rowBytes;
          const dstRow = y * rowBytes;
          for (let x = 0; x < rowBytes; x += 4) {
            dst[dstRow + x] = srgbLut[rawPixels[srcRow + x]];
            dst[dstRow + x + 1] = srgbLut[rawPixels[srcRow + x + 1]];
            dst[dstRow + x + 2] = srgbLut[rawPixels[srcRow + x + 2]];
            dst[dstRow + x + 3] = 255;
          }
        }
        ctx.putImageData(imgData, 0, 0);
        this.overheadMapCanvas = canvas;
        this.overheadMapDataUrl = canvas.toDataURL('image/jpeg', 0.88);
      }
    } catch {
      // Non-fatal fallback if WebGL context cannot read pixels
    }
  }

  // =========================================================================
  // PUBLIC REACT SHELL BRIDGE API
  // =========================================================================

  /**
   * Smoothly preloads destination region lighting, shadow cascades, RTX buffers, NPCs, trains,
   * and GPU command queues behind the loading bar before handing control to the player —
   * completely eliminating post-main-menu entry lag!
   */
  private async enterWorldWithPreload(
    label: string,
    stageWorld: () => void,
    onReady: () => void
  ) {
    if (this.isTransitionLoading || this.disposed) return;
    this.isTransitionLoading = true;

    this.onLoadingProgress?.(12, `Staging ${label}...`);
    await this.yieldForPaint(70);
    if (this.disposed) {
      this.isTransitionLoading = false;
      return;
    }

    stageWorld();

    this.onLoadingProgress?.(38, 'Preloading Region Lighting, Weather & Shadow Cascades...');
    await this.yieldForPaint(75);
    if (this.disposed) {
      this.isTransitionLoading = false;
      return;
    }

    const focusPos = this.rider.mounted ? this.horse.position : this.rider.position;
    this.horse.update(0.016, this.elapsed, false, this.idleInput, this.world.colliders);
    if (this.boardedTrain) {
      const boardPos = this.world.railway.getPassengerBoardingPos(this.trainBoardingBoardTmp);
      const speedRatio = Math.min(1, this.world.railway.currentSpeed / 108);
      this.rider.group.visible = false;
      this.rider.updateBoarded(boardPos, this.world.railway.trainHeading, this.elapsed, speedRatio);
    } else {
      this.rider.update(0.016, this.elapsed, this.horse, this.camYaw, this.idleInput, this.world.colliders);
    }
    this.lastGunshot.age = 999;
    this.wasReloading = false;
    this.world.railway.update(
      this.boardedTrain ? 0 : 0.016,
      focusPos,
      this.syncTrainLightingCtx()
    );
    this.wagons?.update(0.016, focusPos, this.world.railway.getTrainHudPoses(), this.syncWagonWorldCtx());
    this.npcs.update(
      0.016,
      this.elapsed,
      focusPos,
      this.world.colliders,
      this.world.railway.getStoppedTrainDoors(),
      this.syncNpcWorldCtx()
    );
    this.world.update(0.016, this.elapsed, this.dayTimeHours, this.weather, focusPos, this.camera.position);

    // Position camera cleanly behind player/destination (or panoramic train view when loading aboard a train!)
    if (this.boardedTrain) {
      const focus = this.world.railway.getTrainPanoramicFocus(this.trainBoardingFocusTmp);
      const dist = Math.max(18.0, 28.5 * this.camZoomCurrent);
      const sinY = Math.sin(this.camYaw);
      const cosY = Math.cos(this.camYaw);
      const cosP = Math.cos(this.camPitch);
      const sinP = Math.sin(this.camPitch);
      const camX = focus.x + sinY * cosP * dist;
      const camZ = focus.z + cosY * cosP * dist;
      const camY = Math.max(
        focus.y + 5.6 + sinP * dist,
        groundHeightAt(camX, camZ, focus.y + 4.0) + 2.5
      );
      this.camCurrentPos.set(camX, camY, camZ);
      this.camCurrentLook.set(focus.x, focus.y + 2.8, focus.z);
    } else {
      const dist = this.rider.mounted ? 6.8 : 4.2;
      const camX = focusPos.x + Math.sin(this.camYaw) * dist;
      const camZ = focusPos.z + Math.cos(this.camYaw) * dist;
      const camY = Math.max(focusPos.y + 2.8, groundHeightAt(camX, camZ) + 1.8);
      this.camCurrentPos.set(camX, camY, camZ);
      this.camCurrentLook.set(focusPos.x, focusPos.y + 1.6, focusPos.z);
    }
    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);
    this.camera.updateMatrixWorld(true);
    this.world.prepopulateGrassAround(focusPos);

    this.onLoadingProgress?.(68, 'Compiling Active Encounters & RTX Lighting Buffers...');
    await this.yieldForPaint(75);
    if (this.disposed) {
      this.isTransitionLoading = false;
      return;
    }

    try {
      this.renderer.compile(this.scene, this.camera);
    } catch {
      // Safe fallback
    }

    // Render 5 full destination frames (shadows + culling + RTX) + flush GPU queue before revealing!
    for (let f = 0; f < 5; f++) {
      if (this.disposed) {
        this.isTransitionLoading = false;
        return;
      }
      this.world.update(0.016, this.elapsed + f * 0.016, this.dayTimeHours, this.weather, focusPos, this.camera.position);
      this.updateCameraCulling();
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.renderFrameWithRtx();
      if (f === 2) {
        this.onLoadingProgress?.(88, 'Stabilizing Frame Rate & GPU Pipeline...');
      }
      await this.yieldForPaint(35);
    }

    try {
      this.renderer.getContext().finish();
    } catch {
      // Safe fallback
    }

    this.isTransitionLoading = false;
    this.lastTime = performance.now();
    this.nextFrameDeadlineMs = 0;
    onReady();
    this.onLoadingProgress?.(100, 'Entering Red Mesa Territory');
  }

  startNewStory() {
    this.audio.unlock();
    void this.enterWorldWithPreload(
      'Chapter I — Cinder Ridge',
      () => {
        this.hasSaveFlag = false;
        this.readOnlyCompatSave = false;
        clearSaveSnapshot();
        this.combat.resetPlayerCombat();
        this.combat.clearEnemies();
        this.npcs?.resetAllNpcs();
        this.wagons?.restoreWagonState(null);
        this.lastGunshot.age = 999;

        this.chapter = 1;
        this.missionStage = 0;
        this.discoveredRegions = new Set<RegionId>(['cinder_ridge']);
        this.unlockedJournalIds = new Set<string>(['j_ch1']);
        this.completedDuels = new Set<string>();
        this.currentRegionId = 'cinder_ridge';
        this.customWaypoint = null;
        this.cinemaMode = false;
        this.dayTimeHours = 10.25;
        this.timeOfDay = 'noon';
        this.weather = 'clear';
        this.money = 140;
        this.trainTickets = 1;
        this.ownedWeapons = new Set<WeaponId>(['schofield']);
        this.equippedWeapon = 'schofield';
        this.equippedSlot = 'fists';
        this.insideShopName = null;
        this.activeShopKind = null;
        this.activeShopName = null;
        this.weaponWheelOpen = false;
        this.nearbyNpcPrompt = null;
        this.nearbyNpcId = null;
        this.nearbyNpcSelectedIdx = 0;
        this.clearNpcCaptions();
        this.activeSideQuest = null;
        this.ownedHorses = new Set<HorseBreedId>(['cinder_bay']);
        this.activeHorseBreed = 'cinder_bay';
        this.boardedTrain = false;
        this.trainBoardingActive = false;
        this.rider.group.visible = true;
        this.photoMode = false;
        this.visitedInteriors.clear();
        this.collectedRelics.clear();
        this.greetedNpcIds.clear();
        this.pokerHandsWon = 0;
        this.haircutsTaken = 0;
        this.trainRidesTaken = 0;
        this.appearance = { beard: 'stubble', hat: 'black_stetson' };
        for (const rel of this.world.relics) {
          rel.collected = false;
          rel.mesh.visible = true;
        }
        this.combat.setWeapon('schofield');
        this.rider.setWeaponVisual('fists');
        this.rider.setAppearance(this.appearance);
        this.horse.setBreed('cinder_bay');

        this.horse.stamina = 100;
        this.horse.staminaCore = 100;
        this.horse.calmness = 95;
        this.horse.bondLevel = 1;
        this.horse.bondXp = 15;
        this.horse.placeAt(
          -334.2 + REGION_SHIFT.cinder_ridge[0],
          285.6 + REGION_SHIFT.cinder_ridge[1],
          -0.82
        );

        this.rider.mounted = true;
        this.world.snapWeather(this.weather);
        this.camYaw = -0.82;
        this.camPitch = 0.18;
      },
      () => {
        this.playCutscene('ch1_intro', () => {
          this.mode = 'playing';
          this.rider.mounted = true;
          this.camYaw = this.horse.heading;
          this.camPitch = 0.18;
          this.showToast(
            'Chapter I — Ashes at Cinder Ridge',
            'Press W / Shift to ride northeast toward Hollow Creek.',
            'brass'
          );
          this.saveNow();
          this.emitHud();
        });
      }
    );
  }

  continueJourney() {
    this.audio.unlock();
    const save = loadSaveSnapshot();
    if (!save) {
      this.startNewStory();
      return;
    }
    this.loadSnapshotData(save, false);
  }

  loadSnapshotData(save: SaveSnapshot, readOnlyCompat = false): void {
    this.audio.unlock();
    this.readOnlyCompatSave = readOnlyCompat;
    const regionName = nearestRegion(save.playerX, save.playerZ).name;
    void this.enterWorldWithPreload(
      regionName,
      () => {
        this.combat.clearEnemies();
        this.combat.cancelDuel();
        this.cutscenes.skip();
        this.npcs?.closeDialogue();
        this.lastGunshot.age = 999;
        // Restore express train positions & boarded train index FIRST so Car 4 coordinates are exact on frame 0!
        this.world.railway.restoreTrainState(save.trainSnapshots, save.boardedTrainIndex);
        this.npcs?.restoreNpcState(save.npcSnapshot);
        this.wagons?.restoreWagonState(save.wagonSnapshots);

        this.chapter = save.chapter;
        this.missionStage = save.missionStage;
        this.discoveredRegions = new Set<RegionId>(save.discoveredRegions);
        this.unlockedJournalIds = new Set<string>(save.unlockedJournalIds);
        this.completedDuels = new Set<string>(save.completedDuels ?? []);
        this.customWaypoint = save.customWaypoint ? { ...save.customWaypoint } : null;
        this.dayTimeHours = save.dayTimeHours ?? presetToHour(save.timeOfDay ?? 'noon');
        this.timeOfDay = hoursToPreset(this.dayTimeHours);
        this.weather = save.weather ?? 'clear';
        this.money = save.money ?? 140;
        this.trainTickets = save.trainTickets ?? 1;
        this.ownedWeapons = new Set<WeaponId>(save.ownedWeapons ?? ['schofield']);
        this.equippedWeapon = save.equippedWeapon ?? 'schofield';
        this.equippedSlot =
          save.equippedSlot && (save.equippedSlot === 'fists' || this.ownedWeapons.has(save.equippedSlot))
            ? save.equippedSlot
            : 'fists';
        this.insideShopName = null;
        this.activeShopKind = null;
        this.activeShopName = null;
        this.weaponWheelOpen = false;
        this.nearbyNpcPrompt = null;
        this.nearbyNpcId = null;
        this.nearbyNpcSelectedIdx = 0;
        this.clearNpcCaptions();
        this.activeSideQuest = save.activeSideQuest ? { ...save.activeSideQuest } : null;
        this.ownedHorses = new Set<HorseBreedId>(save.ownedHorses ?? ['cinder_bay']);
        this.activeHorseBreed = save.activeHorseBreed ?? 'cinder_bay';
        this.boardedTrain = !!save.boardedTrain;
        this.trainBoardingActive = false;
        this.photoMode = false;
        this.photoDragging = false;
        this.photoState.uiHidden = false;
        this.photoState.showClouds = true;
        this.world?.setCloudsVisible(true);
        this.rightMouseDown = false;
        this.toggleAim = false;
        this.duelFocusHeld = false;
        this.wasReloading = false;
        this.cinemaMode = false;
        this.visitedInteriors = new Set<string>(save.visitedInteriors ?? []);
        this.collectedRelics = new Set<string>(save.collectedRelics ?? []);
        this.pokerHandsWon = save.pokerHandsWon ?? 0;
        this.haircutsTaken = save.haircutsTaken ?? 0;
        this.trainRidesTaken = save.trainRidesTaken ?? 0;
        this.appearance = save.appearance ?? { beard: 'stubble', hat: 'black_stetson' };
        for (const rel of this.world.relics) {
          rel.collected = this.collectedRelics.has(rel.id);
          rel.mesh.visible = !rel.collected;
        }
        this.combat.setWeapon(this.equippedWeapon);
        this.rider.setWeaponVisual(this.equippedSlot);
        this.rider.setAppearance(this.appearance);
        this.horse.setBreed(this.activeHorseBreed);
        this.audio.setMuted(!!save.muted);
        this.audio.setVolume(save.volume ?? 0.72);

        this.horse.placeAt(save.horseX, save.horseZ, save.horseHeading ?? save.playerHeading);
        this.horse.stamina = save.horseStamina;
        this.horse.calmness = save.horseCalmness;
        this.horse.bondLevel = save.bondLevel;
        this.horse.bondXp = save.bondXp;

        this.rider.ragdollTimer = 0;
        this.rider.isSwimming = false;
        this.rider.waterDepth = 0;
        if (this.boardedTrain) {
          this.rider.mounted = false;
          this.rider.group.visible = false;
          const boardPos = this.world.railway.getPassengerBoardingPos(this.trainBoardingBoardTmp);
          this.rider.position.copy(boardPos);
          this.rider.heading = this.world.railway.trainHeading;
          this.camYaw = this.world.railway.trainHeading + 0.62;
          this.camPitch = 0.44;
          this.camZoom = 1.05;
          this.camZoomCurrent = 1.05;
        } else {
          this.rider.mounted = save.mounted;
          this.rider.group.visible = true;
          this.rider.position.set(save.playerX, groundHeightAt(save.playerX, save.playerZ), save.playerZ);
          this.rider.heading = save.playerHeading;
          this.camYaw = this.rider.mounted ? this.horse.heading : this.rider.heading;
          this.camPitch = 0.18;
        }

        this.combat.resetPlayerCombat();
        this.combat.health = Math.max(40, save.health);
        this.combat.deadEye = save.deadEye;

        // Restore active chapter encounter if mid-fight
        if (this.chapter === 2 && this.missionStage === 0) {
          this.combat.spawnEnemies(CHAPTER_ENEMIES[2]);
        } else if (this.chapter === 4 && this.missionStage === 0) {
          this.combat.spawnEnemies(CHAPTER_ENEMIES[4]);
        } else if (this.chapter === 5 && this.missionStage === 0) {
          this.combat.spawnEnemies(CHAPTER_ENEMIES[5]);
        }

        if (this.renderer) {
          this.renderer.toneMappingExposure = DEFAULT_GAMEPLAY_EXPOSURE;
        }
        if (this.camera) {
          this.camera.fov = THREE.MathUtils.clamp(this.videoSettings.baseFov, 35, 110);
          this.camera.updateProjectionMatrix();
        }
        this.world.snapWeather(this.weather);
        this.syncDrawDistanceAndFog();
      },
      () => {
        this.mode = 'playing';
        this.audio.playWesternChord();
        const meta = CHAPTERS[this.chapter] ?? CHAPTERS[1];
        const title = save.slotName ? `Loaded "${save.slotName}"` : `Resumed ${meta.numeral}`;
        const subtitle = readOnlyCompat
          ? 'Compatibility Mode — Original legacy save will not be overwritten.'
          : meta.title;
        this.showToast(title, subtitle, 'brass');
        this.emitHud();
      }
    );
  }

  respawnAfterDeath() {
    this.audio.unlock();
    this.combat.resetPlayerCombat();
    this.wasReloading = false;
    this.rider.ragdollTimer = 0;
    this.rider.isSwimming = false;
    this.rider.waterDepth = 0;
    this.boardedTrain = false;
    this.trainBoardingActive = false;
    this.rider.group.visible = true;
    this.photoMode = false;
    this.photoDragging = false;
    this.photoState.uiHidden = false;
    this.photoState.showClouds = true;
    this.world?.setCloudsVisible(true);
    this.rightMouseDown = false;
    this.toggleAim = false;
    this.duelFocusHeld = false;
    this.lastGunshot.age = 999;
    this.clearNpcCaptions();
    this.mode = 'playing';
    if (this.renderer) {
      this.renderer.toneMappingExposure = DEFAULT_GAMEPLAY_EXPOSURE;
    }
    if (this.camera) {
      this.camera.fov = THREE.MathUtils.clamp(this.videoSettings.baseFov, 35, 110);
      this.camera.updateProjectionMatrix();
    }
    this.syncDrawDistanceAndFog();

    if (this.chapter === 2) {
      this.horse.placeAt(
        -102 + REGION_SHIFT.hollow_creek[0],
        112 + REGION_SHIFT.hollow_creek[1],
        -0.78
      );
      this.rider.mounted = true;
      this.combat.spawnEnemies(CHAPTER_ENEMIES[2]);
    } else if (this.chapter === 3) {
      this.horse.placeAt(108.5, -29, 0.2);
      this.rider.mounted = false;
      this.rider.position.set(115, groundHeightAt(115, -31), -31);
      this.rider.heading = 0;
      this.startColeMercerDuel();
    } else if (this.chapter === 4) {
      this.horse.placeAt(
        276 + REGION_SHIFT.redrock_canyon[0],
        -225 + REGION_SHIFT.redrock_canyon[1],
        -0.78
      );
      this.rider.mounted = true;
      this.combat.spawnEnemies(CHAPTER_ENEMIES[4]);
    } else if (this.chapter === 5) {
      this.horse.placeAt(
        404 + REGION_SHIFT.ironwood_depot[0],
        -405 + REGION_SHIFT.ironwood_depot[1],
        -0.78
      );
      this.rider.mounted = true;
      this.combat.spawnEnemies(CHAPTER_ENEMIES[5]);
    } else {
      this.horse.placeAt(
        -334 + REGION_SHIFT.cinder_ridge[0],
        286 + REGION_SHIFT.cinder_ridge[1],
        -0.82
      );
      this.rider.mounted = true;
    }

    this.camYaw = this.rider.mounted ? this.horse.heading : this.rider.heading;
    this.showToast('Second Wind', 'Steady your aim and use Dead Eye (X).', 'ivory');
    this.emitHud();
  }

  setModalPaused(paused: boolean) {
    this.pausedByModal = paused;
    this.nextFrameDeadlineMs = 0;
    if (paused) {
      this.keys.clear();
      this.rightMouseDown = false;
      this.photoDragging = false;
      this.duelFocusHeld = false;
      this.weaponWheelOpen = false;
      this.unlockPointer();
    } else {
      this.activeShopKind = null;
      this.activeShopName = null;
    }
  }

  setCustomWaypoint(x: number, z: number, label = 'Custom Waypoint') {
    this.customWaypoint = { x, z, label, kind: 'custom' };
    this.showToast('Waypoint Placed', label, 'brass');
    this.emitHud();
  }

  clearCustomWaypoint() {
    this.customWaypoint = null;
    this.emitHud();
  }

  setTimeOfDay(tod: TimeOfDay) {
    this.timeOfDay = tod;
    this.dayTimeHours = presetToHour(tod);
    this.saveNow();
    this.emitHud();
  }

  setWeather(w: WeatherType) {
    this.weather = w;
    this.weatherTimer = 180;
    this.world?.snapWeather(w);
    if (this.world && this.camera) {
      const refPos = this.photoMode
        ? this.photoCamPos
        : this.rider?.mounted
        ? this.horse.position
        : this.rider?.position ?? this.camera.position;
      this.syncDrawDistanceAndFog();
      const evt = this.world.update(
        0,
        this.elapsed,
        this.dayTimeHours,
        this.weather,
        refPos,
        this.camera.position
      );
      this.currentWetness = evt.wetness;
      this.horse?.setWetness(this.currentWetness);
    }
    this.saveNow();
    this.emitHud();
  }

  buyTrainTicketFromConductor(price = 12, playChord = true): boolean {
    if (this.money < price) {
      this.showToast(
        `Not enough funds ($${price} required)`,
        'Earn dollars from bounties, side quests, or saloon poker.',
        'crimson'
      );
      return false;
    }
    this.money -= price;
    this.trainTickets += 1;
    if (playChord) {
      this.audio.playWesternChord();
    }
    this.showToast(
      `Train Ticket Purchased (-$${price})`,
      `Tickets held: ${this.trainTickets} · Balance: $${this.money}`,
      'brass'
    );
    this.saveNow();
    this.emitHud();
    return true;
  }

  buyTrainTicket(): boolean {
    return this.buyTrainTicketFromConductor(12);
  }

  setWeaponWheelOpen(open: boolean) {
    if (
      open &&
      (this.mode !== 'playing' ||
        this.photoMode ||
        this.boardedTrain ||
        this.trainBoardingActive ||
        this.npcs?.activeNpcId)
    ) {
      return;
    }
    if (this.weaponWheelOpen === open) return;
    this.weaponWheelOpen = open;
    if (open) {
      this.rightMouseDown = false;
      this.toggleAim = false;
      this.keys.clear();
      this.unlockPointer();
    } else if (
      this.mode === 'playing' &&
      !this.pausedByModal &&
      !this.photoMode &&
      !this.npcs?.activeNpcId
    ) {
      const dom = this.renderer?.domElement;
      if (dom && document.pointerLockElement !== dom && dom.requestPointerLock) {
        try {
          const p = dom.requestPointerLock() as unknown as Promise<void> | undefined;
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // Ignore pointer-lock restriction
        }
      }
    }
    this.emitHud();
  }

  selectWeaponSlot(slot: EquippedSlot): boolean {
    if (slot === 'fists') {
      this.equippedSlot = 'fists';
      this.rider.setWeaponVisual('fists');
      this.rightMouseDown = false;
      this.toggleAim = false;
      this.combat.deadEyeActive = false;
      this.combat.deadEyeFiring = false;
      if (this.weaponWheelOpen) {
        this.setWeaponWheelOpen(false);
      } else {
        this.emitHud();
      }
      return true;
    }
    if (this.insideShopName) {
      this.showToast(
        'Weapons Holstered',
        `Cannot draw weapons inside ${this.insideShopName}.`,
        'crimson'
      );
      if (this.weaponWheelOpen) this.setWeaponWheelOpen(false);
      return false;
    }
    if (!this.ownedWeapons.has(slot)) {
      const def = WEAPONS[slot];
      this.showToast(
        'Weapon Not Owned',
        `Visit a Gunsmith to purchase ${def?.name ?? slot}.`,
        'ivory'
      );
      return false;
    }
    this.equippedSlot = slot;
    this.equippedWeapon = slot;
    this.combat.setWeapon(slot);
    this.wasReloading = false;
    this.rider.setWeaponVisual(slot);
    if (this.weaponWheelOpen) {
      this.setWeaponWheelOpen(false);
    } else {
      this.emitHud();
    }
    return true;
  }

  buyOrEquipWeapon(weaponId: WeaponId): boolean {
    const def = WEAPONS[weaponId];
    if (!def) return false;
    if (!this.ownedWeapons.has(weaponId)) {
      if (this.activeShopKind !== 'gunsmith') {
        this.showToast('Gunsmith Required', 'Firearms can only be purchased at a designated Gunsmith.', 'crimson');
        return false;
      }
      if (this.money < def.price) {
        this.showToast('Not Enough Dollars', `${def.name} costs $${def.price}.`, 'crimson');
        return false;
      }
      this.money -= def.price;
      this.ownedWeapons.add(weaponId);
      this.audio.playWesternChord();
      this.showToast(
        `Purchased ${def.name}`,
        this.insideShopName
          ? `Added to saddlebag (holstered inside ${this.insideShopName}) · Balance: $${this.money}`
          : `Added to holster · Balance: $${this.money}`,
        'brass'
      );
    } else {
      this.showToast(`Selected ${def.name}`, def.subtitle, 'ivory');
    }
    this.equippedWeapon = weaponId;
    this.combat.setWeapon(weaponId);
    this.wasReloading = false;
    // Never draw firearm visually while inside a designated shop safe zone!
    if (!this.insideShopName) {
      this.equippedSlot = weaponId;
      this.rider.setWeaponVisual(weaponId);
    } else {
      this.equippedSlot = 'fists';
      this.rider.setWeaponVisual('fists');
    }
    this.saveNow();
    this.emitHud();
    return true;
  }

  buyOrSelectHorse(breedId: HorseBreedId): boolean {
    const def = HORSE_BREEDS[breedId];
    if (!def) return false;
    if (!this.ownedHorses.has(breedId)) {
      if (this.activeShopKind !== 'stable') {
        this.showToast('Livery Stable Required', 'Horses can only be purchased at a designated Livery Stable.', 'crimson');
        return false;
      }
      if (this.money < def.price) {
        this.showToast('Not Enough Dollars', `${def.name} (${def.breed}) costs $${def.price}.`, 'crimson');
        return false;
      }
      this.money -= def.price;
      this.ownedHorses.add(breedId);
      this.audio.playHorseSnort();
      this.audio.playWesternChord();
      this.showToast(`Stabled ${def.name}`, `${def.breed} ready · Balance: $${this.money}`, 'brass');
    } else {
      this.audio.playHorseSnort();
      this.showToast(`Saddled ${def.name}`, def.breed, 'brass');
    }
    this.activeHorseBreed = breedId;
    this.horse.setBreed(breedId);
    this.horse.stamina = 100;
    this.horse.calmness = 100;
    this.saveNow();
    this.emitHud();
    return true;
  }

  buyProvision(
    itemId: 'health_tonic' | 'dead_eye_elixir' | 'horse_oats' | 'gun_oil',
    cost: number,
    label: string
  ): boolean {
    if (this.activeShopKind !== 'general') {
      this.showToast('General Store Required', 'Provisions can only be purchased at a General Store.', 'crimson');
      return false;
    }
    if (this.money < cost) {
      this.showToast('Not Enough Dollars', `${label} costs $${cost}.`, 'crimson');
      return false;
    }
    this.money -= cost;
    if (itemId === 'health_tonic') {
      this.combat.health = 100;
      this.combat.healthCore = 100;
    } else if (itemId === 'dead_eye_elixir') {
      this.combat.deadEye = 100;
      this.combat.deadEyeCore = 100;
    } else if (itemId === 'horse_oats') {
      this.horse.stamina = 100;
      this.horse.staminaCore = 100;
      this.horse.calmness = 100;
      this.horse.addBondXp(15);
    } else if (itemId === 'gun_oil') {
      this.combat.ammo = this.combat.maxAmmo;
      this.combat.reloading = false;
      this.wasReloading = false;
      this.combat.deadEye = Math.min(100, this.combat.deadEye + 25);
    }
    this.audio.playWesternChord();
    this.showToast(`Purchased ${label} (-$${cost})`, `Balance: $${this.money}`, 'brass');
    this.saveNow();
    this.emitHud();
    return true;
  }

  applyBarberStyle(style: {
    beard?: BeardStyle;
    hat?: HatStyle;
    cost: number;
    label: string;
  }): boolean {
    if (this.activeShopKind !== 'barber') {
      this.showToast('Barber Required', 'Grooming services are only available at a designated Barber.', 'crimson');
      return false;
    }
    if (this.money < style.cost) {
      this.showToast('Not Enough Dollars', `${style.label} costs $${style.cost}.`, 'crimson');
      return false;
    }
    this.money -= style.cost;
    this.haircutsTaken += 1;
    this.appearance = {
      beard: style.beard ?? this.appearance.beard,
      hat: style.hat ?? this.appearance.hat,
    };
    this.rider.setAppearance(this.appearance);
    this.combat.health = 100;
    this.combat.healthCore = 100;
    this.combat.deadEye = 100;
    this.combat.deadEyeCore = 100;
    this.audio.playWesternChord();
    this.showToast(`Barber: ${style.label} (-$${style.cost})`, `Look updated · Balance: $${this.money}`, 'brass');
    this.saveNow();
    this.emitHud();
    return true;
  }

  subscribeFastHud(cb: (frame: FastHudFrame) => void): () => void {
    this.fastHudListeners.add(cb);
    return () => {
      this.fastHudListeners.delete(cb);
    };
  }

  recordPokerResult(deltaDollars: number, won: boolean) {
    this.money = Math.max(0, this.money + deltaDollars);
    if (won) {
      this.pokerHandsWon += 1;
      this.audio.playWesternChord();
      this.showToast(`Saloon Cards Won +$${deltaDollars}`, `Total Balance: $${this.money}`, 'brass');
    } else if (deltaDollars < 0) {
      this.showToast(`House Wins (-$${Math.abs(deltaDollars)})`, `Balance: $${this.money}`, 'ivory');
    }
    this.saveNow();
    this.emitHud();
  }

  unlockPointer() {
    const dom = this.renderer?.domElement;
    if (dom && document.pointerLockElement === dom) {
      this.programmaticUnlock = true;
      document.exitPointerLock?.();
    }
  }

  toggleCinemaMode() {
    this.cinemaMode = !this.cinemaMode;
    this.cinemaAngleIndex = 0;
    this.cinemaSwitchTimer = 0;
    this.emitHud();
  }

  togglePhotoMode(forceState?: boolean) {
    if (this.mode !== 'playing' || this.trainBoardingActive || this.npcs?.activeNpcId) return;
    const next = forceState !== undefined ? forceState : !this.photoMode;
    if (next === this.photoMode) return;
    this.photoMode = next;
    this.keys.clear();
    this.rightMouseDown = false;
    this.photoDragging = false;
    this.toggleAim = false;
    if (this.photoMode) {
      this.unlockPointer();
      this.hasMousePos = false;
      this.combat.deadEyeActive = false;
      this.combat.deadEyeFiring = false;
      // Seamless handoff from exact current camera position & orientation!
      this.photoCamPos.copy(this.camera.position);
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      this.photoCamYaw = Math.atan2(-fwd.x, -fwd.z);
      this.photoCamPitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(-fwd.y, -0.99, 0.99)), -1.48, 1.48);
      this.photoCurrentSpeed = 0;
      this.photoState = {
        ...this.photoState,
        rollDeg: 0,
        fov: Math.round(THREE.MathUtils.clamp(this.videoSettings.baseFov, 25, 110)),
        exposure: DEFAULT_GAMEPLAY_EXPOSURE,
        fogScale: 1.0,
        vignette: 0,
        letterbox: false,
        filter: 'none',
        photoFullWorld: false,
        showClouds: true,
        photoDrawDistance: this.getObjectDrawDistance(),
        uiHidden: false,
        freezeWorld: true,
      };
      this.world?.setCloudsVisible(true);
      this.renderer.toneMappingExposure = THREE.MathUtils.clamp(this.photoState.exposure, 0.5, 2.0);
    } else {
      // Release any active hold-RMB lock, restore clouds & normal gameplay exposure, & snap chase camera smoothly back
      this.unlockPointer();
      this.photoState.uiHidden = false;
      this.photoState.showClouds = true;
      this.world?.setCloudsVisible(true);
      this.renderer.toneMappingExposure = DEFAULT_GAMEPLAY_EXPOSURE;
      this.camCurrentPos.copy(this.camera.position);
    }
    this.syncDrawDistanceAndFog();
    this.updateCameraCulling();
    this.emitHud();
  }

  updatePhotoState(partial: Partial<PhotoModeState>) {
    this.photoState = {
      ...this.photoState,
      ...partial,
    };
    this.photoState.rollDeg = THREE.MathUtils.clamp(this.photoState.rollDeg, -45, 45);
    this.photoState.fov = THREE.MathUtils.clamp(this.photoState.fov, 20, 115);
    this.photoState.exposure = THREE.MathUtils.clamp(this.photoState.exposure, 0.5, 2.0);
    this.photoState.fogScale = THREE.MathUtils.clamp(this.photoState.fogScale, 0, 1.25);
    this.photoState.vignette = THREE.MathUtils.clamp(this.photoState.vignette, 0, 100);
    this.photoState.photoDrawDistance = THREE.MathUtils.clamp(
      this.photoState.photoDrawDistance ?? this.getObjectDrawDistance(),
      MIN_DRAW_DISTANCE,
      MAX_DRAW_DISTANCE
    );
    if (this.photoMode) {
      this.renderer.toneMappingExposure = this.photoState.exposure;
      this.world?.setCloudsVisible(this.photoState.showClouds ?? true);
      this.syncDrawDistanceAndFog();
      this.updateCameraCulling();
    }
    this.emitHud();
  }

  resetPhotoState() {
    this.updatePhotoState({
      rollDeg: 0,
      fov: Math.round(THREE.MathUtils.clamp(this.videoSettings.baseFov, 25, 110)),
      exposure: DEFAULT_GAMEPLAY_EXPOSURE,
      fogScale: 1.0,
      vignette: 0,
      letterbox: false,
      gridOverlay: false,
      filter: 'none',
      photoFullWorld: false,
      showClouds: true,
      photoDrawDistance: this.getObjectDrawDistance(),
    });
  }

  static getPhotoFilterCss(filter: PhotoFilterId): string {
    switch (filter) {
      case 'western':
        return 'sepia(0.42) contrast(1.12) saturate(1.18) brightness(0.98)';
      case 'golden':
        return 'sepia(0.24) saturate(1.38) contrast(1.08) brightness(1.04)';
      case 'noir':
        return 'grayscale(1) contrast(1.34) brightness(0.96)';
      case 'vintage':
        return 'sepia(0.55) contrast(0.94) brightness(1.05) saturate(0.84)';
      case 'vivid':
        return 'saturate(1.42) contrast(1.14)';
      default:
        return 'none';
    }
  }

  /**
   * Captures a full-resolution clean PNG screenshot (ZERO UI/grid overlays, WITH camera tilt, filters,
   * vignette & optional widescreen bars baked in!) and saves it directly into `<project>/screenshots/`.
   */
  async capturePhotoScreenshot(): Promise<{ ok: boolean; filename: string; savedToFolder: boolean }> {
    if (this.photoCapturing || this.disposed) {
      return { ok: false, filename: '', savedToFolder: false };
    }
    this.photoCapturing = true;
    try {
      // Force a fresh full-world render synchronously right before reading the WebGL drawing buffer!
      this.updateCameraCulling();
      this.renderFrameWithRtx();

      const srcCanvas = this.renderer.domElement;
      const w = srcCanvas.width || 1280;
      const h = srcCanvas.height || 720;
      const outCanvas = document.createElement('canvas');
      outCanvas.width = w;
      outCanvas.height = h;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('Could not allocate screenshot canvas');

      const cssFilter = GameEngine.getPhotoFilterCss(this.photoState.filter);
      if (cssFilter !== 'none') {
        ctx.filter = cssFilter;
      }
      ctx.drawImage(srcCanvas, 0, 0, w, h);
      ctx.filter = 'none';

      // Bake cinematic vignette if enabled
      if (this.photoState.vignette > 0) {
        const strength = (this.photoState.vignette / 100) * 0.78;
        const grad = ctx.createRadialGradient(
          w * 0.5,
          h * 0.5,
          Math.min(w, h) * 0.28,
          w * 0.5,
          h * 0.5,
          Math.hypot(w, h) * 0.54
        );
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, `rgba(8,6,4,${strength.toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      // Bake optional 2.39:1 cinematic widescreen bars
      if (this.photoState.letterbox) {
        const barH = Math.round(h * 0.115);
        ctx.fillStyle = '#080706';
        ctx.fillRect(0, 0, w, barH);
        ctx.fillRect(0, h - barH, w, barH);
      }

      const dataUrl = outCanvas.toDataURL('image/png');
      const now = new Date();
      const pad2 = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}_${pad2(now.getHours())}-${pad2(now.getMinutes())}-${pad2(now.getSeconds())}`;
      const filename = `red-mesa-${stamp}.png`;

      let savedToFolder = false;
      const isFileProtocol =
        typeof window === 'undefined' || window.location?.protocol === 'file:';
      if (!isFileProtocol) {
        try {
          const resp = await fetch('/api/save-screenshot', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dataUrl, filename }),
          });
          if (resp.ok) {
            const json = (await resp.json()) as { ok?: boolean; filename?: string };
            if (json.ok) {
              savedToFolder = true;
            }
          }
        } catch {
          // Standalone file:// fallback below
        }
      }

      if (!savedToFolder) {
        // Fallback download when running standalone HTML without local Vite server
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }

      this.photoState = { ...this.photoState, lastSavedFile: filename };
      this.audio.playDeadEyeMark();
      this.showToast(
        savedToFolder ? 'Screenshot Saved' : 'Screenshot Downloaded',
        savedToFolder ? `screenshots/${filename}` : filename,
        'brass'
      );
      this.emitHud();
      return { ok: true, filename, savedToFolder };
    } catch {
      this.showToast('Screenshot Failed', 'Could not capture WebGL frame.', 'crimson');
      return { ok: false, filename: '', savedToFolder: false };
    } finally {
      this.photoCapturing = false;
    }
  }

  isPhotoMode(): boolean {
    return this.photoMode;
  }

  setMuted(muted: boolean) {
    this.audio.unlock();
    this.audio.setMuted(muted);
    this.saveNow();
    this.emitHud();
  }

  setVolume(vol: number) {
    this.audio.unlock();
    this.audio.setVolume(vol);
    this.saveNow();
    this.emitHud();
  }

  setMusicVolume(vol: number) {
    this.audio.unlock();
    this.audio.setMusicVolume(vol);
    this.emitHud();
  }

  advanceCutscene() {
    if (this.mode !== 'cutscene') return;
    this.cutscenes.advance((tod) => {
      this.timeOfDay = tod;
    });
    this.emitHud();
  }

  skipCutscene() {
    if (this.mode !== 'cutscene') return;
    this.cutscenes.skip();
    this.emitHud();
  }

  updateVideoSettings(partial: Partial<VideoSettings>) {
    // Automatically switch to 'custom' preset whenever the player manually changes any individual setting
    const next: VideoSettings = {
      ...this.videoSettings,
      ...partial,
      preset: partial.preset !== undefined ? partial.preset : 'custom',
    };
    if (partial.rtxQuality !== undefined) {
      next.rtxEnabled = partial.rtxQuality !== 'off';
    } else if (partial.rtxEnabled !== undefined) {
      next.rtxQuality = partial.rtxEnabled
        ? this.videoSettings.rtxQuality && this.videoSettings.rtxQuality !== 'off'
          ? this.videoSettings.rtxQuality
          : 'high'
        : 'off';
    }
    this.applyVideoSettings(next, true);
  }

  private applyVideoSettings(settings: VideoSettings, persist: boolean) {
    if (settings.fpsLimit !== this.videoSettings.fpsLimit) {
      this.nextFrameDeadlineMs = 0;
    }
    this.videoSettings = { ...settings };
    this.reducedMotion = settings.reducedMotion;
    if (!settings.dynamicResolution) {
      this.dynamicResFactor = 1.0;
    } else {
      const strengthPct = THREE.MathUtils.clamp(settings.dynamicResolutionStrength ?? 30, 10, 60);
      const minScaleFactor = Math.max(0.35, 1.0 - strengthPct / 100);
      this.dynamicResFactor = Math.max(minScaleFactor, this.dynamicResFactor);
    }

    const baseScale = settings.resolutionScale * (settings.dynamicResolution ? this.dynamicResFactor : 1.0);
    const appliedDpr = this.isSoftwareGl
      ? THREE.MathUtils.clamp(baseScale, 0.25, 1.0)
      : THREE.MathUtils.clamp(baseScale, 0.25, 2.0);
    this.appliedResScale = appliedDpr;
    this.renderer.setPixelRatio(appliedDpr);
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.rtx?.setSize(w, h, appliedDpr);

    this.renderer.toneMappingExposure = this.photoMode
      ? THREE.MathUtils.clamp(this.photoState.exposure, 0.5, 2.0)
      : DEFAULT_GAMEPLAY_EXPOSURE;

    const shadowsOn = !this.isSoftwareGl && settings.shadowQuality !== 'off';
    this.renderer.shadowMap.enabled = shadowsOn;
    this.world.sunLight.castShadow = shadowsOn;
    this.world.applyShadowBudget(shadowsOn ? settings.shadowQuality : 'off');
    this.horse?.setBlobShadowVisible(!shadowsOn);
    this.rider?.setBlobShadowVisible(!shadowsOn);
    if (shadowsOn) {
      const defaultMapDim =
        settings.shadowQuality === 'low'
          ? 512
          : settings.shadowQuality === 'ultra'
          ? 2048
          : 1024;
      const mapDim = THREE.MathUtils.clamp(
        Math.round(settings.shadowMapSize || defaultMapDim),
        256,
        4096
      );
      const defaultExtent =
        settings.shadowQuality === 'low'
          ? 58
          : settings.shadowQuality === 'ultra'
          ? 110
          : 76;
      const shadowExtent = THREE.MathUtils.clamp(
        settings.shadowDistance || defaultExtent,
        35,
        240
      );
      const cam = this.world.sunLight.shadow.camera;
      if (cam.right !== shadowExtent) {
        cam.left = -shadowExtent;
        cam.right = shadowExtent;
        cam.top = shadowExtent;
        cam.bottom = -shadowExtent;
        cam.updateProjectionMatrix();
      }
      if (this.world.sunLight.shadow.mapSize.x !== mapDim) {
        this.world.sunLight.shadow.mapSize.set(mapDim, mapDim);
        this.world.sunLight.shadow.map?.dispose();
        this.world.sunLight.shadow.map = null;
      }
      this.renderer.shadowMap.autoUpdate = settings.shadowQuality !== 'low';
    } else {
      this.renderer.shadowMap.autoUpdate = true;
    }
    this.renderer.shadowMap.needsUpdate = true;

    this.syncDrawDistanceAndFog();
    const lodQuality =
      settings.lodQuality ?? (settings.preset === 'custom' ? 'high' : settings.preset);
    this.world.setUltraFoliage(settings.preset === 'ultra' || lodQuality === 'ultra');
    this.world.setEffectsQuality(lodQuality);
    this.particles.setQualityScale(this.getParticleScaleForTier(lodQuality));
    this.world.setGrassDensity(settings.grassDensity ?? 85);
    this.textures.applyQualityPreset(lodQuality, this.renderer.capabilities.getMaxAnisotropy());
    this.world.setLodQuality(lodQuality, settings.modelLodDistance);
    if (this.ready) {
      this.updateCameraCulling();
    }

    if (persist) {
      writeVideoSettings(this.videoSettings);
    }
    this.emitHud();
  }

  selectDialogueOption(optionId: string) {
    const eff = this.npcs.selectDialogueOption(optionId);
    if (eff.voiceLine === 'ask_gun_store') {
      this.audio.playNpcVoiceLine('ask_gun_store');
    }
    if (eff.kind === 'heal_drink') {
      this.combat.health = Math.min(100, this.combat.health + 45);
      this.combat.healthCore = 100;
      this.combat.deadEye = Math.min(100, this.combat.deadEye + 55);
      this.combat.deadEyeCore = 100;
      this.audio.playWesternChord();
      this.showToast('Frontier Whiskey', 'Health & Dead Eye cores restored.', 'brass');
    } else if (eff.kind === 'rest_inn') {
      this.combat.health = 100;
      this.combat.healthCore = 100;
      this.combat.deadEye = 100;
      this.combat.deadEyeCore = 100;
      this.horse.stamina = 100;
      this.horse.staminaCore = 100;
      this.horse.calmness = 100;
      if (eff.timeOfDay) {
        this.timeOfDay = eff.timeOfDay;
      }
      this.audio.playWesternChord();
      this.showToast('Rested at the Inn', 'Fully restored · Cinder fed & groomed.', 'brass');
      this.saveNow();
    } else if (eff.kind === 'buy_ticket') {
      this.buyTrainTicketFromConductor(eff.ticketPrice ?? 12);
    } else if (eff.kind === 'open_shop' && (eff.shopKind || eff.shopTab)) {
      const kind: DesignatedShopKind =
        eff.shopKind ?? (eff.shopTab === 'horses' ? 'stable' : 'gunsmith');
      const shopLabel = eff.shopName ?? this.insideShopName ?? 'Frontier Shop';
      this.activeShopKind = kind;
      this.activeShopName = shopLabel;
      this.unlockPointer();
      this.onOpenShopRequest?.(kind, shopLabel);
      this.emitHud();
    } else if (eff.kind === 'open_cards') {
      this.unlockPointer();
      this.onOpenCardsRequest?.('Saloon Card Table');
    } else if (eff.kind === 'barber_style' && eff.barberAppearance) {
      if (this.money < 10) {
        this.showToast('Not Enough Dollars', 'Hair Saloon services cost $10.', 'crimson');
      } else {
        this.money -= 10;
        this.haircutsTaken += 1;
        this.appearance = { ...this.appearance, ...eff.barberAppearance };
        this.rider.setAppearance(this.appearance);
        this.combat.health = 100;
        this.combat.deadEye = 100;
        this.audio.playWesternChord();
        this.showToast('Fresh Frontier Trim (-$10)', 'Silas’s look updated & cores refreshed!', 'brass');
        this.saveNow();
      }
    } else if (eff.kind === 'waypoint' && eff.waypoint) {
      this.customWaypoint = {
        x: eff.waypoint.x,
        z: eff.waypoint.z,
        label: eff.waypoint.label,
        kind: 'custom',
      };
      this.showToast('Trail Rumor Marked', `${eff.waypoint.label} marked on compass & map.`, 'brass');
    }
    this.emitHud();
  }

  closeDialogue() {
    this.npcs.closeDialogue();
    this.emitHud();
  }

  getRailwayMapPoints(): [number, number][] {
    return this.world?.railway?.mapPoints ?? [];
  }

  getOverheadMapCanvas(): HTMLCanvasElement | null {
    return this.overheadMapCanvas;
  }

  getOverheadMapDataUrl(): string | null {
    return this.overheadMapDataUrl;
  }

  returnToTitle() {
    this.saveNow();
    this.readOnlyCompatSave = false;
    this.combat.clearEnemies();
    this.combat.cancelDuel();
    this.combat.deadEyeActive = false;
    this.combat.deadEyeFiring = false;
    this.npcs?.closeDialogue();
    this.npcs?.resetAllNpcs();
    this.wagons?.restoreWagonState(null);
    this.lastGunshot.age = 999;
    this.customWaypoint = null;
    this.cutscenes.skip();
    this.mode = 'title';
    this.cinemaMode = false;
    this.photoMode = false;
    this.photoDragging = false;
    this.photoState.uiHidden = false;
    this.photoState.showClouds = true;
    this.world?.setCloudsVisible(true);
    this.rightMouseDown = false;
    this.toggleAim = false;
    this.duelFocusHeld = false;
    this.wasReloading = false;
    this.equippedSlot = 'fists';
    this.insideShopName = null;
    this.activeShopKind = null;
    this.activeShopName = null;
    this.weaponWheelOpen = false;
    this.nearbyNpcPrompt = null;
    this.nearbyNpcId = null;
    this.nearbyNpcSelectedIdx = 0;
    this.clearNpcCaptions();
    this.activeSideQuest = null;
    this.boardedTrain = false;
    this.trainBoardingActive = false;
    if (this.rider) {
      this.rider.ragdollTimer = 0;
      this.rider.group.visible = true;
      this.rider.setWeaponVisual('fists');
    }
    if (this.renderer) {
      this.renderer.toneMappingExposure = DEFAULT_GAMEPLAY_EXPOSURE;
    }
    if (this.camera) {
      this.camera.fov = THREE.MathUtils.clamp(this.videoSettings.baseFov, 35, 110);
      this.camera.updateProjectionMatrix();
    }
    this.syncDrawDistanceAndFog();
    this.audio.setMainMenuMusicActive(true);
    this.stageTitleCamp();
    this.emitHud();
  }

  // =========================================================================
  // INPUT HANDLERS
  // =========================================================================

  private handleKeyDown(e: KeyboardEvent) {
    if (this.pausedByModal) return;
    const code = e.code;

    if (this.mode === 'cutscene') {
      if (code === 'Space' || code === 'Enter') {
        e.preventDefault();
        this.advanceCutscene();
      } else if (code === 'Escape') {
        e.preventDefault();
        this.skipCutscene();
      }
      return;
    }

    if (this.mode === 'title' || this.mode === 'dead') return;

    // Interactive NPC Dialogue keyboard shortcuts (1..4 or Escape)
    if (this.npcs.activeNpcId) {
      const dlg = this.npcs.getActiveDialogueView();
      if (code === 'Escape') {
        e.preventDefault();
        this.closeDialogue();
        return;
      }
      if (dlg && (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4')) {
        const idx = parseInt(code.replace('Digit', ''), 10) - 1;
        if (dlg.options[idx]) {
          e.preventDefault();
          this.selectDialogueOption(dlg.options[idx].id);
        }
      }
      return;
    }

    this.audio.unlock();
    const isRepeat = e.repeat;
    this.keys.add(code);

    if (code === 'Tab') {
      e.preventDefault();
    }

    if (this.mode === 'duel') {
      if (code === 'Space') {
        e.preventDefault();
        this.duelFocusHeld = true;
      }
      if (!isRepeat && (code === 'KeyX' || code === 'Tab')) {
        if (this.combat.duel.phase === 'draw') {
          this.handleDeadEyeToggle();
        }
      }
      return;
    }

    if (isRepeat) return;

    // Basic Photo Mode Free-Fly toggle [P] — blocks gameplay hotkeys while flying!
    if (code === 'KeyP') {
      e.preventDefault();
      this.togglePhotoMode();
      return;
    }
    if (this.photoMode) {
      if (code === 'Space') e.preventDefault();
      if (code === 'KeyH') {
        e.preventDefault();
        this.updatePhotoState({ uiHidden: !this.photoState.uiHidden });
      } else if (code === 'KeyF' || code === 'Enter') {
        e.preventDefault();
        void this.capturePhotoScreenshot();
      } else if (code === 'KeyR') {
        e.preventDefault();
        this.resetPhotoState();
      } else if (code === 'KeyG') {
        e.preventDefault();
        this.updatePhotoState({ gridOverlay: !this.photoState.gridOverlay });
      } else if (code === 'KeyT') {
        e.preventDefault();
        this.updatePhotoState({ freezeWorld: !this.photoState.freezeWorld });
      }
      return;
    }
    // During Train Boarding Cutscene, Space skips smoothly onto the train
    if (this.trainBoardingActive) {
      if (code === 'Space' || code === 'Enter') {
        e.preventDefault();
        this.trainBoardingTimer = this.trainBoardingDuration;
      }
      return;
    }

    // Weapon Menu [Tab] & Quick Weapon Slots [1] Fists, [2]-[5] Firearms
    if (code === 'Tab') {
      this.setWeaponWheelOpen(!this.weaponWheelOpen);
      return;
    }
    if (
      code === 'Digit1' ||
      code === 'Digit2' ||
      code === 'Digit3' ||
      code === 'Digit4' ||
      code === 'Digit5'
    ) {
      const slotNum = parseInt(code.replace('Digit', ''), 10);
      if (slotNum === 1) {
        this.selectWeaponSlot('fists');
      } else {
        const wDef = WEAPON_LIST[slotNum - 2];
        if (wDef) {
          this.selectWeaponSlot(wDef.id);
        }
      }
      return;
    }
    if (this.weaponWheelOpen) {
      return;
    }

    // RDR2-style In-Range NPC Option Pre-Selection ([X] / [ArrowDown] / [ArrowUp])
    if (
      this.mode === 'playing' &&
      !this.photoMode &&
      this.nearbyNpcPrompt &&
      this.nearbyNpcPrompt.options.length > 0
    ) {
      if (code === 'ArrowDown' || code === 'KeyX') {
        e.preventDefault();
        const len = this.nearbyNpcPrompt.options.length;
        this.nearbyNpcSelectedIdx = (this.nearbyNpcSelectedIdx + 1) % len;
        this.nearbyNpcPrompt.selectedIndex = this.nearbyNpcSelectedIdx;
        this.emitHud();
        return;
      }
      if (code === 'ArrowUp') {
        e.preventDefault();
        const len = this.nearbyNpcPrompt.options.length;
        this.nearbyNpcSelectedIdx = (this.nearbyNpcSelectedIdx - 1 + len) % len;
        this.nearbyNpcPrompt.selectedIndex = this.nearbyNpcSelectedIdx;
        this.emitHud();
        return;
      }
    }

    if (code === 'KeyW') {
      if (this.rider.mounted && !this.boardedTrain && this.mode === 'playing') {
        this.horse.stepGaitUp();
      }
    } else if (code === 'KeyS') {
      if (this.rider.mounted && !this.boardedTrain && this.mode === 'playing') {
        this.horse.stepGaitDown();
      }
    } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
      if (this.rider.mounted && !this.boardedTrain) {
        const res = this.horse.triggerSpur();
        if (res.inRhythm && this.horse.spurSyncStreak >= 2) {
          this.audio.playHorseSnort();
        }
      }
    } else if (code === 'Space') {
      e.preventDefault();
      if (this.boardedTrain) return;
      if (this.rider.mounted) {
        if (this.horse.triggerJump()) {
          this.audio.playHorseSnort();
          this.particles.emitHoofDust(this.horse.position.x, this.horse.position.y, this.horse.position.z, 1.1);
        }
      } else {
        this.rider.triggerJump();
      }
    } else if (code === 'KeyV' && this.rider.mounted && !this.boardedTrain) {
      const move = this.horse.triggerRearOrSkid();
      if (move === 'rear') {
        this.audio.playHorseWhinny();
        this.showToast(`${this.horse.breed.name} Rears Up`, 'Bond Lv.2 Maneuver', 'brass');
      } else if (move === 'skid') {
        this.audio.playHoofbeat('dirt', 1.2);
        this.showToast('Skid Stop', 'Bond Lv.3 Maneuver', 'brass');
      }
    } else if (code === 'KeyE') {
      this.handleMountOrInteract();
    } else if (code === 'KeyT') {
      if (!this.executeSelectedNearbyNpcOption()) {
        this.handleTalkToNearbyNpc();
      }
    } else if (code === 'KeyH') {
      this.handleWhistle();
    } else if (code === 'KeyB') {
      this.handleCare('brush');
    } else if (code === 'KeyF') {
      this.handleCare('feed');
    } else if (code === 'KeyG') {
      this.handleCare('calm');
    } else if (code === 'KeyQ') {
      if (this.equippedSlot !== 'fists' && !this.insideShopName) {
        this.toggleAim = !this.toggleAim;
      }
    } else if (code === 'KeyX') {
      this.handleDeadEyeToggle();
    } else if (code === 'KeyR') {
      if (this.equippedSlot !== 'fists' && !this.insideShopName && this.combat.startReload()) {
        this.syncReloadAudio();
      }
    } else if (code === 'KeyC') {
      this.toggleCinemaMode();
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    this.keys.delete(e.code);
    if (e.code === 'Space') {
      this.duelFocusHeld = false;
    }
  }

  private handleWheel(e: WheelEvent) {
    if (this.pausedByModal || this.mode !== 'playing' || this.npcs.activeNpcId) return;
    e.preventDefault();
    if (this.photoMode) {
      // Smoothly adjust non-sprinting base cruise speed (10 .. 275 m/s; Shift multiplies by 15.6x!)
      const mult = e.deltaY < 0 ? 1.2 : 0.84;
      this.photoBaseSpeed = THREE.MathUtils.clamp(Math.round(this.photoBaseSpeed * mult), 10, 275);
      this.emitHud();
      return;
    }
    const step = Math.sign(e.deltaY) * 0.14;
    this.camZoom = THREE.MathUtils.clamp(this.camZoom + step, 0.45, 2.45);
  }

  private handleMouseDown(e: MouseEvent) {
    if (this.pausedByModal) return;
    this.audio.unlock();

    if (this.mode === 'cutscene') {
      this.advanceCutscene();
      return;
    }

    if (this.mode !== 'playing' && this.mode !== 'duel') return;
    if (this.npcs.activeNpcId || this.weaponWheelOpen) return;

    // In Photo Mode, cursor stays visible normally; holding Right-Click captures pointer for unlimited 360° look!
    if (this.photoMode) {
      if (e.button === 2) {
        e.preventDefault();
        this.photoDragging = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.hasMousePos = true;
        const dom = this.renderer?.domElement;
        if (dom && document.pointerLockElement !== dom && dom.requestPointerLock) {
          try {
            const p = dom.requestPointerLock() as unknown as Promise<void> | undefined;
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch {
            // Ignore pointer-lock restriction; clientX/clientY fallback stays active
          }
        }
      }
      return;
    }

    // Lock mouse pointer on canvas click for crisp 360° aiming (Escape unlocks naturally!)
    if (!this.pointerLocked && this.renderer.domElement.requestPointerLock) {
      try {
        const p = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // Ignore pointer-lock restriction
      }
    }

    // During Train Boarding/Riding, clicking only locks pointer for smooth 360° look (no gunshots!)
    if (this.trainBoardingActive || this.boardedTrain) {
      return;
    }

    if (e.button === 2) {
      this.rightMouseDown = true;
      return;
    }

    if (e.button === 0) {
      if (this.mode === 'duel') {
        if (this.combat.duel.phase === 'tension') {
          this.duelFocusHeld = true;
          return;
        }
        if (this.combat.duel.phase === 'draw') {
          this.handleFireAction();
          return;
        }
      }

      // Left-click ALWAYS fires your revolver immediately (hip-fire or over-the-shoulder aim!)
      this.handleFireAction();
    }
  }

  private handleMouseUp(e: MouseEvent) {
    if (this.photoMode) {
      if (e.button === 2) {
        this.photoDragging = false;
        this.unlockPointer();
      }
      return;
    }
    if (this.trainBoardingActive || this.boardedTrain) {
      return;
    }

    if (e.button === 2) {
      this.rightMouseDown = false;
    }
    if (e.button === 0) {
      this.duelFocusHeld = false;
    }
  }

  private handleMouseMove(e: MouseEvent) {
    if (this.pausedByModal) return;
    if (this.mode !== 'playing' && this.mode !== 'duel') return;
    if (this.npcs.activeNpcId || this.weaponWheelOpen) return;

    const sensMult = THREE.MathUtils.clamp(this.videoSettings.mouseSensitivity ?? 1.0, 0.25, 3.0);
    const sens =
      (this.photoMode
        ? 0.0028
        : this.combat.deadEyeActive
        ? 0.002
        : this.rightMouseDown
        ? 0.0026
        : 0.003) * sensMult;

    const applyLook = (dx: number, dy: number) => {
      if (this.photoMode) {
        this.photoCamYaw -= dx * sens;
        this.photoCamPitch = THREE.MathUtils.clamp(this.photoCamPitch + dy * sens, -1.48, 1.48);
      } else {
        this.camYaw -= dx * sens;
        const minP = this.boardedTrain ? 0.06 : -0.35;
        const maxP = this.boardedTrain ? 1.18 : 0.72;
        this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens, minP, maxP);
      }
    };

    if (this.photoMode) {
      const locked = document.pointerLockElement === this.renderer?.domElement;
      if (!this.photoDragging || (e.buttons & 2) === 0) {
        if (this.photoDragging || locked) {
          this.photoDragging = false;
          this.unlockPointer();
        }
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.hasMousePos = true;
        return;
      }
      if (locked) {
        if (Math.abs(e.movementX) < 240 && Math.abs(e.movementY) < 240) {
          applyLook(e.movementX, e.movementY);
        }
        return;
      }
      let dx = this.hasMousePos ? e.clientX - this.lastMouseX : e.movementX || 0;
      let dy = this.hasMousePos ? e.clientY - this.lastMouseY : e.movementY || 0;
      if (dx === 0 && dy === 0 && (e.movementX || e.movementY)) {
        dx = e.movementX;
        dy = e.movementY;
      }
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.hasMousePos = true;
      if (Math.abs(dx) < 180 && Math.abs(dy) < 180) {
        applyLook(dx, dy);
      }
      return;
    }

    if (document.pointerLockElement === this.renderer.domElement) {
      applyLook(e.movementX, e.movementY);
    } else {
      if (!this.hasMousePos) {
        this.hasMousePos = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        return;
      }
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      if (Math.abs(dx) < 120 && Math.abs(dy) < 120) {
        applyLook(dx, dy);
      }
    }
  }

  private get isAiming(): boolean {
    if (this.equippedSlot === 'fists' || this.insideShopName !== null) return false;
    return (
      this.rightMouseDown ||
      this.toggleAim ||
      this.combat.deadEyeActive ||
      (this.mode === 'duel' && this.combat.duel.phase === 'draw')
    );
  }

  private recordGunshot(x: number, z: number) {
    this.lastGunshot.x = x;
    this.lastGunshot.z = z;
    this.lastGunshot.age = 0;
  }

  private syncWagonWorldCtx(): WagonWorldContext {
    this.wagonWorldCtx.dayTimeHours = this.dayTimeHours;
    this.wagonWorldCtx.weather = this.weather;
    return this.wagonWorldCtx;
  }

  private syncNpcWorldCtx(): NpcWorldContext {
    this.npcWorldCtx.dayTimeHours = this.dayTimeHours;
    this.npcWorldCtx.weather = this.weather;
    this.npcWorldCtx.gunshotPos = this.lastGunshot.age < 6 ? this.lastGunshot : null;
    this.npcWorldCtx.wagonPositions = this.wagons ? this.wagons.getWagonPositions() : undefined;
    return this.npcWorldCtx;
  }

  private getEffectsQualityTier(): LodQuality {
    const s = this.videoSettings;
    return s.lodQuality ?? (s.preset === 'custom' ? 'high' : s.preset);
  }

  private getSteamScaleForTier(tier: LodQuality): number {
    if (tier === 'ultra') return 2.5;
    if (tier === 'high') return 1.8;
    if (tier === 'medium') return 1.15;
    return 0.75;
  }

  private getParticleScaleForTier(tier: LodQuality): number {
    if (tier === 'ultra') return 2.4;
    if (tier === 'high') return 1.7;
    if (tier === 'medium') return 1.0;
    return 0.7;
  }

  private computeNightFactor(hours: number): number {
    const h = ((hours % 24) + 24) % 24;
    if (h < 5.4 || h > 19.2) return 1;
    if (h < 6.8) return THREE.MathUtils.clamp((6.8 - h) / 1.4, 0, 1);
    if (h > 17.6) return THREE.MathUtils.clamp((h - 17.6) / 1.6, 0, 1);
    return 0;
  }

  private syncTrainLightingCtx(): TrainLightingContext {
    const tier = this.getEffectsQualityTier();
    const rtxQuality =
      this.videoSettings.rtxQuality ?? (this.videoSettings.rtxEnabled ? 'high' : 'off');
    this.trainLightingCtx.dayTimeHours = this.dayTimeHours;
    this.trainLightingCtx.rtxEnabled = rtxQuality !== 'off' && !this.isSoftwareGl;
    this.trainLightingCtx.highLighting =
      this.videoSettings.preset === 'high' ||
      this.videoSettings.preset === 'ultra' ||
      this.videoSettings.shadowQuality === 'ultra' ||
      tier === 'high' ||
      tier === 'ultra';
    this.trainLightingCtx.steamScale = this.getSteamScaleForTier(tier);
    this.trainLightingCtx.overcast =
      this.weather === 'overcast' || this.weather === 'rain' || this.weather === 'dust';
    return this.trainLightingCtx;
  }

  private syncReloadAudio() {
    if (this.combat.reloading && !this.wasReloading) {
      this.audio.playReload(this.equippedWeapon);
    }
    this.wasReloading = this.combat.reloading;
  }

  private tryHitTrainShutter(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    muzzlePos: THREE.Vector3
  ): boolean {
    if (
      !this.world.railway.checkShutterHit(
        origin,
        dir,
        maxDist,
        this.shutterHitPos,
        this.shutterHitNormal
      )
    ) {
      return false;
    }
    this.combat.triggerHitMarker();
    this.combat.spawnManualTracer(muzzlePos, this.shutterHitPos, '#ffbe6b');
    this.particles.emitWoodSplinters(
      this.shutterHitPos.x,
      this.shutterHitPos.y,
      this.shutterHitPos.z,
      this.shutterHitNormal.x,
      this.shutterHitNormal.y,
      this.shutterHitNormal.z,
      16
    );
    this.audio.playHoofbeat('wood', 1.15);
    return true;
  }

  private tryHitWaterSurface(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    isShotgun: boolean
  ): boolean {
    if (dir.y >= -0.001) return false;
    const t = (WATER_LEVEL - origin.y) / dir.y;
    if (t <= 0.4 || t >= maxDist) return false;
    const wx = origin.x + dir.x * t;
    const wz = origin.z + dir.z * t;
    if (!isInWater(wx, wz)) return false;
    this.world.addWaterRipple(wx, wz, isShotgun ? 1.55 : 1.0);
    this.particles.emitWaterSplash(wx, WATER_LEVEL, wz, isShotgun ? 1.85 : 1.25);
    this.audio.playWaterSplash(isShotgun ? 1.3 : 0.9);
    return true;
  }

  private handleDeadEyeToggle() {
    if (this.insideShopName) {
      this.showToast('Weapons Holstered', `Dead Eye disabled inside ${this.insideShopName}.`, 'crimson');
      return;
    }
    if (this.equippedSlot === 'fists') {
      if (this.ownedWeapons.has(this.equippedWeapon)) {
        this.selectWeaponSlot(this.equippedWeapon);
      } else {
        this.showToast('Unarmed', 'Draw a firearm ([Tab] or [2]–[5]) to use Dead Eye.', 'ivory');
        return;
      }
    }
    const res = this.combat.toggleDeadEye();
    if (res === 'activated') {
      this.audio.playDeadEyeEnter();
    } else if (res === 'empty') {
      this.showToast('Dead Eye Low', 'Recover focus or defeat outlaws to refill.', 'crimson');
    }
  }

  private handleFireAction() {
    if (this.insideShopName) {
      this.showToast('Weapons Holstered', `Weapons & fighting disabled inside ${this.insideShopName}.`, 'crimson');
      return;
    }
    if (this.equippedSlot === 'fists' && this.mode !== 'duel') {
      if (this.rider.mounted) {
        this.showToast(
          'Unarmed on Horseback',
          'Dismount [E] to throw punches, or press [Tab] / [2]–[5] to draw a weapon.',
          'ivory'
        );
        return;
      }
      const punch = this.rider.triggerPunch();
      if (!punch.started) return;
      this.punchOriginTmp.set(
        this.rider.position.x,
        this.rider.position.y + 1.25,
        this.rider.position.z
      );
      this.punchDirTmp.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw)).normalize();
      this.rider.heading = this.camYaw;
      let landed = false;
      this.combat.performMeleePunch(
        this.punchOriginTmp,
        this.punchDirTmp,
        (hitPos, killed, name, boss) => {
          landed = true;
          this.combat.triggerHitMarker();
          this.camShake = Math.max(this.camShake, this.reducedMotion ? 0.06 : 0.22);
          this.particles.emitBloodSplatter(
            hitPos.x,
            hitPos.y,
            hitPos.z,
            this.punchDirTmp.x,
            0.2,
            this.punchDirTmp.z,
            killed,
            false
          );
          if (killed) {
            const reward = boss ? 120 : 35;
            this.money += reward;
            this.showToast(`Knockout Bounty +$${reward}`, name, 'brass');
          }
        }
      );
      if (!landed) {
        const npcHit = this.npcs.performMeleePunchNpc(
          this.punchOriginTmp,
          this.punchDirTmp,
          this.world.colliders
        );
        if (npcHit.hit) {
          if (npcHit.invincibleHit) {
            this.audio.playPunch(false);
            this.showToast(
              `${npcHit.npcName} cannot be harmed`,
              'Protected shopkeepers and station conductors cannot be injured.',
              'ivory'
            );
            return;
          }
          landed = true;
          this.combat.triggerHitMarker();
          this.particles.emitHoofDust(npcHit.hitPos.x, npcHit.hitPos.y, npcHit.hitPos.z, 0.9);
          this.camShake = Math.max(this.camShake, this.reducedMotion ? 0.05 : 0.14);
          if (npcHit.knockedOut) {
            this.showToast(`${npcHit.npcName} Knocked Out`, 'Nearby townsfolk scatter in alarm!', 'crimson');
          }
        }
      }
      this.audio.playPunch(landed);
      return;
    }
    this.hipFireTimer = 0.85;
    const muzzlePos = this.rider.getMuzzleWorldPosition();
    const res = this.combat.fireManualShot(
      this.camera,
      muzzlePos,
      this.world.raycastSolidOcclusion
    );

    if (res.marked) {
      this.audio.playDeadEyeMark();
      return;
    }
    if (res.emptyClick) {
      this.syncReloadAudio();
      return;
    }
    if (res.fired) {
      this.audio.playGunshot(false, this.combat.deadEyeActive, this.equippedWeapon);
      this.syncReloadAudio();
      this.rider.triggerShotVisual();
      this.camRecoilPitch += this.reducedMotion ? 0.015 : 0.048;
      this.camShake = Math.max(this.camShake, this.reducedMotion ? 0.08 : 0.28);

      const dir = this.shotDirTmp.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      this.particles.emitGunSmoke(muzzlePos.x, muzzlePos.y, muzzlePos.z, dir.x, dir.y, dir.z);

      const shooterPos = this.rider.mounted ? this.horse.position : this.rider.position;
      this.recordGunshot(shooterPos.x, shooterPos.z);
      // Gunshot immediately startles nearby townsfolk into panicked fleeing!
      const panicked = this.npcs.alertGunfire(shooterPos.x, shooterPos.z, false);

      if (res.hitEnemy && res.hitPoint) {
        this.particles.emitBloodSplatter(
          res.hitPoint.x,
          res.hitPoint.y,
          res.hitPoint.z,
          dir.x,
          dir.y,
          dir.z,
          !!res.killedEnemy,
          false
        );
      } else {
        // Check if player shot a Living NPC, a Dead NPC Body, or a Dead Outlaw Corpse!
        const rc = new THREE.Raycaster();
        rc.setFromCamera(new THREE.Vector2(0, 0), this.camera);
        const npcHit = this.npcs.raycastAndShootNpc(
          rc.ray,
          this.combat.weapon.range,
          this.combat.weapon.damageBody,
          this.combat.weapon.damageHead
        );
        const deadOutlawHit = !npcHit ? this.combat.raycastDeadEnemyCorpse(this.camera) : null;

        if (npcHit) {
          this.combat.triggerHitMarker();
          this.combat.spawnManualTracer(muzzlePos, npcHit.hitPoint, '#ff6a47');
          this.particles.emitBloodSplatter(
            npcHit.hitPoint.x,
            npcHit.hitPoint.y,
            npcHit.hitPoint.z,
            dir.x,
            dir.y,
            dir.z,
            npcHit.killed || npcHit.isHeadshot || npcHit.wasAlreadyDead,
            npcHit.wasAlreadyDead
          );
          if (!npcHit.wasAlreadyDead) {
            const fled = this.npcs.alertGunfire(npcHit.hitPoint.x, npcHit.hitPoint.z, true);
            if (npcHit.killed) {
              this.showToast(
                `${npcHit.npcName} Slain`,
                fled > 0 ? `${fled} townsfolk fleeing in panic!` : 'The street falls silent.',
                'crimson'
              );
            }
          }
        } else if (deadOutlawHit) {
          this.combat.triggerHitMarker();
          this.combat.spawnManualTracer(muzzlePos, deadOutlawHit.point, '#ff6a47');
          this.particles.emitBloodSplatter(
            deadOutlawHit.point.x,
            deadOutlawHit.point.y,
            deadOutlawHit.point.z,
            dir.x,
            dir.y,
            dir.z,
            true,
            true
          );
        } else {
          this.shutterRayOrigin.copy(this.camera.position);
          this.shutterRayDir.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
          const maxShutterDist = Math.min(
            160,
            res.hitPoint
              ? this.camera.position.distanceTo(res.hitPoint) + 0.5
              : this.combat.weapon.range
          );
          const hitShutter = this.tryHitTrainShutter(
            this.shutterRayOrigin,
            this.shutterRayDir,
            maxShutterDist,
            muzzlePos
          );
          const maxWaterDist = res.hitPoint
            ? this.camera.position.distanceTo(res.hitPoint) + 0.15
            : this.combat.weapon.range;
          const hitWater =
            !hitShutter &&
            this.tryHitWaterSurface(
              this.shutterRayOrigin,
              this.shutterRayDir,
              maxWaterDist,
              this.equippedWeapon === 'coach_shotgun'
            );
          if (!hitShutter && !hitWater && res.hitPoint) {
            this.particles.emitImpactSpark(res.hitPoint.x, res.hitPoint.y, res.hitPoint.z, false);
          }
          if (panicked >= 6 && this.toastTimer <= 0) {
            this.showToast('Gunfire Erupts!', `${panicked} townsfolk scatter and run for cover!`, 'crimson');
          }
        }
      }
      if (res.killedEnemy) {
        const reward = res.killedEnemy.boss ? 120 : 35;
        this.money += reward;
        this.showToast(`Bounty Collected +$${reward}`, res.killedEnemy.name, 'brass');
      }
    }
  }

  private clearNpcCaptions() {
    this.captionLines.length = 0;
    this.captionDurations.length = 0;
    this.captionLineIdx = 0;
    this.captionLineTimer = 0;
    this.npcSpeechSubtitle = null;
  }

  private syncActiveCaptionSubtitle() {
    const line = this.captionLines[this.captionLineIdx];
    if (!line) {
      this.npcSpeechSubtitle = null;
      return;
    }
    this.npcSpeechSubtitle = {
      speaker: line.speaker,
      text: line.text,
      tone: line.tone,
      lineIndex: this.captionLineIdx,
      lineCount: this.captionLines.length,
    };
  }

  private startNpcCaptionSequence(lines: readonly NpcCaptionLine[], totalClipDuration: number) {
    this.clearNpcCaptions();
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l || !l.text) continue;
      this.captionLines.push(l);
    }
    const count = this.captionLines.length;
    if (count === 0) return;

    const minPerLine = 1.35;
    const safeTotal = Number.isFinite(totalClipDuration) && totalClipDuration > 0 ? totalClipDuration : 5.2;
    const effectiveTotal = Math.max(safeTotal, count * minPerLine);
    const extraPool = Math.max(0, effectiveTotal - count * minPerLine);
    let totalWeight = 0;
    for (let i = 0; i < count; i++) {
      totalWeight += Math.max(8, this.captionLines[i].text.trim().length);
    }
    for (let i = 0; i < count; i++) {
      const w = Math.max(8, this.captionLines[i].text.trim().length) / Math.max(1, totalWeight);
      this.captionDurations.push(minPerLine + extraPool * w);
    }
    this.captionLineIdx = 0;
    this.captionLineTimer = this.captionDurations[0];
    this.syncActiveCaptionSubtitle();
  }

  private applyDynamicNpcInteractionsPayload(data?: {
    files?: { filename?: string; url?: string }[];
    interactionsText?: string;
  }): boolean {
    if (!data?.files || !Array.isArray(data.files) || data.files.length === 0) return false;
    const transcriptSections =
      typeof data.interactionsText === 'string' && data.interactionsText.trim().length > 0
        ? parseNpcInteractionsTranscript(data.interactionsText)
        : undefined;
    const parsed: DynamicNpcInteractionFile[] = [];
    const urls: string[] = [];
    for (let i = 0; i < data.files.length; i++) {
      const entry = data.files[i];
      if (!entry?.filename || !entry?.url) continue;
      parsed.push(parseNpcInteractionFilename(entry.filename, entry.url, transcriptSections));
      urls.push(entry.url);
    }
    if (parsed.length > 0 && !this.disposed) {
      this.npcs?.setDynamicInteractions(parsed);
      this.audio?.preloadDynamicUrls(urls);
      return true;
    }
    return false;
  }

  private async loadDynamicNpcInteractions() {
    // Immediately pre-buffer default voice interaction clips so frame-1 interactions have exact clip durations
    this.audio?.preloadDynamicUrls([
      "./Assets/NPC's/Interaction-wheresthenearestgunstore.wav",
      "./Assets/NPC's/Interaction-onesingletrainticket.wav",
    ]);

    // 1. Standalone Play Red Mesa.html embeds __RED_MESA_NPC_INTERACTIONS__ directly for zero-server file:// playback!
    if (typeof window !== 'undefined') {
      const embedded = (
        window as unknown as {
          __RED_MESA_NPC_INTERACTIONS__?: {
            files?: { filename?: string; url?: string }[];
            interactionsText?: string;
          };
        }
      ).__RED_MESA_NPC_INTERACTIONS__;
      if (embedded) {
        this.applyDynamicNpcInteractionsPayload(embedded);
      }
      // Never fire failing fetch('./api/npc-interactions') on file:// standalone HTML
      if (window.location?.protocol === 'file:') return;
    } else {
      return;
    }

    // 2. When served over HTTP/HTTPS (dev server), refresh live from ./api/npc-interactions
    try {
      const res = await fetch('./api/npc-interactions', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        files?: { filename?: string; url?: string }[];
        interactionsText?: string;
      };
      this.applyDynamicNpcInteractionsPayload(data);
    } catch {
      // Pre-seeded or embedded interactions stay active if API is unavailable
    }
  }

  private executeSelectedNearbyNpcOption(): boolean {
    const prompt = this.nearbyNpcPrompt;
    if (!prompt || prompt.options.length === 0) return false;
    const px = this.rider.mounted ? this.horse.position.x : this.rider.position.x;
    const pz = this.rider.mounted ? this.horse.position.z : this.rider.position.z;
    const idx = THREE.MathUtils.clamp(this.nearbyNpcSelectedIdx, 0, prompt.options.length - 1);
    const selectedOpt = prompt.options[idx];
    if (!selectedOpt) return false;

    const res = this.npcs.executeNearbyOption(prompt.npcId, selectedOpt.id, px, pz);
    if (!res) return false;

    this.greetedNpcIds.add(prompt.npcId);

    // Gate ticket purchase voice + captions on actually having enough dollars!
    if (res.buyTicketPrice !== undefined) {
      const bought = this.buyTrainTicketFromConductor(res.buyTicketPrice, !res.audioUrl);
      if (!bought) {
        this.emitHud();
        return true;
      }
    }

    const clipDuration = res.audioUrl ? this.audio.playAudioUrl(res.audioUrl) : 5.2;
    if (res.captions && res.captions.length > 0) {
      this.startNpcCaptionSequence(res.captions, clipDuration);
    } else {
      this.startNpcCaptionSequence(
        [{ speaker: res.speaker, text: res.replyText }],
        Math.max(4.5, clipDuration)
      );
    }

    if (res.openShop) {
      this.activeShopKind = res.openShop.shopKind;
      this.activeShopName = res.openShop.shopName;
      this.unlockPointer();
      this.onOpenShopRequest?.(res.openShop.shopKind, res.openShop.shopName);
    } else if (res.openPoker) {
      this.unlockPointer();
      this.onOpenCardsRequest?.('Saloon Card Table');
    }

    if (res.startQuest) {
      this.activeSideQuest = { ...res.startQuest };
      this.customWaypoint = {
        x: res.startQuest.targetX,
        z: res.startQuest.targetZ,
        label: res.startQuest.targetLabel,
        kind: 'custom',
      };
      this.audio.playWesternChord();
      this.showToast(
        `New Quest: ${res.startQuest.title}`,
        `${res.startQuest.targetLabel} · Reward: $${res.startQuest.reward}`,
        'brass'
      );
      this.saveNow();
    } else if (res.waypoint) {
      this.customWaypoint = {
        x: res.waypoint.x,
        z: res.waypoint.z,
        label: res.waypoint.label,
        kind: 'custom',
      };
      this.showToast('Waypoint Marked', res.waypoint.label, 'brass');
    }

    this.emitHud();
    return true;
  }

  private handleTalkToNearbyNpc(): boolean {
    const px = this.rider.mounted ? this.horse.position.x : this.rider.position.x;
    const pz = this.rider.mounted ? this.horse.position.z : this.rider.position.z;
    const nearby = this.npcs.findNearbyNpc(px, pz, 4.8);
    if (!nearby) return false;
    this.greetedNpcIds.add(nearby.id);
    this.npcs.openDialogue(nearby.id);
    this.unlockPointer();
    this.keys.clear();
    this.rightMouseDown = false;
    this.toggleAim = false;
    this.audio.playWesternChord();
    this.emitHud();
    return true;
  }

  private handleMountOrInteract() {
    // Disembark from boarded Western Pacific Steam Train
    if (this.boardedTrain) {
      this.boardedTrain = false;
      this.rider.group.visible = true;
      const drop = this.world.railway.getPassengerDisembarkPos();
      drop.y = groundHeightAt(drop.x, drop.z);
      this.rider.position.copy(drop);
      this.rider.mounted = false;
      this.horse.placeAt(drop.x + 3.2, drop.z + 2.2, this.rider.heading);
      this.audio.playHorseSnort();
      this.showToast('Disembarked Train', `${this.horse.breed.name} met you beside the line.`, 'brass');
      this.emitHud();
      return;
    }

    const px = this.rider.mounted ? this.horse.position.x : this.rider.position.x;
    const pz = this.rider.mounted ? this.horse.position.z : this.rider.position.z;

    // Collect hidden Frontier Gold Relic if standing/riding right next to one!
    for (const rel of this.world.relics) {
      if (!rel.collected && Math.hypot(px - rel.x, pz - rel.z) < 4.0) {
        rel.collected = true;
        rel.mesh.visible = false;
        this.collectedRelics.add(rel.id);
        this.money += 45;
        this.audio.playWesternChord();
        this.particles.emitBondSparkle(rel.x, groundHeightAt(rel.x, rel.z), rel.z);
        this.showToast(
          `Relic Found: ${rel.name} (+$45)`,
          `${this.collectedRelics.size} / ${this.world.relics.length} Frontier Relics Collected`,
          'brass'
        );
        this.saveNow();
        this.emitHud();
        return;
      }
    }

    // Sit down at an indoor Saloon Card Table if standing beside one!
    if (!this.rider.mounted) {
      const table = this.world.cardTables.find((t) => Math.hypot(px - t.x, pz - t.z) < 3.2);
      if (table) {
        this.unlockPointer();
        this.onOpenCardsRequest?.(table.saloonName);
        return;
      }
    }

    // Board EITHER Passenger Express Coach with a smooth 3D Boarding Cutscene (NO teleporting!)
    if (!this.trainBoardingActive && this.world.railway.isNearPassengerCoach(px, pz, true)) {
      if (this.trainTickets <= 0) {
        this.showToast(
          'Train Ticket Required ($12)',
          'Buy a Train Ticket ($12) from the Station Conductor first.',
          'crimson'
        );
        return;
      }
      this.trainTickets -= 1;
      this.trainRidesTaken += 1;

      // If mounted, step smoothly off beside Cinder before walking onto the coach!
      if (this.rider.mounted) {
        this.rider.mounted = false;
        this.horse.targetGait = 'halt';
        const sideX = Math.cos(this.horse.heading) * 1.4;
        const sideZ = -Math.sin(this.horse.heading) * 1.4;
        const sx = this.horse.position.x - sideX;
        const sz = this.horse.position.z - sideZ;
        this.rider.position.set(sx, groundHeightAt(sx, sz, this.horse.position.y), sz);
        this.rider.heading = this.horse.heading;
      } else {
        this.horse.targetGait = 'halt';
      }

      this.toggleAim = false;
      this.rightMouseDown = false;
      this.combat.deadEyeActive = false;
      this.keys.clear();

      this.trainBoardingStartPos.copy(this.rider.position);
      this.trainBoardingCamStart.copy(this.camera.position);
      this.trainBoardingCamStartLook.copy(this.camCurrentLook);
      this.trainBoardingActive = true;
      this.trainBoardingTimer = 0;

      // Seed overhead panoramic train camera angle so the cutscene glides seamlessly into it!
      this.camYaw = this.world.railway.trainHeading + 0.62;
      this.camPitch = 0.44;
      this.camZoom = 1.05;
      this.camZoomCurrent = 1.05;

      this.audio.playDuelBell();
      this.audio.playTrainWhistle(12);
      this.showToast(`Boarding ${this.world.railway.getActiveTrainName()}`, 'Look around freely once aboard · [E] to disembark.', 'brass');
      this.saveNow();
      this.emitHud();
      return;
    }

    // Execute pre-selected RDR2-style In-Range NPC interaction immediately (NO blocking click-modal!)
    if (this.nearbyNpcPrompt && this.executeSelectedNearbyNpcOption()) {
      return;
    }

    if (this.rider.mounted) {
      // Dismount smoothly to horse's left side (respecting colliders, bridges, and deep river water!)
      this.rider.mounted = false;
      this.toggleAim = false;
      this.horse.targetGait = 'halt';
      const sideX = Math.cos(this.horse.heading) * 1.45;
      const sideZ = -Math.sin(this.horse.heading) * 1.45;
      const refY = this.horse.position.y;
      const resolved = this.world.colliders.resolve(
        this.horse.position.x - sideX,
        this.horse.position.z - sideZ,
        0.48,
        refY
      );
      const floorY = groundHeightAt(resolved.x, resolved.z, refY);
      const depth = waterDepthAt(resolved.x, resolved.z, refY);
      const dismountY = depth > 0.88 ? Math.max(floorY, WATER_LEVEL - 1.12) : floorY;
      this.rider.position.set(resolved.x, dismountY, resolved.z);
      this.rider.waterDepth = depth;
      this.rider.isSwimming = depth > 0.88;
      this.rider.heading = this.horse.heading;
      this.audio.playHorseSnort();
      return;
    }

    // When on foot, prioritize talking to an interactive NPC if standing beside one!
    const nearNpc = this.npcs.findNearbyNpc(this.rider.position.x, this.rider.position.z, 4.5);
    if (nearNpc) {
      this.handleTalkToNearbyNpc();
      return;
    }

    const dist = Math.hypot(
      this.rider.position.x - this.horse.position.x,
      this.rider.position.z - this.horse.position.z
    );
    if (dist < 4.5) {
      this.rider.mounted = true;
      this.horse.cancelWhistle();
      this.audio.playHorseSnort();
    } else {
      this.showToast(`${this.horse.breed.name} Is Too Far`, `Press [H] to whistle for ${this.horse.breed.name}.`, 'ivory');
    }
  }

  private handleWhistle() {
    if (this.rider.mounted) return;
    this.audio.playWhistle();
    window.setTimeout(() => {
      if (!this.disposed && !this.pausedByModal && this.mode === 'playing') {
        this.audio.playHorseWhinny();
      }
    }, 260);
    const target = this.rider.position.clone();
    // If horse is extraordinarily far (>180m), bring Cinder smoothly over the nearest ridge
    const dist = Math.hypot(target.x - this.horse.position.x, target.z - this.horse.position.z);
    if (dist > 165) {
      const ang = this.camYaw + Math.PI;
      const rx = target.x + Math.sin(ang) * 42;
      const rz = target.z + Math.cos(ang) * 42;
      this.horse.placeAt(rx, rz, Math.atan2(rx - target.x, rz - target.z));
    }
    this.horse.callTo(target);
    this.showToast('Whistled for Cinder', 'Your mustang is coming across the ridge.', 'brass');
  }

  private handleCare(kind: 'brush' | 'feed' | 'calm') {
    if (this.careCooldown > 0) return;
    const dist = this.rider.mounted
      ? 0
      : Math.hypot(
          this.rider.position.x - this.horse.position.x,
          this.rider.position.z - this.horse.position.z
        );
    if (!this.rider.mounted && dist > 4.6) {
      this.showToast('Step Closer to Cinder', 'Stand beside Cinder or care from the saddle.', 'ivory');
      return;
    }

    this.careCooldown = 2.0;
    const prevLevel = this.horse.bondLevel;
    const { leveledUp } = this.horse.performCareAction(kind);
    this.audio.playHorseSnort();
    this.particles.emitBondSparkle(this.horse.position.x, this.horse.position.y, this.horse.position.z);

    if (leveledUp) {
      const unlockText =
        this.horse.bondLevel === 2
          ? 'Unlocked Rear-Up (Space while halted)'
          : this.horse.bondLevel === 3
          ? 'Unlocked Skid-Stop (Space at full gallop)'
          : 'Soulbound Mustang — Peak Stamina & Nerve';
      this.showToast(`Horse Bond Level ${this.horse.bondLevel}`, unlockText, 'brass');
      this.audio.playWesternChord();
      this.saveNow();
    } else {
      const labels = {
        brush: 'Brushed Cinder’s Coat',
        feed: 'Fed Cinder Oats & Sugar',
        calm: 'Soothed Cinder',
      };
      this.showToast(labels[kind], `Bond Lv.${prevLevel} · Calmness ${Math.round(this.horse.calmness)}%`, 'brass');
    }
  }

  // =========================================================================
  // CAMPAIGN & CUTSCENE PROGRESSION
  // =========================================================================

  private playCutscene(id: string, onDone: () => void) {
    this.mode = 'cutscene';
    this.keys.clear();
    this.rightMouseDown = false;
    this.toggleAim = false;
    this.combat.deadEyeActive = false;
    this.combat.deadEyeFiring = false;
    this.audio.playWesternChord();

    const def = buildCutscene(id, this.horse.bondLevel);
    this.cutscenes.start(def, onDone, (tod) => {
      this.timeOfDay = tod;
      this.dayTimeHours = presetToHour(tod);
    });
    this.emitHud();
  }

  private startColeMercerDuel() {
    this.combat.spawnEnemies(CHAPTER_ENEMIES[3]);
    this.equippedSlot = this.equippedWeapon;
    this.rider.setWeaponVisual(this.equippedSlot);
    this.weaponWheelOpen = false;
    this.rider.mounted = false;
    this.horse.placeAt(108.5, -29.0, 0.25);
    this.rider.position.set(115, groundHeightAt(115, -31.5), -31.5);
    this.rider.heading = 0; // facing North (-Z) toward Cole Mercer at (115, -48.5)
    this.camYaw = 0;
    this.camPitch = 0.04;
    this.mode = 'duel';

    this.combat.startDuel(
      'boss_cole_mercer',
      'Cole Mercer',
      () => {
        // Won High-Noon Duel!
        this.completedDuels.add('cole_mercer');
        this.missionStage = 2;
        this.unlockedJournalIds.add('j_ch3');
        this.saveNow();
        this.playCutscene('ch3_complete', () => {
          this.mode = 'playing';
          this.chapter = 3;
          this.missionStage = 2;
          this.showToast('Duel Won — Cole Mercer Defeated', 'Ride north to Redrock Canyon.', 'brass');
          this.emitHud();
        });
      },
      () => {
        // Lost draw — quick dramatic retry option
        this.mode = 'dead';
        this.emitHud();
      }
    );
    this.emitHud();
  }

  private updateCampaignTriggers() {
    if (this.mode !== 'playing') return;

    const px = this.rider.mounted ? this.horse.position.x : this.rider.position.x;
    const pz = this.rider.mounted ? this.horse.position.z : this.rider.position.z;

    // Region discovery & animated fade-in/fade-out arrival banner
    const reg = nearestRegion(px, pz);
    const distToReg = Math.hypot(px - reg.x, pz - reg.z);
    if (distToReg < reg.radius && reg.id !== this.currentRegionId) {
      this.currentRegionId = reg.id;
      this.regionBanner = {
        id: ++this.regionBannerCounter,
        name: reg.name,
        subtitle: reg.subtitle,
        timer: 4.4,
      };
      if (!this.discoveredRegions.has(reg.id)) {
        this.discoveredRegions.add(reg.id);
        this.money += 40;
        this.horse.addBondXp(18);
        this.saveNow();
      }
    }

    // Track newly visited walkable Bars, Inns & Hair Saloons for 100% completion!
    const indoor = isInsideIndoorZone(px, pz, this.world.indoorZones);
    if (indoor && !this.visitedInteriors.has(indoor.name)) {
      this.visitedInteriors.add(indoor.name);
      this.regionBanner = {
        id: ++this.regionBannerCounter,
        name: indoor.name,
        subtitle:
          indoor.kind === 'saloon'
            ? 'Saloon · Whiskey, Ragtime Piano & Cards'
            : indoor.kind === 'barber'
            ? 'Hair Saloon · Trims, Shaves & Hats'
            : 'Frontier Inn · Lodging & Rest',
        timer: 3.8,
      };
      this.saveNow();
    }

    // Sync 3D World Mission Beacon so player always sees WHERE the active mission is!
    const objNow = getObjectiveForState(this.chapter, this.missionStage);
    this.world.setMissionBeacon(objNow.target ? { x: objNow.target.x, z: objNow.target.z } : null);

    // Clear custom waypoint when reached
    if (this.customWaypoint && Math.hypot(px - this.customWaypoint.x, pz - this.customWaypoint.z) < 16) {
      this.showToast('Arrived at Waypoint', this.customWaypoint.label, 'brass');
      this.customWaypoint = null;
    }

    // Chapter I -> Chapter II arrival at Hollow Creek Crossing
    if (this.chapter === 1) {
      if (
        Math.hypot(
          px - (-102 + REGION_SHIFT.hollow_creek[0]),
          pz - (114 + REGION_SHIFT.hollow_creek[1])
        ) < 42
      ) {
        this.chapter = 2;
        this.missionStage = 0;
        this.combat.spawnEnemies(CHAPTER_ENEMIES[2]);
        this.playCutscene('ch2_arrival', () => {
          this.mode = 'playing';
          this.showToast('Defend the Stagecoach', 'Aim with Right-Click / Q · Activate Dead Eye with X.', 'crimson');
          this.saveNow();
        });
      }
      return;
    }

    // Chapter II combat resolution & ride to Drybone Gulch
    if (this.chapter === 2) {
      if (this.missionStage === 0 && this.combat.aliveCount === 0) {
        this.missionStage = 1;
        this.unlockedJournalIds.add('j_ch2');
        this.horse.addBondXp(35);
        this.saveNow();
        this.playCutscene('ch2_complete', () => {
          this.mode = 'playing';
          this.showToast('Morales Family Saved', 'Ride northeast to Drybone Gulch.', 'brass');
        });
      } else if (this.missionStage === 1 && Math.hypot(px - 115, pz - -35) < 42) {
        this.chapter = 3;
        this.missionStage = 1;
        this.combat.spawnEnemies(CHAPTER_ENEMIES[3]);
        this.horse.placeAt(108.5, -29.0, 0.25);
        this.rider.mounted = false;
        this.rider.position.set(115, groundHeightAt(115, -31.5), -31.5);
        this.rider.heading = 0;
        this.playCutscene('ch3_arrival', () => {
          this.startColeMercerDuel();
        });
      }
      return;
    }

    // Chapter III -> Chapter IV arrival at Redrock Canyon
    if (this.chapter === 3 && this.missionStage === 2) {
      if (
        Math.hypot(
          px - (288 + REGION_SHIFT.redrock_canyon[0]),
          pz - (-238 + REGION_SHIFT.redrock_canyon[1])
        ) < 58
      ) {
        this.chapter = 4;
        this.missionStage = 0;
        this.combat.spawnEnemies(CHAPTER_ENEMIES[4]);
        this.playCutscene('ch4_arrival', () => {
          this.mode = 'playing';
          this.showToast('Redrock Canyon Ambush', 'Use Dead Eye (X) from the saddle to break the Regulator line!', 'crimson');
          this.saveNow();
        });
      }
      return;
    }

    // Chapter IV combat resolution & ascent to Ironwood Rail Depot
    if (this.chapter === 4) {
      if (this.missionStage === 0 && this.combat.aliveCount === 0) {
        this.missionStage = 1;
        this.unlockedJournalIds.add('j_ch4');
        this.horse.addBondXp(45);
        this.saveNow();
        this.showToast('Ambush Broken', 'Ascend northeast to Ironwood Rail Depot for the final reckoning.', 'brass');
      } else if (
        this.missionStage === 1 &&
        Math.hypot(
          px - (418 + REGION_SHIFT.ironwood_depot[0]),
          pz - (-418 + REGION_SHIFT.ironwood_depot[1])
        ) < 52
      ) {
        this.chapter = 5;
        this.missionStage = 0;
        this.combat.spawnEnemies(CHAPTER_ENEMIES[5]);
        this.playCutscene('ch5_arrival', () => {
          this.mode = 'playing';
          this.showToast('The Ironwood Reckoning', 'Defeat Harlan Rook and the Ironwood Regulators!', 'crimson');
          this.saveNow();
        });
      }
      return;
    }

    // Chapter V Finale -> Epilogue
    if (this.chapter === 5 && this.missionStage === 0) {
      if (this.combat.aliveCount === 0) {
        this.chapter = 6;
        this.missionStage = 0;
        this.unlockedJournalIds.add('j_ch5');
        this.horse.addBondXp(65);
        this.saveNow();
        this.playCutscene('ch5_epilogue', () => {
          this.mode = 'playing';
          this.showToast('Campaign Complete — Dust & Redemption', 'Epilogue Free Roam unlocked across Red Mesa Territory.', 'brass');
        });
      }
    }
  }

  // =========================================================================
  // MAIN SIMULATION & RENDER LOOP
  // =========================================================================

  private loop = (now: number) => {
    if (this.disposed) return;

    // Drift-free phase-locked rAF deadline pacing (0 = unlimited native rAF, 5..360 = exact cap with zero setTimeout jitter!)
    const fpsCap = this.videoSettings.fpsLimit;
    if (fpsCap > 0) {
      const targetMs = 1000 / fpsCap;
      const snapWindow = Math.min(targetMs * 0.35, 2.4);
      if (this.nextFrameDeadlineMs <= 0 || now - this.nextFrameDeadlineMs > targetMs * 2.5) {
        this.nextFrameDeadlineMs = now;
      }
      if (now < this.nextFrameDeadlineMs - snapWindow) {
        this.rafId = requestAnimationFrame(this.loop);
        return;
      }
      this.nextFrameDeadlineMs += targetMs;
      if (this.nextFrameDeadlineMs < now - targetMs) {
        this.nextFrameDeadlineMs = now;
      }
    } else {
      this.nextFrameDeadlineMs = 0;
    }

    const elapsedMs = Math.max(0.5, now - this.lastTime);
    this.lastTime = now;

    const rawDt = Math.min(0.05, Math.max(0.0005, elapsedMs / 1000));

    // Smooth live FPS & frame time telemetry
    const instFps = 1000 / Math.max(0.5, elapsedMs);
    this.fpsSmoothed = this.fpsSmoothed * 0.9 + instFps * 0.1;
    this.frameTimeSmoothed = this.frameTimeSmoothed * 0.9 + elapsedMs * 0.1;

    const cpuStart = performance.now();

    if (this.contextLost || this.pausedByModal || this.isTransitionLoading) {
      this.audio?.updateHorseGallop(rawDt, 0, 21.8, false, false);
      this.audio?.updateTrainAudio(rawDt, 9999, 0, false, false);
      this.scheduleNextFrame(performance.now() - cpuStart);
      return;
    }

    // Dynamic Resolution Scaling: adapts 3D viewport scale to target budget (respecting custom FPS cap & strength!)
    // while keeping HTML HUD & text at 100% native resolution!
    if (this.videoSettings.dynamicResolution && !this.isSoftwareGl) {
      this.dynamicResTimer += rawDt;
      if (this.dynamicResTimer >= 0.65) {
        this.dynamicResTimer = 0;
        const strengthPct = THREE.MathUtils.clamp(
          this.videoSettings.dynamicResolutionStrength ?? 30,
          10,
          60
        );
        const minScaleFactor = Math.max(0.35, 1.0 - strengthPct / 100);
        const stepDown = 0.035 + (strengthPct / 100) * 0.1;
        const stepUp = 0.025 + (strengthPct / 100) * 0.05;
        const targetFps = fpsCap > 0 ? Math.min(120, Math.max(20, fpsCap)) : 60;
        const targetMs = 1000 / targetFps;
        let nextFactor = Math.max(minScaleFactor, this.dynamicResFactor);
        if (this.frameTimeSmoothed > targetMs * 1.1 && nextFactor > minScaleFactor) {
          nextFactor = Math.max(minScaleFactor, nextFactor - stepDown);
        } else if (this.frameTimeSmoothed < targetMs * 0.85 && nextFactor < 1.0) {
          nextFactor = Math.min(1.0, nextFactor + stepUp);
        }
        if (Math.abs(nextFactor - this.dynamicResFactor) >= 0.02) {
          this.dynamicResFactor = nextFactor;
          const targetScale = this.videoSettings.resolutionScale * this.dynamicResFactor;
          const appliedDpr = THREE.MathUtils.clamp(targetScale, 0.25, 2.0);
          this.appliedResScale = appliedDpr;
          this.renderer.setPixelRatio(appliedDpr);
          const w = this.container.clientWidth || window.innerWidth;
          const h = this.container.clientHeight || window.innerHeight;
          this.renderer.setSize(w, h);
          this.rtx?.setSize(w, h, appliedDpr);
        }
      }
    }

    const photoFrozen = this.photoMode && this.photoState.freezeWorld;
    if (!photoFrozen) {
      this.elapsed += rawDt;
      this.careCooldown = Math.max(0, this.careCooldown - rawDt);
      this.hipFireTimer = Math.max(0, this.hipFireTimer - rawDt);
      this.trainHitCooldown = Math.max(0, this.trainHitCooldown - rawDt);
      if (this.lastGunshot.age < 999) {
        this.lastGunshot.age = Math.min(999, this.lastGunshot.age + rawDt);
      }
    }

    // Continuous 15-minute Real-Time Day/Night Cycle (900 seconds = 24 frontier hours!)
    if (this.mode === 'playing' && !photoFrozen) {
      this.dayTimeHours = (this.dayTimeHours + (24 / DAY_CYCLE_SECONDS) * rawDt) % 24;
      this.timeOfDay = hoursToPreset(this.dayTimeHours);

      // Biome-aware Dynamic Frontier Weather Engine (organic transitions every 75..135s!)
      this.weatherTimer -= rawDt;
      if (this.weatherTimer <= 0) {
        this.weatherTimer = 75 + Math.random() * 60;
        const wx = this.photoMode
          ? this.photoCamPos.x
          : this.rider.mounted
          ? this.horse.position.x
          : this.rider.position.x;
        const wz = this.photoMode
          ? this.photoCamPos.z
          : this.rider.mounted
          ? this.horse.position.z
          : this.rider.position.z;
        const inForest = forestFactorAt(wx, wz) > 0.36;
        const roll = Math.random();
        let nextWeather: WeatherType;
        // Natural meteorological state machine (clear -> overcast -> rain/dust -> clear)
        if (this.weather === 'clear') {
          nextWeather = roll < 0.55 ? 'overcast' : inForest ? 'rain' : 'dust';
        } else if (this.weather === 'overcast') {
          if (inForest) {
            nextWeather = roll < 0.65 ? 'rain' : 'clear';
          } else {
            nextWeather = roll < 0.45 ? 'dust' : roll < 0.72 ? 'rain' : 'clear';
          }
        } else if (this.weather === 'rain') {
          nextWeather = roll < 0.55 ? 'overcast' : 'clear';
        } else {
          // dust storm subsides to clear or overcast
          nextWeather = roll < 0.7 ? 'clear' : 'overcast';
        }
        if (nextWeather !== this.weather) {
          this.weather = nextWeather;
          const [wTitle, wDetail] = WEATHER_TOASTS[nextWeather];
          this.showToast(wTitle, wDetail, nextWeather === 'dust' ? 'brass' : 'ivory');
          this.emitHud();
        }
      }
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= rawDt;
      if (this.toastTimer <= 0) this.toast = null;
    }
    if (this.captionLineTimer > 0 && !photoFrozen) {
      this.captionLineTimer -= rawDt;
      if (this.captionLineTimer <= 0) {
        this.captionLineIdx++;
        if (this.captionLineIdx < this.captionLines.length) {
          this.captionLineTimer = this.captionDurations[this.captionLineIdx] ?? 1.8;
          this.syncActiveCaptionSubtitle();
          this.emitHud();
        } else {
          this.clearNpcCaptions();
          this.emitHud();
        }
      }
    }
    if (this.regionBanner) {
      this.regionBanner.timer -= rawDt;
      if (this.regionBanner.timer <= 0) this.regionBanner = null;
    }

    // Time dilation for Dead Eye (0.22x!)
    const timeScale = this.combat.deadEyeActive ? 0.22 : 1.0;
    const scaledDt = rawDt * timeScale;

    // Campfire rising embers
    if (!photoFrozen) {
      this.emberTimer -= rawDt;
      if (this.emberTimer <= 0) {
        this.emberTimer = 0.14;
        this.particles.emitCampfireEmber(
          this.world.campfirePos.x,
          this.world.campfirePos.y,
          this.world.campfirePos.z
        );
      }
    }

    if (this.mode === 'title') {
      // Graceful slow orbit around Cinder Ridge Camp
      const [crDx, crDz] = REGION_SHIFT.cinder_ridge;
      const angle = this.elapsed * 0.085;
      const cx = -340 + crDx + Math.cos(angle) * 16.5;
      const cz = 290 + crDz + Math.sin(angle) * 16.5;
      this.camera.position.set(cx, groundHeightAt(cx, cz) + 4.4, cz);
      this.camera.lookAt(
        -336.5 + crDx,
        groundHeightAt(-336.5 + crDx, 287.5 + crDz) + 1.5,
        287.5 + crDz
      );
      this.horse.update(rawDt, this.elapsed, false, this.idleInput, this.world.colliders);
      this.particles.update(rawDt);
      this.world.railway.update(rawDt, this.horse.position, this.syncTrainLightingCtx());
      this.wagons?.update(rawDt, this.horse.position, this.world.railway.getTrainHudPoses(), this.syncWagonWorldCtx());
      this.world.update(rawDt, this.elapsed, this.dayTimeHours, this.weather, this.horse.position, this.camera.position);
      this.audio.updateAmbience(rawDt, this.elapsed, false, 0, false, false, false, true);
      this.audio.updateTrainAudio(rawDt, 9999, 0, false, false);
      this.audio.updateHorseGallop(rawDt, 0, 21.8, false, false);
      this.updateCameraCulling();
      this.renderFrameWithRtx();
      const workMs = performance.now() - cpuStart;
      this.cpuTimeSmoothed = this.cpuTimeSmoothed * 0.9 + workMs * 0.1;
      this.scheduleNextFrame(workMs);
      return;
    }

    if (this.mode === 'cutscene') {
      this.cutscenes.update(rawDt, this.camera, (tod) => {
        this.timeOfDay = tod;
        this.dayTimeHours = presetToHour(tod);
      });
      this.horse.update(rawDt, this.elapsed, false, this.idleInput, this.world.colliders);
      this.particles.update(rawDt);
      this.world.railway.update(rawDt, this.camera.position, this.syncTrainLightingCtx());
      this.world.update(rawDt, this.elapsed, this.dayTimeHours, this.weather, this.camera.position, this.camera.position);
      this.audio.updateAmbience(rawDt, this.elapsed, false, 0, false, false, false, false);
      this.audio.updateTrainAudio(rawDt, 9999, 0, false, false);
      this.audio.updateHorseGallop(rawDt, 0, 21.8, false, false);
      this.updateCameraCulling();
      this.renderFrameWithRtx();
      const workMs = performance.now() - cpuStart;
      this.cpuTimeSmoothed = this.cpuTimeSmoothed * 0.9 + workMs * 0.1;
      this.tickHud(rawDt);
      this.scheduleNextFrame(workMs);
      return;
    }

    // FULL PHOTO MODE (Whole-World 3D Render, Tilt, Filters, Freeze World & PNG Screenshot Capture!)
    if (this.photoMode && this.mode === 'playing') {
      this.rider.group.visible = !this.boardedTrain;
      this.updatePhotoCamera(rawDt);
      const worldDt = this.photoState.freezeWorld ? 0 : rawDt;
      const trainEvt = this.world.railway.update(worldDt, this.photoCamPos, this.syncTrainLightingCtx());
      if (!this.photoState.freezeWorld) {
        for (let si = 0; si < trainEvt.smokePositions.length; si++) {
          const sp = trainEvt.smokePositions[si];
          this.particles.emitTrainSteam(sp.pos.x, sp.pos.y, sp.pos.z, sp.speedRatio);
        }
        for (let wi = 0; wi < trainEvt.wheelSteams.length; wi++) {
          const ws = trainEvt.wheelSteams[wi];
          this.particles.emitTrainWheelSteam(ws.pos.x, ws.pos.y, ws.pos.z, ws.dir.x, ws.dir.z);
        }
        if (trainEvt.whistleBlow) {
          this.audio.playTrainWhistle(trainEvt.distanceToPlayer, false);
        }
        if (trainEvt.hissTrigger) {
          this.audio.playTrainHiss(trainEvt.distanceToPlayer, false);
        }
        this.wagons?.update(
          rawDt,
          this.photoCamPos,
          this.world.railway.getTrainHudPoses(),
          this.syncWagonWorldCtx()
        );
        this.npcs.update(
          rawDt,
          this.elapsed,
          this.photoCamPos,
          this.world.colliders,
          this.world.railway.getStoppedTrainDoors(),
          this.syncNpcWorldCtx()
        );
        this.particles.update(rawDt);
      }
      const photoWorldEvt = this.world.update(
        worldDt,
        this.elapsed,
        this.dayTimeHours,
        this.weather,
        this.photoCamPos,
        this.photoCamPos
      );
      this.currentWetness = photoWorldEvt.wetness;
      this.horse.setWetness(this.currentWetness);
      if (photoWorldEvt.thunderClap && !this.photoState.freezeWorld) {
        this.audio.playThunder();
      }
      this.audio.updateAmbience(rawDt, this.elapsed, false, 0, false, true, false, false);
      this.audio.updateTrainAudio(
        rawDt,
        trainEvt.distanceToPlayer,
        this.photoState.freezeWorld ? 0 : trainEvt.speedRatio,
        false,
        true
      );
      this.audio.updateHorseGallop(rawDt, 0, 21.8, false, false);
      this.updateCameraCulling();
      this.renderFrameWithRtx();
      const cpuFrameMs = performance.now() - cpuStart;
      this.cpuTimeSmoothed = this.cpuTimeSmoothed * 0.9 + cpuFrameMs * 0.1;
      this.emitFastHud(this.photoCamPos);
      this.tickHud(rawDt);
      this.scheduleNextFrame(cpuFrameMs);
      return;
    }

    // Keyboard arrow camera assist for trackpad users
    const camKeySpeed = this.combat.deadEyeActive ? 1.15 : 1.95;
    if (this.keys.has('ArrowLeft')) this.camYaw += camKeySpeed * rawDt;
    if (this.keys.has('ArrowRight')) this.camYaw -= camKeySpeed * rawDt;
    const minPitch = this.boardedTrain ? 0.06 : -0.32;
    const maxPitch = this.boardedTrain ? 1.18 : 0.72;
    if (!this.nearbyNpcPrompt) {
      if (this.keys.has('ArrowUp')) this.camPitch = THREE.MathUtils.clamp(this.camPitch - 1.2 * rawDt, minPitch, maxPitch);
      if (this.keys.has('ArrowDown')) this.camPitch = THREE.MathUtils.clamp(this.camPitch + 1.2 * rawDt, minPitch, maxPitch);
    }

    const inDialogue = this.npcs.activeNpcId !== null || this.trainBoardingActive;
    const activeInput = this.activeInputScratch;
    activeInput.forward = !inDialogue && this.mode === 'playing' && this.keys.has('KeyW');
    activeInput.backward = !inDialogue && this.mode === 'playing' && this.keys.has('KeyS');
    activeInput.left = !inDialogue && this.mode === 'playing' && this.keys.has('KeyA');
    activeInput.right = !inDialogue && this.mode === 'playing' && this.keys.has('KeyD');
    activeInput.sprintHeld =
      !inDialogue && this.mode === 'playing' && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
    activeInput.aiming = !inDialogue && !this.boardedTrain && (this.isAiming || this.hipFireTimer > 0);
    activeInput.duelStance = this.mode === 'duel' && this.combat.duel.phase === 'tension';

    // Update Mustang Horse & Rider (or Boarding Cutscene / Smooth Passenger Coach ride!)
    const horseResult = this.horse.update(
      scaledDt,
      this.elapsed,
      this.rider.mounted && !this.boardedTrain && !this.trainBoardingActive && this.mode === 'playing',
      activeInput,
      this.world.colliders
    );

    if (horseResult.hoofStrike) {
      this.audio.playHoofbeat(horseResult.hoofSurface, horseResult.hoofIntensity);
      if (this.horse.waterDepth > 0.08) {
        this.particles.emitWaterSplash(
          this.horse.position.x,
          WATER_LEVEL,
          this.horse.position.z,
          horseResult.hoofIntensity
        );
      } else {
        this.particles.emitHoofDust(
          this.horse.position.x,
          this.horse.position.y,
          this.horse.position.z,
          horseResult.hoofIntensity
        );
      }
    }
    if (horseResult.skidDust) {
      this.particles.emitHoofDust(this.horse.position.x, this.horse.position.y, this.horse.position.z, 1.4);
    }

    if (this.trainBoardingActive) {
      this.updateTrainBoardingCutscene(rawDt);
    } else if (this.boardedTrain) {
      this.rider.group.visible = false;
      const boardPos = this.world.railway.getPassengerBoardingPos(this.trainBoardingBoardTmp);
      const speedRatio = Math.min(1, this.world.railway.currentSpeed / 108);
      this.rider.updateBoarded(boardPos, this.world.railway.trainHeading, this.elapsed, speedRatio);
    } else {
      this.rider.group.visible = true;
      this.rider.update(scaledDt, this.elapsed, this.horse, this.camYaw, activeInput, this.world.colliders);
    }

    // Periodic swimming & brisk river-wading water splashes + foam rings
    if (!this.boardedTrain && !this.trainBoardingActive) {
      this.swimSplashTimer = Math.max(0, this.swimSplashTimer - scaledDt);
      if (this.rider.mounted && this.horse.isSwimming) {
        if (this.swimSplashTimer <= 0) {
          const horseSpd = Math.abs(this.horse.speed);
          this.particles.emitWaterSplash(
            this.horse.position.x,
            WATER_LEVEL,
            this.horse.position.z,
            0.85 + Math.min(0.85, horseSpd / 6.5)
          );
          this.world.addWaterRipple(this.horse.position.x, this.horse.position.z, 0.7);
          this.swimSplashTimer = horseSpd > 1.2 ? 0.22 : 0.48;
        }
      } else if (!this.rider.mounted && this.rider.isSwimming) {
        if (this.swimSplashTimer <= 0) {
          const moving = activeInput.forward || activeInput.backward || activeInput.left || activeInput.right;
          this.particles.emitWaterSplash(
            this.rider.position.x,
            WATER_LEVEL,
            this.rider.position.z,
            moving ? (activeInput.sprintHeld ? 1.15 : 0.85) : 0.55
          );
          this.world.addWaterRipple(this.rider.position.x, this.rider.position.z, 0.55);
          this.swimSplashTimer = moving ? (activeInput.sprintHeld ? 0.2 : 0.3) : 0.58;
        }
      } else if (
        !this.rider.mounted &&
        this.rider.waterDepth > 0.14 &&
        (activeInput.forward || activeInput.backward || activeInput.left || activeInput.right)
      ) {
        if (this.swimSplashTimer <= 0) {
          this.particles.emitWaterSplash(
            this.rider.position.x,
            WATER_LEVEL,
            this.rider.position.z,
            activeInput.sprintHeld ? 0.85 : 0.55
          );
          this.world.addWaterRipple(this.rider.position.x, this.rider.position.z, 0.55);
          this.swimSplashTimer = activeInput.sprintHeld ? 0.24 : 0.36;
        }
      }
    }

    // Check Train Collision & Ragdoll Impact Physics when NOT boarded or boarding!
    const activeWorldPos = this.rider.mounted ? this.horse.position : this.rider.position;
    if (
      !this.boardedTrain &&
      !this.trainBoardingActive &&
      this.rider.ragdollTimer <= 0 &&
      this.trainHitCooldown <= 0 &&
      this.mode === 'playing'
    ) {
      const trainCol = this.world.railway.checkTrainCollision(
        activeWorldPos.x,
        activeWorldPos.y,
        activeWorldPos.z
      );
      if (trainCol.hit) {
        if (trainCol.ragdoll) {
          this.trainHitCooldown = 2.6;
          this.rider.triggerRagdoll(trainCol.impulse.x, trainCol.impulse.y, trainCol.impulse.z);
          this.combat.health = Math.max(0, this.combat.health - 36);
          this.combat.damageFlashAlpha = 1.0;
          this.camShake = 0.85;
          this.audio.playGunshot(false, false, 'coach_shotgun');
          this.particles.emitHoofDust(activeWorldPos.x, activeWorldPos.y, activeWorldPos.z, 2.2);
          this.showToast('Struck by the Steam Train!', 'Hold tight while Silas recovers.', 'crimson');
          if (this.combat.health <= 0) {
            this.mode = 'dead';
            this.emitHud();
          }
        } else {
          if (this.rider.mounted) {
            this.horse.position.x += trainCol.pushX;
            this.horse.position.z += trainCol.pushZ;
          } else {
            this.rider.position.x += trainCol.pushX;
            this.rider.position.z += trainCol.pushZ;
          }
        }
      }

      // Soft physical push-out against roaming horse-drawn frontier wagons!
      if (this.wagons) {
        const wCol = this.wagons.resolveCollision(
          activeWorldPos.x,
          activeWorldPos.z,
          this.rider.mounted ? 1.15 : 0.65
        );
        if (wCol.hit) {
          if (this.rider.mounted) {
            this.horse.position.x = wCol.x;
            this.horse.position.z = wCol.z;
          } else {
            this.rider.position.x = wCol.x;
            this.rider.position.z = wCol.z;
          }
        }
      }
    }

    // Update Camera (Chase / Over-the-shoulder Aim / Cinema Mode / Duel Standoff)
    this.updateCamera(rawDt);

    // Update Combat, Enemies & Dead Eye
    const playerWorldPos = this.rider.mounted ? this.horse.position : this.rider.position;
    const shopZone = getShopZoneAt(playerWorldPos.x, playerWorldPos.z, this.world.indoorZones);
    const nextShopName = shopZone ? shopZone.shopName : null;
    if (nextShopName !== this.insideShopName) {
      this.insideShopName = nextShopName;
      if (this.insideShopName) {
        if (this.equippedSlot !== 'fists') {
          this.equippedSlot = 'fists';
          this.rider.setWeaponVisual('fists');
          this.showToast('Weapons Holstered', `Inside ${this.insideShopName}`, 'ivory');
        }
        this.rightMouseDown = false;
        this.toggleAim = false;
        this.combat.deadEyeActive = false;
        this.combat.deadEyeFiring = false;
        if (this.weaponWheelOpen) this.weaponWheelOpen = false;
      }
      this.emitHud();
    }
    const muzzleWorldPos = this.rider.getMuzzleWorldPosition();
    this.combat.update(
      rawDt,
      scaledDt,
      this.camera,
      playerWorldPos,
      muzzleWorldPos,
      {
        onVolleyShot: (hitPt, killed) => {
          this.audio.playGunshot(false, true, this.equippedWeapon);
          this.rider.triggerShotVisual();
          this.recordGunshot(playerWorldPos.x, playerWorldPos.z);
          this.camRecoilPitch += this.reducedMotion ? 0.01 : 0.032;
          const vDir = this.volleyDirTmp.copy(hitPt).sub(muzzleWorldPos).normalize();
          this.particles.emitGunSmoke(muzzleWorldPos.x, muzzleWorldPos.y, muzzleWorldPos.z, vDir.x, vDir.y, vDir.z);
          this.particles.emitBloodSplatter(hitPt.x, hitPt.y, hitPt.z, vDir.x, vDir.y, vDir.z, true);
          this.shutterRayOrigin.copy(muzzleWorldPos);
          this.shutterRayDir.copy(vDir);
          const volleyDist = Math.min(160, muzzleWorldPos.distanceTo(hitPt));
          if (volleyDist > 0.5) {
            this.tryHitTrainShutter(this.shutterRayOrigin, this.shutterRayDir, volleyDist, muzzleWorldPos);
            this.tryHitWaterSurface(
              this.shutterRayOrigin,
              this.shutterRayDir,
              volleyDist + 0.35,
              this.equippedWeapon === 'coach_shotgun'
            );
          }
          if (killed) {
            const reward = killed.boss ? 120 : 35;
            this.money += reward;
            this.showToast(`Bounty Collected +$${reward}`, killed.name, 'brass');
          }
        },
        onAutoMark: () => {
          this.audio.playDeadEyeMark();
        },
        onEnemyShot: (ePos, hitPlayer) => {
          this.audio.playGunshot(true, false, 'carbine');
          this.recordGunshot(ePos.x, ePos.z);
          if (hitPlayer) {
            this.camShake = Math.max(this.camShake, this.reducedMotion ? 0.08 : 0.35);
            const hitDir = playerWorldPos.clone().sub(ePos).normalize();
            this.particles.emitBloodSplatter(
              playerWorldPos.x,
              playerWorldPos.y + 1.35,
              playerWorldPos.z,
              hitDir.x,
              0.2,
              hitDir.z,
              false
            );
          }
        },
        onDuelBell: () => {
          this.audio.playDuelBell();
          this.audio.playDeadEyeEnter();
        },
        onPlayerDied: () => {
          this.mode = 'dead';
          this.combat.deadEyeActive = false;
          this.combat.deadEyeFiring = false;
          this.emitHud();
        },
      },
      this.duelFocusHeld,
      this.world.colliders,
      this.world.raycastSolidOcclusion
    );
    this.syncReloadAudio();

    // Update Twin-Track Opposite-Direction 3x Express Steam Trains (Stations + Realistic train.mp3 Audio + Steam + Bells/Whistles)
    const trainEvt = this.world.railway.update(scaledDt, playerWorldPos, this.syncTrainLightingCtx());
    for (let si = 0; si < trainEvt.smokePositions.length; si++) {
      const sp = trainEvt.smokePositions[si];
      this.particles.emitTrainSteam(sp.pos.x, sp.pos.y, sp.pos.z, sp.speedRatio);
    }
    for (let wi = 0; wi < trainEvt.wheelSteams.length; wi++) {
      const ws = trainEvt.wheelSteams[wi];
      this.particles.emitTrainWheelSteam(ws.pos.x, ws.pos.y, ws.pos.z, ws.dir.x, ws.dir.z);
    }
    this.audio.updateTrainAudio(
      rawDt,
      trainEvt.distanceToPlayer,
      trainEvt.speedRatio,
      this.boardedTrain,
      this.mode === 'playing'
    );
    if (trainEvt.whistleBlow) {
      this.audio.playTrainWhistle(trainEvt.distanceToPlayer, this.boardedTrain);
    }
    if (trainEvt.hissTrigger) {
      this.audio.playTrainHiss(trainEvt.distanceToPlayer, this.boardedTrain);
    }
    if (trainEvt.bellRing && trainEvt.distanceToPlayer < 280) {
      this.audio.playDuelBell();
    }
    this.audio.updateHorseGallop(
      rawDt,
      Math.abs(this.horse.speed),
      21.8,
      this.mode === 'playing' &&
        this.rider.mounted &&
        !this.boardedTrain &&
        !this.trainBoardingActive &&
        !photoFrozen,
      this.horse.isSwimming
    );

    this.wagons?.update(
      scaledDt,
      playerWorldPos,
      this.world.railway.getTrainHudPoses(),
      this.syncWagonWorldCtx()
    );
    const npcEvt = this.npcs.update(
      scaledDt,
      this.elapsed,
      playerWorldPos,
      this.world.colliders,
      this.world.railway.getStoppedTrainDoors(),
      this.syncNpcWorldCtx()
    );
    if (npcEvt.playPianoNote) {
      this.audio.playSaloonPianoNote();
    }

    // Live In-Range NPC Interaction Prompt & Side Quest Completion Tracking
    const rawNpcPrompt =
      this.mode === 'playing' &&
      !this.boardedTrain &&
      !this.trainBoardingActive &&
      !this.photoMode &&
      !this.weaponWheelOpen &&
      !this.npcs.activeNpcId
        ? this.npcs.getNearbyNpcOptions(playerWorldPos.x, playerWorldPos.z, 4.8)
        : null;
    if (rawNpcPrompt && rawNpcPrompt.options.length > 0) {
      if (rawNpcPrompt.npcId !== this.nearbyNpcId) {
        this.nearbyNpcId = rawNpcPrompt.npcId;
        this.nearbyNpcSelectedIdx = 0;
      } else if (this.nearbyNpcSelectedIdx >= rawNpcPrompt.options.length) {
        this.nearbyNpcSelectedIdx = 0;
      }
      this.nearbyNpcPromptScratch.npcId = rawNpcPrompt.npcId;
      this.nearbyNpcPromptScratch.npcName = rawNpcPrompt.npcName;
      this.nearbyNpcPromptScratch.roleLabel = rawNpcPrompt.roleLabel;
      this.nearbyNpcPromptScratch.personality = rawNpcPrompt.personality;
      this.nearbyNpcPromptScratch.options = rawNpcPrompt.options;
      this.nearbyNpcPromptScratch.selectedIndex = this.nearbyNpcSelectedIdx;
      this.nearbyNpcPrompt = this.nearbyNpcPromptScratch;
    } else if (this.nearbyNpcPrompt !== null) {
      this.nearbyNpcPrompt = null;
      this.nearbyNpcId = null;
      this.nearbyNpcSelectedIdx = 0;
    }

    if (this.activeSideQuest && !this.activeSideQuest.completed) {
      const qDist = Math.hypot(
        playerWorldPos.x - this.activeSideQuest.targetX,
        playerWorldPos.z - this.activeSideQuest.targetZ
      );
      if (qDist < 18) {
        const reward = this.activeSideQuest.reward;
        const qTitle = this.activeSideQuest.title;
        const qLabel = this.activeSideQuest.targetLabel;
        this.money += reward;
        this.audio.playWesternChord();
        this.activeSideQuest = null;
        if (this.customWaypoint && this.customWaypoint.label === qLabel) {
          this.customWaypoint = null;
        }
        this.showToast(`Quest Completed (+$${reward})`, `${qTitle} · Balance: $${this.money}`, 'brass');
        this.saveNow();
        this.emitHud();
      }
    }

    // Campaign progression & ambient audio
    this.updateCampaignTriggers();

    const nearCamp = playerWorldPos.distanceTo(this.world.campfirePos) < 26;
    this.audio.updateAmbience(
      rawDt,
      this.elapsed,
      this.combat.deadEyeActive,
      Math.min(1, Math.abs(this.horse.speed) / 21.8) + (this.weather === 'dust' ? 0.55 : 0),
      nearCamp,
      this.mode === 'playing',
      npcEvt.nearPianist,
      false
    );

    this.particles.update(scaledDt);
    const worldEvt = this.world.update(
      rawDt,
      this.elapsed,
      this.dayTimeHours,
      this.weather,
      playerWorldPos,
      this.camera.position
    );
    this.currentWetness = worldEvt.wetness;
    this.horse.setWetness(this.currentWetness);
    if (worldEvt.thunderClap) {
      this.audio.playThunder();
    }
    this.rider.setBlobShadowVisible(!this.renderer.shadowMap.enabled);
    this.updateCameraCulling();
    this.renderFrameWithRtx();

    // Record live CPU simulation + submission time (ms) for CPU vs GPU bottleneck profiling!
    const cpuFrameMs = performance.now() - cpuStart;
    this.cpuTimeSmoothed = this.cpuTimeSmoothed * 0.9 + cpuFrameMs * 0.1;

    // Periodic auto-save during free play
    this.autoSaveTimer += rawDt;
    if (this.autoSaveTimer >= 18 && this.mode === 'playing') {
      this.autoSaveTimer = 0;
      this.saveNow();
    }

    // Emit zero-allocation native-FPS telemetry for Compass, Mini-Map & Live Frame-Time Profiler!
    this.emitFastHud(playerWorldPos);

    this.tickHud(rawDt);
    this.scheduleNextFrame(cpuFrameMs);
  };

  private emitFastHud(playerWorldPos: THREE.Vector3) {
    if (this.fastHudListeners.size === 0) return;
    const obj = getObjectiveForState(this.chapter, this.missionStage);
    this.fastTrainPos.x = this.world.railway.trainWorldPos.x;
    this.fastTrainPos.z = this.world.railway.trainWorldPos.z;
    this.fastTrainPos.heading = this.world.railway.trainHeading;
    const f = this.fastHudFrame;
    f.playerX = playerWorldPos.x;
    f.playerZ = playerWorldPos.z;
    f.playerHeading = this.rider.mounted ? this.horse.heading : this.rider.heading;
    const activeCamYaw = this.photoMode ? this.photoCamYaw : this.camYaw;
    f.cameraHeading = activeCamYaw;
    f.cameraYaw = activeCamYaw;
    f.horseX = this.horse.position.x;
    f.horseZ = this.horse.position.z;
    f.mounted = this.rider.mounted;
    f.trainPos = this.fastTrainPos;
    f.trainPositions = this.world.railway.getTrainHudPoses();
    f.objectiveTarget = obj.target;
    f.customWaypoint = this.customWaypoint;
    f.enemies = this.combat.getRadarDots();
    f.npcs = this.npcs.getRadarDots();
    f.fps = Math.round(this.fpsSmoothed);
    f.frameTimeMs = Number(this.frameTimeSmoothed.toFixed(1));
    f.cpuTimeMs = Number(this.cpuTimeSmoothed.toFixed(1));
    f.activeResScale = Number(this.appliedResScale.toFixed(2));
    f.photoMode = this.photoMode;
    f.photoCamX = Math.round(this.photoCamPos.x);
    f.photoCamY = Math.round(this.photoCamPos.y);
    f.photoCamZ = Math.round(this.photoCamPos.z);
    f.photoSpeedMps = Math.round(this.photoCurrentSpeed > 1 ? this.photoCurrentSpeed : this.photoBaseSpeed);
    this.fastHudListeners.forEach((fn) => fn(f));
  }

  /**
   * Fast Free-Fly Exploration Camera for Basic Photo Mode (WASD fly, Space/C up-down, Shift boost, Scroll speed!)
   */
  private updatePhotoCamera(dt: number) {
    const keyTurnSpeed = 1.95;
    if (this.keys.has('ArrowLeft')) this.photoCamYaw += keyTurnSpeed * dt;
    if (this.keys.has('ArrowRight')) this.photoCamYaw -= keyTurnSpeed * dt;
    if (this.keys.has('ArrowUp')) {
      this.photoCamPitch = THREE.MathUtils.clamp(this.photoCamPitch - 1.35 * dt, -1.48, 1.48);
    }
    if (this.keys.has('ArrowDown')) {
      this.photoCamPitch = THREE.MathUtils.clamp(this.photoCamPitch + 1.35 * dt, -1.48, 1.48);
    }

    const sinY = Math.sin(this.photoCamYaw);
    const cosY = Math.cos(this.photoCamYaw);
    const cosP = Math.cos(this.photoCamPitch);
    const sinP = Math.sin(this.photoCamPitch);

    // Full 3D look-aligned forward vector + horizontal right vector
    const fwdX = -sinY * cosP;
    const fwdY = -sinP;
    const fwdZ = -cosY * cosP;
    const rightX = cosY;
    const rightZ = -sinY;

    let vx = 0;
    let vy = 0;
    let vz = 0;
    if (this.keys.has('KeyW')) {
      vx += fwdX;
      vy += fwdY;
      vz += fwdZ;
    }
    if (this.keys.has('KeyS')) {
      vx -= fwdX;
      vy -= fwdY;
      vz -= fwdZ;
    }
    if (this.keys.has('KeyD')) {
      vx += rightX;
      vz += rightZ;
    }
    if (this.keys.has('KeyA')) {
      vx -= rightX;
      vz -= rightZ;
    }
    if (this.keys.has('Space')) {
      vy += 1;
    }
    if (this.keys.has('KeyC') || this.keys.has('ControlLeft')) {
      vy -= 1;
    }
    // Smooth Q / E Camera Roll / Tilt (-45° .. +45°)
    let tiltChanged = false;
    if (this.keys.has('KeyQ')) {
      this.photoState.rollDeg = THREE.MathUtils.clamp(this.photoState.rollDeg + 42 * dt, -45, 45);
      tiltChanged = true;
    }
    if (this.keys.has('KeyE')) {
      this.photoState.rollDeg = THREE.MathUtils.clamp(this.photoState.rollDeg - 42 * dt, -45, 45);
      tiltChanged = true;
    }
    if (tiltChanged) {
      this.hudEmitTimer = Math.max(this.hudEmitTimer, 0.08);
    }

    // Half non-sprinting speed (60 m/s) for fine micro-adjustments; identical ultra-fast Shift sprint (60 * 15.6 = 936 m/s)!
    const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 15.6 : 1.0;
    const slow = this.keys.has('AltLeft') || this.keys.has('AltRight') ? 0.22 : 1.0;
    const targetSpeed = this.photoBaseSpeed * boost * slow;

    const mag = Math.hypot(vx, vy, vz);
    if (mag > 0.001) {
      vx = (vx / mag) * targetSpeed;
      vy = (vy / mag) * targetSpeed;
      vz = (vz / mag) * targetSpeed;
      this.photoCurrentSpeed = targetSpeed;
    } else {
      this.photoCurrentSpeed = 0;
    }

    const maxBound = WORLD_HALF - 16;
    this.photoCamPos.x = THREE.MathUtils.clamp(this.photoCamPos.x + vx * dt, -maxBound, maxBound);
    this.photoCamPos.z = THREE.MathUtils.clamp(this.photoCamPos.z + vz * dt, -maxBound, maxBound);
    const minY = groundHeightAt(this.photoCamPos.x, this.photoCamPos.z, this.photoCamPos.y) + 0.55;
    this.photoCamPos.y = THREE.MathUtils.clamp(this.photoCamPos.y + vy * dt, minY, 900);

    this.camera.position.copy(this.photoCamPos);
    this.camTmpLook.set(
      this.photoCamPos.x + fwdX * 40,
      this.photoCamPos.y + fwdY * 40,
      this.photoCamPos.z + fwdZ * 40
    );
    this.camera.lookAt(this.camTmpLook);
    if (Math.abs(this.photoState.rollDeg) > 0.01) {
      this.camera.rotateZ(THREE.MathUtils.degToRad(this.photoState.rollDeg));
    }
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.photoState.fov, 10, dt);
    this.camera.updateProjectionMatrix();
  }

  /**
   * Smooth 2.85s 3D Train Boarding Cutscene: Silas walks to the coach steps & climbs aboard while
   * the camera sweeps smoothly upward into the free-look Overhead Cinematic Train Camera!
   */
  private updateTrainBoardingCutscene(dt: number) {
    this.trainBoardingTimer += dt;
    const t = THREE.MathUtils.clamp(this.trainBoardingTimer / this.trainBoardingDuration, 0, 1);

    const stepPos = this.world.railway.getPassengerStepApproachPos(
      this.trainBoardingStartPos,
      this.trainBoardingApproachTmp
    );
    const boardPos = this.world.railway.getPassengerBoardingPos(this.trainBoardingBoardTmp);

    if (t < 0.56) {
      // Phase 1: Silas walks briskly from platform/ground to the coach side boarding steps
      this.rider.group.visible = true;
      const u = THREE.MathUtils.smoothstep(t / 0.56, 0, 1);
      this.trainBoardingRiderTmp.lerpVectors(this.trainBoardingStartPos, stepPos, u);
      const walkHeading = Math.atan2(
        -(stepPos.x - this.trainBoardingStartPos.x),
        -(stepPos.z - this.trainBoardingStartPos.z)
      );
      this.rider.updateBoardingWalk(dt, this.trainBoardingRiderTmp, walkHeading, false);
    } else {
      // Phase 2: Silas climbs up the side steps and steps cleanly inside the passenger coach!
      const u = THREE.MathUtils.smoothstep((t - 0.56) / 0.44, 0, 1);
      this.trainBoardingRiderTmp.lerpVectors(stepPos, boardPos, u);
      this.trainBoardingRiderTmp.y += Math.sin(u * Math.PI) * 0.28; // crisp step-up arc
      const climbHeading = Math.atan2(-(boardPos.x - stepPos.x), -(boardPos.z - stepPos.z));
      const finalHeading = this.world.railway.trainHeading;
      let diff = finalHeading - climbHeading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const blendedHeading = climbHeading + diff * THREE.MathUtils.smoothstep(u, 0.55, 1.0);
      this.rider.updateBoardingWalk(dt, this.trainBoardingRiderTmp, blendedHeading, true);
      // Once Silas passes through the coach doorway into the sealed interior, hide the exterior model
      this.rider.group.visible = t < 0.86;
    }

    if (t >= 1.0) {
      this.trainBoardingActive = false;
      this.boardedTrain = true;
      this.rider.group.visible = false;
      this.emitHud();
    }
  }

  private updateCamera(dt: number) {
    this.camRecoilPitch = THREE.MathUtils.damp(this.camRecoilPitch, 0, 12, dt);
    this.camShake = THREE.MathUtils.damp(this.camShake, 0, 11, dt);

    // 1. Live Train Boarding Cutscene Camera (sweeps from low platform view up to Overhead Panoramic Train Camera!)
    if (this.trainBoardingActive) {
      const t = THREE.MathUtils.clamp(this.trainBoardingTimer / this.trainBoardingDuration, 0, 1);
      const focus = this.world.railway.getTrainPanoramicFocus(this.trainBoardingFocusTmp);
      const boardPos = this.world.railway.getPassengerBoardingPos(this.trainBoardingBoardTmp);

      // Compute exact end overhead camera position so handoff to boarded free-look has ZERO snap!
      const endDist = Math.max(18.0, 28.5 * this.camZoomCurrent);
      const sinY = Math.sin(this.camYaw);
      const cosY = Math.cos(this.camYaw);
      const cosP = Math.cos(this.camPitch);
      const sinP = Math.sin(this.camPitch);
      const endPosX = focus.x + sinY * cosP * endDist;
      const endPosZ = focus.z + cosY * cosP * endDist;
      const endPosY = Math.max(
        focus.y + 5.6 + sinP * endDist,
        groundHeightAt(endPosX, endPosZ, focus.y + 4.0) + 2.5
      );

      // Mid-cutscene dramatic low platform angle watching Silas climb the coach steps
      const rightX = Math.cos(this.world.railway.trainHeading);
      const rightZ = -Math.sin(this.world.railway.trainHeading);
      const toStartDot =
        (this.trainBoardingStartPos.x - boardPos.x) * rightX +
        (this.trainBoardingStartPos.z - boardPos.z) * rightZ;
      const side = toStartDot >= 0 ? 1 : -1;
      const midPosX = boardPos.x + rightX * side * 6.8 + Math.sin(this.world.railway.trainHeading) * 3.8;
      const midPosY = boardPos.y + 2.1;
      const midPosZ = boardPos.z + rightZ * side * 6.8 + Math.cos(this.world.railway.trainHeading) * 3.8;

      if (t < 0.48) {
        const u = THREE.MathUtils.smoothstep(t / 0.48, 0, 1);
        this.camCurrentPos.set(
          THREE.MathUtils.lerp(this.trainBoardingCamStart.x, midPosX, u),
          THREE.MathUtils.lerp(this.trainBoardingCamStart.y, midPosY, u),
          THREE.MathUtils.lerp(this.trainBoardingCamStart.z, midPosZ, u)
        );
        this.camCurrentLook.lerpVectors(
          this.trainBoardingCamStartLook,
          this.camTmpLook.set(this.rider.position.x, this.rider.position.y + 1.35, this.rider.position.z),
          u
        );
      } else {
        const u = THREE.MathUtils.smoothstep((t - 0.48) / 0.52, 0, 1);
        this.camCurrentPos.set(
          THREE.MathUtils.lerp(midPosX, endPosX, u),
          THREE.MathUtils.lerp(midPosY, endPosY, u),
          THREE.MathUtils.lerp(midPosZ, endPosZ, u)
        );
        this.camCurrentLook.set(
          THREE.MathUtils.lerp(this.rider.position.x, focus.x, u),
          THREE.MathUtils.lerp(this.rider.position.y + 1.4, focus.y + 2.8, u),
          THREE.MathUtils.lerp(this.rider.position.z, focus.z, u)
        );
      }
      this.camera.position.copy(this.camCurrentPos);
      this.camera.lookAt(this.camCurrentLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, Math.min(72, this.videoSettings.baseFov + 6), 5, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    // 2. Free-Look Overhead Cinematic Train Camera when riding aboard either wide 13-car Express Train!
    if (this.boardedTrain && this.mode === 'playing') {
      this.camZoomCurrent = THREE.MathUtils.damp(this.camZoomCurrent, this.camZoom, 8, dt);
      const focus = this.world.railway.getTrainPanoramicFocus(this.trainBoardingFocusTmp);
      const dist = Math.max(18.0, 28.5 * this.camZoomCurrent);
      const sinY = Math.sin(this.camYaw);
      const cosY = Math.cos(this.camYaw);
      const cosP = Math.cos(this.camPitch);
      const sinP = Math.sin(this.camPitch);

      const desiredX = focus.x + sinY * cosP * dist;
      const desiredZ = focus.z + cosY * cosP * dist;
      const groundAtCam = groundHeightAt(desiredX, desiredZ, focus.y + 4.0);
      const desiredY = Math.max(focus.y + 5.6 + sinP * dist, groundAtCam + 2.5);

      this.camCurrentPos.set(
        THREE.MathUtils.damp(this.camCurrentPos.x, desiredX, 7.5, dt),
        THREE.MathUtils.damp(this.camCurrentPos.y, desiredY, 7.5, dt),
        THREE.MathUtils.damp(this.camCurrentPos.z, desiredZ, 7.5, dt)
      );
      this.camCurrentLook.set(
        THREE.MathUtils.damp(this.camCurrentLook.x, focus.x, 9, dt),
        THREE.MathUtils.damp(this.camCurrentLook.y, focus.y + 2.8, 9, dt),
        THREE.MathUtils.damp(this.camCurrentLook.z, focus.z, 9, dt)
      );
      this.camera.position.copy(this.camCurrentPos);
      this.camera.lookAt(this.camCurrentLook);
      this.camera.fov = THREE.MathUtils.damp(
        this.camera.fov,
        Math.min(115, this.videoSettings.baseFov + 6),
        5,
        dt
      );
      this.camera.updateProjectionMatrix();
      return;
    }

    // High-Noon Duel dramatic low-angle holster-shoulder framing
    if (this.mode === 'duel') {
      const rx = this.rider.position.x;
      const ry = this.rider.position.y;
      const rz = this.rider.position.z;
      if (this.combat.duel.phase === 'tension') {
        const desiredPos = this.camTmpPos.set(rx + 1.35, ry + 1.25, rz + 2.45);
        const desiredLook = this.camTmpLook.set(115, groundHeightAt(115, -48.5) + 1.45, -48.5);
        this.camCurrentPos.lerp(desiredPos, Math.min(1, dt * 6));
        this.camCurrentLook.lerp(desiredLook, Math.min(1, dt * 6));
        this.camera.position.copy(this.camCurrentPos);
        this.camera.lookAt(this.camCurrentLook);
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 40, 6, dt);
        this.camera.updateProjectionMatrix();
        return;
      } else {
        // Draw phase: tight over-the-shoulder aiming toward Mercer
        const desiredPos = this.camTmpPos.set(rx + 0.72, ry + 1.62, rz + 1.65);
        this.camCurrentPos.lerp(desiredPos, Math.min(1, dt * 10));
        this.camera.position.copy(this.camCurrentPos);
        const pitch = this.camPitch - this.camRecoilPitch;
        const lookDist = 30;
        this.camCurrentLook.set(
          desiredPos.x - Math.sin(this.camYaw) * Math.cos(pitch) * lookDist,
          desiredPos.y - Math.sin(pitch) * lookDist,
          desiredPos.z - Math.cos(this.camYaw) * Math.cos(pitch) * lookDist
        );
        this.camera.lookAt(this.camCurrentLook);
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 42, 8, dt);
        this.camera.updateProjectionMatrix();
        return;
      }
    }

    const focusPos = this.rider.mounted ? this.horse.position : this.rider.position;
    const focusY = this.rider.mounted ? focusPos.y + 2.15 : focusPos.y + 1.55;

    // Free 360° camera look while riding horseback! (No forced auto-rotate behind horse!)

    // Cinema Mode sweeping cinematic angles!
    if (this.cinemaMode && !this.isAiming) {
      this.cinemaSwitchTimer += dt;
      if (this.cinemaSwitchTimer > 7.5) {
        this.cinemaSwitchTimer = 0;
        this.cinemaAngleIndex = (this.cinemaAngleIndex + 1) % 3;
      }
      const h = this.rider.mounted ? this.horse.heading : this.rider.heading;
      let offsetX = 0;
      let offsetY = 3.2;
      let offsetZ = 0;
      if (this.cinemaAngleIndex === 0) {
        // Wide side-sweeping western tracking shot
        const side = h + Math.PI * 0.42;
        offsetX = Math.sin(side) * 9.5;
        offsetZ = Math.cos(side) * 9.5;
        offsetY = 2.6;
      } else if (this.cinemaAngleIndex === 1) {
        // Low dramatic hoof-level 3/4 front-quarter silhouette
        const front = h + Math.PI * 0.78;
        offsetX = Math.sin(front) * 7.8;
        offsetZ = Math.cos(front) * 7.8;
        offsetY = 1.1;
      } else {
        // High sweeping vista overlook behind rider
        offsetX = Math.sin(h - 0.35) * 12.5;
        offsetZ = Math.cos(h - 0.35) * 12.5;
        offsetY = 5.4;
      }
      const tx = focusPos.x + offsetX;
      const tz = focusPos.z + offsetZ;
      const ty = Math.max(groundHeightAt(tx, tz, focusPos.y + 1.0) + 1.0, focusPos.y + offsetY);
      this.camCurrentPos.set(
        THREE.MathUtils.damp(this.camCurrentPos.x, tx, 4.2, dt),
        THREE.MathUtils.damp(this.camCurrentPos.y, ty, 4.2, dt),
        THREE.MathUtils.damp(this.camCurrentPos.z, tz, 4.2, dt)
      );
      this.camCurrentLook.set(
        THREE.MathUtils.damp(this.camCurrentLook.x, focusPos.x, 6, dt),
        THREE.MathUtils.damp(this.camCurrentLook.y, focusY, 6, dt),
        THREE.MathUtils.damp(this.camCurrentLook.z, focusPos.z, 6, dt)
      );
      this.camera.position.copy(this.camCurrentPos);
      this.camera.lookAt(this.camCurrentLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 44, 5, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    // Standard Chase vs Over-the-Shoulder Aiming Camera (smooth scroll-wheel zoom!)
    this.camZoomCurrent = THREE.MathUtils.damp(this.camZoomCurrent, this.camZoom, 10, dt);
    const aiming = this.isAiming;
    const indoors = !this.rider.mounted && isInsideIndoorZone(focusPos.x, focusPos.z, this.world.indoorZones) !== null;
    const baseDist = aiming
      ? this.rider.mounted
        ? 3.0
        : 2.15
      : indoors
      ? 2.75
      : this.rider.mounted
      ? 6.4
      : 4.2;
    const dist = aiming
      ? baseDist
      : indoors
      ? THREE.MathUtils.clamp(baseDist * this.camZoomCurrent, 1.8, 3.6)
      : baseDist * this.camZoomCurrent;
    const shoulderOffset = aiming ? 0.82 : indoors ? 0.38 : 0.42;
    const effectivePitch = this.camPitch - this.camRecoilPitch;

    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    const cosP = Math.cos(effectivePitch);
    const sinP = Math.sin(effectivePitch);

    const rightX = cosY;
    const rightZ = -sinY;

    const desiredX = focusPos.x + sinY * cosP * dist + rightX * shoulderOffset;
    const desiredZ = focusPos.z + cosY * cosP * dist + rightZ * shoulderOffset;
    let desiredY = focusY + sinP * dist + (aiming ? 0.12 : indoors ? 0.2 : 0.55);

    // Pass player elevation as currentY so camera NEVER snaps up onto overhead station footbridges!
    const groundAtCam = groundHeightAt(desiredX, desiredZ, focusPos.y + 0.85);
    desiredY = Math.max(desiredY, groundAtCam + 0.75);
    if (indoors) {
      desiredY = Math.min(desiredY, focusPos.y + 3.4);
    }

    // Godot SpringArm3D + RayCast3D Anti-Wall-Clip Camera (center ray + ±0.34m horizontal whiskers!)
    this.camPivotTmp.set(focusPos.x, focusY, focusPos.z);
    this.camDesiredTmp.set(desiredX, desiredY, desiredZ);
    const targetDist = this.camPivotTmp.distanceTo(this.camDesiredTmp);
    let nearestHitDist = targetDist;
    let obstructed = false;

    if (targetDist > 0.2) {
      this.camWhiskerRightTmp.set(rightX * 0.34, 0, rightZ * 0.34);

      const centerHit = this.world.raycastSolidOcclusion(this.camPivotTmp, this.camDesiredTmp);
      if (centerHit) {
        const d = this.camPivotTmp.distanceTo(centerHit);
        if (d < nearestHitDist) {
          nearestHitDist = d;
          obstructed = true;
        }
      }

      this.camRayTargetTmp.copy(this.camDesiredTmp).sub(this.camWhiskerRightTmp);
      const leftHit = this.world.raycastSolidOcclusion(this.camPivotTmp, this.camRayTargetTmp);
      if (leftHit) {
        const d = this.camPivotTmp.distanceTo(leftHit);
        if (d < nearestHitDist) {
          nearestHitDist = d;
          obstructed = true;
        }
      }

      this.camRayTargetTmp.copy(this.camDesiredTmp).add(this.camWhiskerRightTmp);
      const rightHit = this.world.raycastSolidOcclusion(this.camPivotTmp, this.camRayTargetTmp);
      if (rightHit) {
        const d = this.camPivotTmp.distanceTo(rightHit);
        if (d < nearestHitDist) {
          nearestHitDist = d;
          obstructed = true;
        }
      }
    }

    const minSafeDist = obstructed ? Math.max(0.95, nearestHitDist - 0.42) : targetDist;
    if (minSafeDist < this.camSpringArmLen) {
      // Snap inward immediately on obstruction so camera NEVER clips behind walls!
      this.camSpringArmLen = minSafeDist;
    } else {
      // Smoothly extend SpringArm3D back out when clear
      this.camSpringArmLen = THREE.MathUtils.damp(this.camSpringArmLen, minSafeDist, 7.5, dt);
    }

    const armFrac = targetDist > 0.05 ? THREE.MathUtils.clamp(this.camSpringArmLen / targetDist, 0, 1) : 1;
    const safeX = THREE.MathUtils.lerp(this.camPivotTmp.x, desiredX, armFrac);
    const safeZ = THREE.MathUtils.lerp(this.camPivotTmp.z, desiredZ, armFrac);
    const safeGroundY = groundHeightAt(safeX, safeZ, focusPos.y + 0.85);
    let safeY = Math.max(THREE.MathUtils.lerp(this.camPivotTmp.y, desiredY, armFrac), safeGroundY + 0.55);
    if (indoors) {
      safeY = Math.min(safeY, focusPos.y + 3.4);
    }

    if (obstructed) {
      // Pull camera position immediately to safe side of wall without lagging behind geometry
      this.camCurrentPos.set(safeX, safeY, safeZ);
    } else {
      const dampK = aiming ? 15 : 8.5;
      this.camCurrentPos.set(
        THREE.MathUtils.damp(this.camCurrentPos.x, safeX, dampK, dt),
        THREE.MathUtils.damp(this.camCurrentPos.y, safeY, dampK, dt),
        THREE.MathUtils.damp(this.camCurrentPos.z, safeZ, dampK, dt)
      );
    }

    const lookDist = aiming ? 36 : 12;
    const targetLookX = focusPos.x - sinY * cosP * lookDist + rightX * shoulderOffset;
    const targetLookY = focusY - sinP * lookDist + (aiming ? 0.1 : 0);
    const targetLookZ = focusPos.z - cosY * cosP * lookDist + rightZ * shoulderOffset;

    this.camCurrentLook.set(
      THREE.MathUtils.damp(this.camCurrentLook.x, targetLookX, aiming ? 18 : 11, dt),
      THREE.MathUtils.damp(this.camCurrentLook.y, targetLookY, aiming ? 18 : 11, dt),
      THREE.MathUtils.damp(this.camCurrentLook.z, targetLookZ, aiming ? 18 : 11, dt)
    );

    // Subtle camera shake on gunshots/hits
    const shakeX = this.camShake > 0.01 ? (Math.random() - 0.5) * this.camShake * 0.22 : 0;
    const shakeY = this.camShake > 0.01 ? (Math.random() - 0.5) * this.camShake * 0.22 : 0;

    this.camera.position.set(
      this.camCurrentPos.x + shakeX,
      this.camCurrentPos.y + shakeY,
      this.camCurrentPos.z
    );
    this.camera.lookAt(this.camCurrentLook);

    // Subtle high-speed turn banking on horseback
    if (this.rider.mounted && !aiming && !this.reducedMotion) {
      const bankRoll = this.horse.bank * 0.22;
      this.camera.rotateZ(bankRoll);
    }

    // Dynamic FOV based on user's Video Settings Base FOV!
    const speedRatio = Math.min(1, Math.abs(this.horse.speed) / 21.8);
    const baseFov = this.videoSettings.baseFov;
    const targetFov = aiming
      ? Math.max(30, baseFov - 10)
      : this.reducedMotion
      ? baseFov
      : THREE.MathUtils.lerp(baseFov, Math.min(120, baseFov + 12), this.rider.mounted ? speedRatio : 0);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6.5, dt);
    this.camera.updateProjectionMatrix();
  }

  private showToast(title: string, detail?: string, accent: ToastNotice['accent'] = 'ivory') {
    this.toast = {
      id: ++this.toastCounter,
      title,
      detail,
      accent,
    };
    this.toastTimer = 4.2;
    this.emitHud();
  }

  exportCurrentSnapshot(slotName?: string): SaveSnapshot {
    const trainState = this.world.railway.exportTrainState();
    return {
      version: SAVE_VERSION,
      gameVersion: CURRENT_GAME_VERSION,
      savedAt: Date.now(),
      slotName,
      chapter: this.chapter,
      missionStage: this.missionStage,
      playerX: this.rider.mounted ? this.horse.position.x : this.rider.position.x,
      playerZ: this.rider.mounted ? this.horse.position.z : this.rider.position.z,
      playerHeading: this.rider.heading,
      horseX: this.horse.position.x,
      horseZ: this.horse.position.z,
      horseHeading: this.horse.heading,
      mounted: this.rider.mounted,
      boardedTrain: this.boardedTrain,
      boardedTrainIndex: trainState.boardedTrainIndex,
      trainSnapshots: trainState.trains,
      npcSnapshot: this.npcs.exportNpcState(),
      wagonSnapshots: this.wagons.exportWagonState(),
      customWaypoint: this.customWaypoint ? { ...this.customWaypoint } : null,
      activeSideQuest: this.activeSideQuest ? { ...this.activeSideQuest } : null,
      health: this.combat.health,
      horseStamina: this.horse.stamina,
      horseCalmness: this.horse.calmness,
      deadEye: this.combat.deadEye,
      bondLevel: this.horse.bondLevel,
      bondXp: this.horse.bondXp,
      discoveredRegions: Array.from(this.discoveredRegions),
      unlockedJournalIds: Array.from(this.unlockedJournalIds),
      timeOfDay: this.timeOfDay,
      muted: this.audio.muted,
      volume: this.audio.volume,
      completedDuels: Array.from(this.completedDuels),
      money: this.money,
      trainTickets: this.trainTickets,
      ownedWeapons: Array.from(this.ownedWeapons),
      equippedWeapon: this.equippedWeapon,
      equippedSlot: this.equippedSlot,
      ownedHorses: Array.from(this.ownedHorses),
      activeHorseBreed: this.activeHorseBreed,
      dayTimeHours: this.dayTimeHours,
      weather: this.weather,
      visitedInteriors: Array.from(this.visitedInteriors),
      collectedRelics: Array.from(this.collectedRelics),
      appearance: { ...this.appearance },
      pokerHandsWon: this.pokerHandsWon,
      haircutsTaken: this.haircutsTaken,
      trainRidesTaken: this.trainRidesTaken,
      npcsGreeted: this.greetedNpcIds.size,
    };
  }

  private saveNow() {
    if (this.mode === 'title' || this.readOnlyCompatSave) return;
    const snap = this.exportCurrentSnapshot();
    this.hasSaveFlag = true;
    writeSaveSnapshot(snap);
  }

  private tickHud(rawDt: number) {
    this.hudEmitTimer += rawDt;
    // Fast DOM canvas/refs handle 60 FPS compass, minimap & FPS profiler; throttle React HUD tree updates!
    const fastCombat =
      this.combat.deadEyeActive ||
      this.mode === 'duel' ||
      this.combat.hitMarkerAlpha > 0.02 ||
      this.combat.damageFlashAlpha > 0.02;
    const interval = fastCombat ? 0.045 : 0.125;
    if (this.hudEmitTimer >= interval) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
  }

  private emitHud() {
    const px = this.rider.mounted ? this.horse.position.x : this.rider.position.x;
    const pz = this.rider.mounted ? this.horse.position.z : this.rider.position.z;
    const horseDist = this.rider.mounted
      ? 0
      : Math.hypot(px - this.horse.position.x, pz - this.horse.position.z);
    const nearHorse = !this.rider.mounted && horseDist < 4.5;
    const nearHitch = this.world.hitchPoints.some((h) => Math.hypot(px - h.x, pz - h.z) < 5.5);

    const chapterMeta = CHAPTERS[this.chapter] ?? CHAPTERS[6];
    const objective = getObjectiveForState(this.chapter, this.missionStage);
    const region = nearestRegion(px, pz);
    const indoorZone = isInsideIndoorZone(px, pz, this.world.indoorZones);
    const nearbyNpc = this.npcs.findNearbyNpc(px, pz, 4.8);
    const activeDialogue = this.npcs.getActiveDialogueView();
    const nearTrainCoach =
      !this.boardedTrain && this.world.railway.isNearPassengerCoach(px, pz);

    const nearbyRelic = this.world.relics.find(
      (r) => !r.collected && Math.hypot(px - r.x, pz - r.z) < 4.0
    );
    const nearCardTable =
      !this.rider.mounted &&
      this.world.cardTables.some((t) => Math.hypot(px - t.x, pz - t.z) < 3.2);

    let contextActionHint: string | null = null;
    if (this.mode === 'playing' && !activeDialogue) {
      if (this.boardedTrain) {
        contextActionHint =
          this.world.railway.trainState === 'stopped'
            ? `Stopped at ${this.world.railway.currentStationName} · Mouse/Scroll Look Around · [E] Disembark`
            : `Aboard ${this.world.railway.getActiveTrainName()} · Mouse/Scroll Look Around · [E] Disembark`;
      } else if (nearbyRelic) {
        contextActionHint = `[E] Collect Relic: ${nearbyRelic.name} (+$45)`;
      } else if (nearCardTable) {
        contextActionHint = '[E] Sit & Play Frontier Saloon Blackjack ($15 Wager)';
      } else if (nearTrainCoach) {
        contextActionHint =
          this.trainTickets > 0
            ? `[E] Board Western Pacific Train (${this.trainTickets} Ticket)`
            : 'Buy a Train Ticket ($12) from the Station Conductor to Board';
      } else if (nearbyNpc && !this.nearbyNpcPrompt && !this.rider.mounted) {
        contextActionHint =
          nearbyNpc.promptHint ?? `[E] Talk to ${nearbyNpc.name} (${nearbyNpc.roleLabel.split(' · ')[0]})`;
      } else if (nearbyNpc && !this.nearbyNpcPrompt && this.rider.mounted) {
        contextActionHint = `[T] Talk to ${nearbyNpc.name} · [E] Dismount`;
      } else if (nearHorse) {
        contextActionHint = `[E] Mount ${this.horse.breed.name} · [B] Brush · [F] Feed · [G] Calm`;
      } else if (!this.rider.mounted && horseDist >= 4.5) {
        contextActionHint = `[H] Whistle for ${this.horse.breed.name}`;
      } else if (nearHitch && this.rider.mounted) {
        contextActionHint = '[E] Dismount at Hitching Rail · [B] Brush · [F] Feed';
      }
    }

    const completion = this.computeCompletionSummary();

    const snap: GameHudSnapshot = {
      mode: this.mode,
      ready: this.ready,
      contextLost: this.contextLost,
      hasSave: this.hasSaveFlag,
      chapter: this.chapter,
      chapterNumeral: chapterMeta.numeral,
      chapterTitle: chapterMeta.title,
      objectiveText: objective.text,
      objectiveTarget: objective.target,
      customWaypoint: this.customWaypoint,

      fps: Math.round(this.fpsSmoothed),
      frameTimeMs: Number(this.frameTimeSmoothed.toFixed(1)),
      videoSettings: { ...this.videoSettings },
      pointerLocked: this.pointerLocked,

      money: this.money,
      trainTickets: this.trainTickets,
      ownedWeapons: Array.from(this.ownedWeapons),
      equippedWeapon: this.equippedWeapon,
      equippedSlot: this.equippedSlot,
      insideShopName: this.insideShopName,
      weaponWheelOpen: this.weaponWheelOpen,
      activeShopKind: this.activeShopKind,
      activeShopName: this.activeShopName,
      ownedHorses: Array.from(this.ownedHorses),
      activeHorseBreed: this.activeHorseBreed,
      horseName: this.horse.breed.name,
      appearance: { ...this.appearance },
      completion,
      visitedInteriors: Array.from(this.visitedInteriors),
      collectedRelics: Array.from(this.collectedRelics),
      nearbyRelicName: nearbyRelic?.name ?? null,
      nearCardTable,

      dayTimeHours: this.dayTimeHours,
      clockLabel: formatFrontierClock(this.dayTimeHours),
      weather: this.weather,

      boardedTrain: this.boardedTrain,
      boardingTrainCutscene: this.trainBoardingActive,
      nearTrainCoach,
      trainState: this.world.railway.trainState,
      trainStationName: this.world.railway.currentStationName,
      photoMode: this.photoMode,
      photoSpeedMps: this.photoBaseSpeed,
      photoState: { ...this.photoState },
      ragdollActive: this.rider.ragdollTimer > 0,

      playerX: px,
      playerZ: pz,
      playerHeading: this.rider.mounted ? this.horse.heading : this.rider.heading,
      cameraHeading: this.photoMode ? this.photoCamYaw : this.camYaw,
      cameraYaw: this.photoMode ? this.photoCamYaw : this.camYaw,
      horseX: this.horse.position.x,
      horseZ: this.horse.position.z,
      horseDistance: horseDist,
      mounted: this.rider.mounted,
      nearHorse,
      nearHitch,
      indoorName: indoorZone?.name ?? null,
      region,
      discoveredRegions: Array.from(this.discoveredRegions),
      regionBanner: this.regionBanner
        ? {
            id: this.regionBanner.id,
            name: this.regionBanner.name,
            subtitle: this.regionBanner.subtitle,
            visible: true,
          }
        : null,

      trainPos: {
        x: this.world.railway.trainWorldPos.x,
        z: this.world.railway.trainWorldPos.z,
        heading: this.world.railway.trainHeading,
      },
      trainPositions: this.world.railway.getTrainHudPoses(),
      npcs: this.npcs.getRadarDots(),
      nearbyNpcName: nearbyNpc?.name ?? null,
      activeDialogue,

      gait: this.horse.gait,
      speedKmh: this.horse.speedKmh,
      horseStamina: this.horse.stamina,
      horseStaminaCore: this.horse.staminaCore,
      horseCalmness: this.horse.calmness,
      bondLevel: this.horse.bondLevel,
      bondXp: this.horse.bondXp,
      bondNextXp: this.horse.bondNextXp,
      spurPulseWindow: this.horse.spurPulseWindow,
      spurSyncStreak: this.horse.spurSyncStreak,
      whistleActive: this.horse.whistleTarget !== null,

      health: this.combat.health,
      healthCore: this.combat.healthCore,
      deadEye: this.combat.deadEye,
      deadEyeCore: this.combat.deadEyeCore,
      deadEyeActive: this.combat.deadEyeActive,
      deadEyeFiring: this.combat.deadEyeFiring,
      aiming: this.isAiming,
      ammo: this.combat.ammo,
      maxAmmo: this.combat.maxAmmo,
      reloading: this.combat.reloading,
      reloadProgress: this.combat.reloading
        ? Math.min(1, this.combat.reloadTimer / this.combat.reloadDuration)
        : 0,
      hitMarkerAlpha: this.combat.hitMarkerAlpha,
      damageFlashAlpha: this.combat.damageFlashAlpha,
      deadEyeMarks: this.combat.deadEyeActive
        ? this.combat.getProjectedDeadEyeMarks(this.camera)
        : [],
      enemies: this.combat.getRadarDots(),
      enemiesAliveCount: this.combat.aliveCount,
      duel: { ...this.combat.duel },

      cutscene: this.cutscenes.getHudView(),

      cinemaMode: this.cinemaMode,
      timeOfDay: this.timeOfDay,
      muted: this.audio.muted,
      volume: this.audio.volume,
      musicVolume: this.audio.musicVolume,
      unlockedJournalIds: Array.from(this.unlockedJournalIds),
      toast: this.toast,
      contextActionHint,
      nearbyNpcPrompt: this.nearbyNpcPrompt
        ? {
            npcId: this.nearbyNpcPrompt.npcId,
            npcName: this.nearbyNpcPrompt.npcName,
            roleLabel: this.nearbyNpcPrompt.roleLabel,
            personality: this.nearbyNpcPrompt.personality,
            options: this.nearbyNpcPrompt.options.slice(),
            selectedIndex: this.nearbyNpcPrompt.selectedIndex,
          }
        : null,
      npcSpeechSubtitle: this.npcSpeechSubtitle ? { ...this.npcSpeechSubtitle } : null,
      activeSideQuest: this.activeSideQuest ? { ...this.activeSideQuest } : null,
    };

    this.onHudUpdate(snap);
  }

  private computeCompletionSummary(): CompletionSummary {
    const regionsTotal = REGIONS.length; // 7
    const interiorsTotal = Math.max(1, this.world.indoorZones.length); // 9 walkable saloons, inns & hair saloons!
    const relicsTotal = Math.max(1, this.world.relics.length); // 12 relics
    const chaptersCompleted = Math.min(5, Math.max(0, this.chapter - 1));
    const weaponsOwned = this.ownedWeapons.size;
    const horsesOwned = this.ownedHorses.size;

    const score =
      (this.discoveredRegions.size / regionsTotal) * 20 +
      (this.visitedInteriors.size / interiorsTotal) * 20 +
      (this.collectedRelics.size / relicsTotal) * 25 +
      (chaptersCompleted / 5) * 15 +
      (weaponsOwned / 4) * 6 +
      (horsesOwned / 4) * 6 +
      (this.pokerHandsWon > 0 ? 3 : 0) +
      (this.haircutsTaken > 0 ? 2 : 0) +
      (this.trainRidesTaken > 0 ? 3 : 0);

    return {
      percent: Math.min(100, Math.round(score)),
      regionsCount: this.discoveredRegions.size,
      regionsTotal,
      interiorsCount: this.visitedInteriors.size,
      interiorsTotal,
      relicsCount: this.collectedRelics.size,
      relicsTotal,
      chaptersCompleted,
      chaptersTotal: 5,
      weaponsOwned,
      weaponsTotal: 4,
      horsesOwned,
      horsesTotal: 4,
      pokerHandsWon: this.pokerHandsWon,
      haircutsTaken: this.haircutsTaken,
      trainRidesTaken: this.trainRidesTaken,
      npcsGreeted: this.greetedNpcIds.size,
    };
  }

  getAllJournalEntries() {
    return JOURNAL_ENTRIES;
  }

  getAllRegions() {
    return REGIONS;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timerId);
    window.removeEventListener('resize', this.boundResize);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    this.renderer?.domElement.removeEventListener('mousedown', this.boundMouseDown);
    window.removeEventListener('mouseup', this.boundMouseUp);
    window.removeEventListener('mousemove', this.boundMouseMove);
    this.renderer?.domElement.removeEventListener('wheel', this.boundWheel);
    this.renderer?.domElement.removeEventListener('contextmenu', this.boundContextMenu);
    window.removeEventListener('contextmenu', this.boundWindowContextMenu);
    window.removeEventListener('blur', this.boundWindowBlur);
    this.renderer?.domElement.removeEventListener('webglcontextlost', this.boundContextLost);
    this.renderer?.domElement.removeEventListener('webglcontextrestored', this.boundContextRestored);
    window.removeEventListener('pointerdown', this.boundUnlockAudio);
    document.removeEventListener('pointerlockchange', this.boundPointerLockChange);

    this.rtx?.dispose();
    this.combat?.dispose();
    this.npcs?.dispose();
    if (this.scene) {
      this.wagons?.dispose(this.scene);
      this.particles?.dispose(this.scene);
      this.rider?.dispose(this.scene);
      this.horse?.dispose(this.scene);
    }
    this.world?.dispose();
    this.textures?.dispose();
    this.audio?.dispose();
    this.envRT?.dispose();
    this.pmrem?.dispose();
    this.renderer?.dispose();
  }
}
