import React, { useEffect, useRef, useState } from 'react';
import { CutsceneOverlay } from './components/CutsceneOverlay';
import { DialogueOverlay } from './components/DialogueOverlay';
import { FrontierMapModal } from './components/FrontierMapModal';
import { HudOverlay } from './components/HudOverlay';
import { LoadingScreen } from './components/LoadingScreen';
import { PauseMenuModal } from './components/PauseMenuModal';
import { PokerModal } from './components/PokerModal';
import { SaveLoadModal } from './components/SaveLoadModal';
import { SettingsModal } from './components/SettingsModal';
import { ShopModal } from './components/ShopModal';
import { TitleScreen } from './components/TitleScreen';
import { GameEngine } from './engine/GameEngine';
import { hasSavedJourney, listSaveSlots, loadVideoSettings } from './engine/storage';
import { REGIONS } from './engine/terrain';
import type { DesignatedShopKind, GameHudSnapshot } from './engine/types';

const INITIAL_HUD: GameHudSnapshot = {
  mode: 'title',
  ready: false,
  contextLost: false,
  hasSave: hasSavedJourney(),
  chapter: 1,
  chapterNumeral: 'Chapter I',
  chapterTitle: 'Ashes at Cinder Ridge',
  objectiveText: '',
  objectiveTarget: null,
  customWaypoint: null,
  fps: 60,
  frameTimeMs: 16.6,
  videoSettings: loadVideoSettings(),
  pointerLocked: false,
  money: 140,
  trainTickets: 1,
  ownedWeapons: ['schofield'],
  equippedWeapon: 'schofield',
  equippedSlot: 'fists',
  insideShopName: null,
  weaponWheelOpen: false,
  activeShopKind: null,
  activeShopName: null,
  ownedHorses: ['cinder_bay'],
  activeHorseBreed: 'cinder_bay',
  horseName: 'Cinder',
  appearance: { beard: 'stubble', hat: 'black_stetson' },
  completion: {
    percent: 4,
    regionsCount: 1,
    regionsTotal: 7,
    interiorsCount: 0,
    interiorsTotal: 9,
    relicsCount: 0,
    relicsTotal: 12,
    chaptersCompleted: 0,
    chaptersTotal: 5,
    weaponsOwned: 1,
    weaponsTotal: 4,
    horsesOwned: 1,
    horsesTotal: 4,
    pokerHandsWon: 0,
    haircutsTaken: 0,
    trainRidesTaken: 0,
    npcsGreeted: 0,
  },
  visitedInteriors: [],
  collectedRelics: [],
  nearbyRelicName: null,
  nearCardTable: false,
  dayTimeHours: 10.25,
  clockLabel: '10:15 AM',
  weather: 'clear',
  boardedTrain: false,
  boardingTrainCutscene: false,
  nearTrainCoach: false,
  trainState: 'moving',
  trainStationName: null,
  photoMode: false,
  photoSpeedMps: 60,
  photoState: {
    rollDeg: 0,
    fov: 62,
    exposure: 1.0,
    fogScale: 0.28,
    vignette: 18,
    letterbox: false,
    gridOverlay: false,
    filter: 'none',
    uiHidden: false,
    freezeWorld: false,
    photoFullWorld: false,
    showClouds: true,
    photoDrawDistance: 1800,
    lastSavedFile: null,
  },
  ragdollActive: false,
  playerX: REGIONS[0].x,
  playerZ: REGIONS[0].z,
  playerHeading: -0.78,
  cameraHeading: -0.78,
  horseX: REGIONS[0].x + 6,
  horseZ: REGIONS[0].z - 5,
  horseDistance: 0,
  mounted: true,
  nearHorse: false,
  nearHitch: false,
  indoorName: null,
  region: REGIONS[0],
  discoveredRegions: ['cinder_ridge'],
  regionBanner: null,
  trainPos: null,
  trainPositions: [],
  npcs: [],
  nearbyNpcName: null,
  activeDialogue: null,
  nearbyNpcPrompt: null,
  npcSpeechSubtitle: null,
  activeSideQuest: null,
  gait: 'halt',
  speedKmh: 0,
  horseStamina: 100,
  horseStaminaCore: 100,
  horseCalmness: 95,
  bondLevel: 1,
  bondXp: 15,
  bondNextXp: 100,
  spurPulseWindow: false,
  spurSyncStreak: 0,
  whistleActive: false,
  health: 100,
  healthCore: 100,
  deadEye: 100,
  deadEyeCore: 100,
  deadEyeActive: false,
  deadEyeFiring: false,
  aiming: false,
  ammo: 6,
  maxAmmo: 6,
  reloading: false,
  reloadProgress: 0,
  hitMarkerAlpha: 0,
  damageFlashAlpha: 0,
  deadEyeMarks: [],
  enemies: [],
  enemiesAliveCount: 0,
  duel: {
    active: false,
    opponentName: '',
    phase: 'tension',
    tension: 0,
    drawTimer: 1,
    prompt: '',
  },
  cutscene: null,
  cinemaMode: false,
  timeOfDay: 'noon',
  muted: false,
  volume: 0.72,
  musicVolume: 0.65,
  unlockedJournalIds: ['j_ch1'],
  toast: null,
  contextActionHint: null,
};

export function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [hud, setHud] = useState<GameHudSnapshot>(INITIAL_HUD);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [pauseStatus, setPauseStatus] = useState<string | null>(null);
  const [returnToPauseAfterSettings, setReturnToPauseAfterSettings] = useState(false);
  const [saveLoadOpen, setSaveLoadOpen] = useState(false);
  const [saveLoadMode, setSaveLoadMode] = useState<'save' | 'load'>('load');
  const [returnToPauseAfterSaveLoad, setReturnToPauseAfterSaveLoad] = useState(false);
  const [saveCount, setSaveCount] = useState(0);
  const [mapOpen, setMapOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'video' | 'ui' | 'audio' | 'controls'>('video');
  const [shopOpen, setShopOpen] = useState(false);
  const [shopKind, setShopKind] = useState<DesignatedShopKind | null>(null);
  const [shopName, setShopName] = useState<string | null>(null);
  const [pokerOpen, setPokerOpen] = useState(false);
  const [pokerSaloon, setPokerSaloon] = useState('Red Mesa Saloon');
  const [railwayPoints, setRailwayPoints] = useState<[number, number][]>([]);
  const [overheadMapCanvas, setOverheadMapCanvas] = useState<HTMLCanvasElement | null>(null);
  const [overheadMapUrl, setOverheadMapUrl] = useState<string | null>(null);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingStage, setLoadingStage] = useState('Preparing Red Mesa Territory...');
  const [loadingVisible, setLoadingVisible] = useState(true);
  const hideLoadingTimerRef = useRef<number | null>(null);

  // Ref-locked isolated WebGL lifecycle with phased Loading Screen progress
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const engine = new GameEngine(
      host,
      (snapshot) => {
        setHud(snapshot);
      },
      (shopTarget: string, designatedName?: string) => {
        setMapOpen(false);
        setSettingsOpen(false);
        setPokerOpen(false);
        setSaveLoadOpen(false);
        const resolvedKind: DesignatedShopKind =
          shopTarget === 'gunsmith' || shopTarget === 'weapons'
            ? 'gunsmith'
            : shopTarget === 'stable' || shopTarget === 'horses'
              ? 'stable'
              : shopTarget === 'barber'
                ? 'barber'
                : 'general';
        setShopKind(resolvedKind);
        setShopName(designatedName ?? null);
        setShopOpen(true);
      },
      (saloonName) => {
        setMapOpen(false);
        setSettingsOpen(false);
        setShopOpen(false);
        setSaveLoadOpen(false);
        setPokerSaloon(saloonName);
        setPokerOpen(true);
      },
      (progress, stage) => {
        if (hideLoadingTimerRef.current !== null) {
          window.clearTimeout(hideLoadingTimerRef.current);
          hideLoadingTimerRef.current = null;
        }
        setLoadingProgress(progress);
        setLoadingStage(stage);
        if (progress < 100) {
          setLoadingVisible(true);
        } else {
          setRailwayPoints(engine.getRailwayMapPoints());
          setOverheadMapCanvas(engine.getOverheadMapCanvas());
          setOverheadMapUrl(engine.getOverheadMapDataUrl());
          hideLoadingTimerRef.current = window.setTimeout(() => {
            setLoadingVisible(false);
            hideLoadingTimerRef.current = null;
          }, 360);
        }
      },
      () => {
        setPauseStatus(null);
        setPauseOpen(true);
      }
    );
    engineRef.current = engine;

    return () => {
      if (hideLoadingTimerRef.current !== null) {
        window.clearTimeout(hideLoadingTimerRef.current);
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Refresh live save slot count from Saves/ when viewing the Title Screen
  useEffect(() => {
    if (hud.mode !== 'title') return;
    let active = true;
    void listSaveSlots()
      .then((list) => {
        if (active) setSaveCount(list.length);
      })
      .catch(() => {
        // Ignore transient read errors
      });
    return () => {
      active = false;
    };
  }, [hud.mode]);

  // Pause simulation inputs & unlock mouse pointer cleanly when any modal opens
  useEffect(() => {
    const anyModal = pauseOpen || mapOpen || settingsOpen || shopOpen || pokerOpen || saveLoadOpen;
    engineRef.current?.setModalPaused(anyModal);
    if (anyModal) {
      engineRef.current?.unlockPointer();
    }
  }, [pauseOpen, mapOpen, settingsOpen, shopOpen, pokerOpen, saveLoadOpen]);

  // Global modal hotkeys (Esc Pause Menu, M Map, O Settings — shops only open at designated physical shops!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (e.code !== 'Escape') return;
      }
      if (e.code === 'KeyM' && hud.mode === 'playing' && !hud.activeDialogue) {
        e.preventDefault();
        setPauseOpen(false);
        setSettingsOpen(false);
        setSaveLoadOpen(false);
        setShopOpen(false);
        setPokerOpen(false);
        setMapOpen((prev) => !prev);
      } else if (e.code === 'KeyO' && (hud.mode === 'playing' || hud.mode === 'title')) {
        e.preventDefault();
        setPauseOpen(false);
        setMapOpen(false);
        setSaveLoadOpen(false);
        setShopOpen(false);
        setPokerOpen(false);
        setReturnToPauseAfterSettings(false);
        setSettingsTab('video');
        setSettingsOpen((prev) => !prev);
      } else if (e.code === 'Escape') {
        if (saveLoadOpen) {
          e.preventDefault();
          setSaveLoadOpen(false);
          if (returnToPauseAfterSaveLoad) {
            setReturnToPauseAfterSaveLoad(false);
            setPauseOpen(true);
          }
        } else if (settingsOpen) {
          e.preventDefault();
          setSettingsOpen(false);
          if (returnToPauseAfterSettings) {
            setReturnToPauseAfterSettings(false);
            setPauseOpen(true);
          }
        } else if (mapOpen) {
          e.preventDefault();
          setMapOpen(false);
        } else if (shopOpen) {
          e.preventDefault();
          setShopOpen(false);
        } else if (pokerOpen) {
          e.preventDefault();
          setPokerOpen(false);
        } else if (hud.weaponWheelOpen) {
          e.preventDefault();
          engineRef.current?.setWeaponWheelOpen(false);
        } else if (pauseOpen) {
          e.preventDefault();
          setPauseOpen(false);
        } else if (hud.photoMode) {
          e.preventDefault();
          engineRef.current?.togglePhotoMode(false);
        } else if (hud.mode === 'playing' && !hud.activeDialogue) {
          e.preventDefault();
          setPauseStatus(null);
          setPauseOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    hud.mode,
    hud.activeDialogue,
    hud.photoMode,
    hud.weaponWheelOpen,
    pauseOpen,
    mapOpen,
    settingsOpen,
    shopOpen,
    pokerOpen,
    saveLoadOpen,
    returnToPauseAfterSettings,
    returnToPauseAfterSaveLoad,
  ]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#14110F]">
      {/* Isolated Full-Viewport 3D WebGL Canvas (live Photo Mode color filter preview!) */}
      <div
        ref={canvasHostRef}
        className="w-full h-full"
        style={{
          filter: hud.photoMode ? GameEngine.getPhotoFilterCss(hud.photoState.filter) : undefined,
        }}
        aria-label="Red Mesa 3D Frontier Viewport"
      />

      {/* Phased Cinematic Frontier Loading Screen */}
      <LoadingScreen visible={loadingVisible} progress={loadingProgress} stage={loadingStage} />

      {/* Atmospheric Live-3D Title Screen */}
      {hud.mode === 'title' && (
        <TitleScreen
          ready={hud.ready}
          hasSave={hud.hasSave}
          saveCount={saveCount}
          muted={hud.muted}
          onContinue={() => engineRef.current?.continueJourney()}
          onNewStory={() => engineRef.current?.startNewStory()}
          onChooseSave={() => {
            setReturnToPauseAfterSaveLoad(false);
            setSaveLoadMode('load');
            setSaveLoadOpen(true);
          }}
          onOpenSettings={() => {
            setSettingsTab('video');
            setSettingsOpen(true);
          }}
          onOpenControls={() => {
            setSettingsTab('controls');
            setSettingsOpen(true);
          }}
          onToggleMute={() => engineRef.current?.setMuted(!hud.muted)}
        />
      )}

      {/* Gameplay HUD with Native-FPS Canvas Compass, Radar & [Tab] Weapon Menu */}
      <HudOverlay
        hud={hud}
        subscribeFastHud={(cb) => engineRef.current?.subscribeFastHud(cb) ?? (() => {})}
        overheadMapCanvas={overheadMapCanvas}
        onOpenMap={() => setMapOpen(true)}
        onOpenSettings={() => {
          setSettingsTab('video');
          setSettingsOpen(true);
        }}
        onSelectWeaponSlot={(slot) => engineRef.current?.selectWeaponSlot(slot)}
        onCloseWeaponWheel={() => engineRef.current?.setWeaponWheelOpen(false)}
        onToggleCinema={() => engineRef.current?.toggleCinemaMode()}
        onTogglePhotoMode={() => engineRef.current?.togglePhotoMode()}
        onUpdatePhotoState={(partial) => engineRef.current?.updatePhotoState(partial)}
        onResetPhotoState={() => engineRef.current?.resetPhotoState()}
        onCapturePhoto={async () => {
          await engineRef.current?.capturePhotoScreenshot();
        }}
        onSetTimeOfDay={(tod) => engineRef.current?.setTimeOfDay(tod)}
        onSetWeather={(w) => engineRef.current?.setWeather(w)}
        onToggleMute={() => engineRef.current?.setMuted(!hud.muted)}
        onRespawn={() => engineRef.current?.respawnAfterDeath()}
      />

      {/* Legacy Interactive NPC Dialogue Overlay (suppressed while live in-range keyboard interaction prompt is active) */}
      {!hud.nearbyNpcPrompt && (
        <DialogueOverlay
          dialogue={hud.activeDialogue}
          onSelect={(optId) => engineRef.current?.selectDialogueOption(optId)}
          onClose={() => engineRef.current?.closeDialogue()}
        />
      )}

      {/* Widescreen 3D Cutscene Letterbox & Narrative Subtitle Theater */}
      <CutsceneOverlay
        active={hud.mode === 'cutscene' && !!hud.cutscene}
        chapterNumeral={hud.cutscene?.chapterNumeral}
        title={hud.cutscene?.title}
        speaker={hud.cutscene?.speaker ?? ''}
        text={hud.cutscene?.text ?? ''}
        shotIndex={hud.cutscene?.shotIndex ?? 0}
        shotCount={hud.cutscene?.shotCount ?? 1}
        onAdvance={() => engineRef.current?.advanceCutscene()}
        onSkip={() => engineRef.current?.skipCutscene()}
      />

      {/* Interactive Parchment Frontier Map & Silas's Journal (M) */}
      <FrontierMapModal
        open={mapOpen}
        hud={hud}
        railwayPoints={railwayPoints}
        overheadMapUrl={overheadMapUrl}
        onClose={() => setMapOpen(false)}
        onSetWaypoint={(x, z, label) => engineRef.current?.setCustomWaypoint(x, z, label)}
        onClearWaypoint={() => engineRef.current?.clearCustomWaypoint()}
      />

      {/* Designated Physical Town Shops (Gunsmith, General Store, Livery Stable, Barber) */}
      <ShopModal
        key={`${shopOpen}-${hud.activeShopKind ?? shopKind ?? 'none'}-${hud.activeShopName ?? shopName ?? ''}`}
        open={shopOpen}
        shopKind={hud.activeShopKind ?? shopKind}
        shopName={hud.activeShopName ?? shopName}
        hud={hud}
        onClose={() => setShopOpen(false)}
        onBuyOrEquipWeapon={(id) => engineRef.current?.buyOrEquipWeapon(id)}
        onBuyOrSelectHorse={(id) => engineRef.current?.buyOrSelectHorse(id)}
        onBuyProvision={(itemId, cost, label) =>
          engineRef.current?.buyProvision(itemId, cost, label)
        }
        onApplyBarberStyle={(style) => engineRef.current?.applyBarberStyle(style)}
      />

      {/* Playable Saloon Card Game (Frontier 21 Blackjack) */}
      <PokerModal
        open={pokerOpen}
        saloonName={pokerSaloon}
        money={hud.money}
        onClose={() => setPokerOpen(false)}
        onHandResult={(delta, won) => engineRef.current?.recordPokerResult(delta, won)}
      />

      {/* Pause Menu (Esc) */}
      <PauseMenuModal
        open={pauseOpen}
        regionName={hud.region.name}
        clockLabel={hud.clockLabel}
        statusMessage={pauseStatus}
        onResume={() => {
          setPauseStatus(null);
          setPauseOpen(false);
        }}
        onSaveGame={() => {
          setPauseStatus(null);
          setPauseOpen(false);
          setReturnToPauseAfterSaveLoad(true);
          setSaveLoadMode('save');
          setSaveLoadOpen(true);
        }}
        onLoadGame={() => {
          setPauseStatus(null);
          setPauseOpen(false);
          setReturnToPauseAfterSaveLoad(true);
          setSaveLoadMode('load');
          setSaveLoadOpen(true);
        }}
        onOpenSettings={() => {
          setPauseOpen(false);
          setReturnToPauseAfterSettings(true);
          setSettingsTab('video');
          setSettingsOpen(true);
        }}
        onEnterPhotoMode={() => {
          setPauseStatus(null);
          setPauseOpen(false);
          engineRef.current?.togglePhotoMode(true);
        }}
        onExitToMainMenu={() => {
          setPauseOpen(false);
          setSettingsOpen(false);
          setSaveLoadOpen(false);
          setReturnToPauseAfterSaveLoad(false);
          setMapOpen(false);
          setShopOpen(false);
          setPokerOpen(false);
          engineRef.current?.returnToTitle();
        }}
      />

      {/* Versioned Frontier Save / Load Ledger (`Saves/` folder) */}
      <SaveLoadModal
        open={saveLoadOpen}
        mode={saveLoadMode}
        canSave={hud.mode !== 'title'}
        currentRegionName={hud.region.name}
        currentChapterNumeral={hud.chapterNumeral}
        currentClockLabel={hud.clockLabel}
        onClose={() => {
          setSaveLoadOpen(false);
          if (returnToPauseAfterSaveLoad) {
            setReturnToPauseAfterSaveLoad(false);
            setPauseOpen(true);
          }
        }}
        onSwitchMode={(nextMode) => setSaveLoadMode(nextMode)}
        onExportSnapshot={(slotName) => engineRef.current?.exportCurrentSnapshot(slotName) ?? null}
        onLoadSnapshot={(snap, readOnlyCompat) => {
          setSaveLoadOpen(false);
          setPauseOpen(false);
          setSettingsOpen(false);
          setMapOpen(false);
          setShopOpen(false);
          setPokerOpen(false);
          setReturnToPauseAfterSaveLoad(false);
          engineRef.current?.loadSnapshotData(snap, readOnlyCompat);
        }}
        onSavesChanged={(count) => setSaveCount(count)}
      />

      {/* Full Video, Audio & Controls Settings Menu (O) */}
      <SettingsModal
        key={`${settingsOpen}-${settingsTab}`}
        open={settingsOpen}
        initialTab={settingsTab}
        video={hud.videoSettings}
        muted={hud.muted}
        volume={hud.volume}
        musicVolume={hud.musicVolume}
        onClose={() => {
          setSettingsOpen(false);
          if (returnToPauseAfterSettings) {
            setReturnToPauseAfterSettings(false);
            setPauseOpen(true);
          }
        }}
        onUpdateVideo={(partial) => engineRef.current?.updateVideoSettings(partial)}
        onToggleMute={() => engineRef.current?.setMuted(!hud.muted)}
        onVolumeChange={(v) => engineRef.current?.setVolume(v)}
        onMusicVolumeChange={(v) => engineRef.current?.setMusicVolume(v)}
        onReturnToTitle={
          hud.mode !== 'title'
            ? () => {
                setReturnToPauseAfterSettings(false);
                setReturnToPauseAfterSaveLoad(false);
                setPauseOpen(false);
                setSettingsOpen(false);
                setSaveLoadOpen(false);
                setMapOpen(false);
                setShopOpen(false);
                setPokerOpen(false);
                engineRef.current?.returnToTitle();
              }
            : undefined
        }
      />
    </main>
  );
}

export default App;
