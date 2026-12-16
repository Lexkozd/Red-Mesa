import * as THREE from 'three';
import {
  buildHighPolySpokedWheel,
  createLatheProfile,
  createSculptedBoulder,
} from './highPolySculpt';
import { freezeStaticHierarchy, mergeStaticGroupByMaterial, type VirtualPointLight } from './perfUtils';
import {
  ColliderRegistry,
  WATER_LEVEL,
  creekDistanceAt,
  renderedTerrainHeightAt,
  setRailHeightProvider,
} from './terrain';
import type { ProceduralTextureSet } from './textures';
import type { TrainSaveSnapshot } from './types';

// Wide realistic 2x-scale Twin-Track Railway:
// Trains are ~4.95m wide (2x previous width!), sitting on 3.1m wide gauge rails with 10.8m twin-track centerline separation!
const TRACK_HALF_SEP = 5.4;
const RAIL_GAUGE_HALF = 1.55;

// Massive 4.4 km Frontier Railway Loop with 5-waypoint (360m!) razor-straight station corridors so stations NEVER overlap tracks!
const RAILWAY_WAYPOINTS: [number, number][] = [
  // Drybone Gulch Grand Station (razor-straight N-S at x = 248, z = 155..-225)
  [248, 155],
  [248, 60],
  [248, -35],
  [248, -130],
  [248, -225],
  // Sweeping wide around the flat Southern & Eastern desert base outside Redrock Mesa (zero steep mesa walls!)
  [277, -294],
  [346, -323],
  [415, -294],
  [444, -225],
  [495, -90],
  [685, 45],
  [1085, 100],
  [1540, -25],
  [1805, -345],
  [1860, -780],
  [1855, -1195],
  [1810, -1370],
  // Ironwood Rail Depot Grand Station (razor-straight E-W at z = -1420, x = 1710..1330)
  [1710, -1420],
  [1615, -1420],
  [1520, -1420],
  [1425, -1420],
  [1330, -1420],
  // Northern Timberwolf Foothills sweep
  [980, -1460],
  [440, -1420],
  [-160, -1240],
  [-680, -1040],
  // Copper Wells Grand Station (razor-straight E-W at z = -1010, x = -870..-1250)
  [-870, -1010],
  [-965, -1010],
  [-1060, -1010],
  [-1155, -1010],
  [-1250, -1010],
  // Western Timberwolf Forest Valley & Hollow Creek Grand Twin-Track River Bridges
  [-1480, -860],
  [-1580, -420],
  [-1540, 210],
  [-1260, 680],
  [-760, 880],
  [-220, 990],
  [340, 1085],
  // Silver Spur Grand Station (razor-straight E-W at z = 1170, x = 910..1290)
  [910, 1170],
  [1005, 1170],
  [1100, 1170],
  [1195, 1170],
  [1290, 1170],
  // Eastern Plains Sweep back to Drybone Gulch (well clear of the outgoing South-Mesa flat route!)
  [1540, 980],
  [1600, 560],
  [1280, 340],
  [780, 310],
  [420, 275],
];

export interface RailStation {
  name: string;
  x: number;
  z: number;
  splineDist: number;
}

export interface StationBenchSeat {
  stationName: string;
  x: number;
  y: number;
  z: number;
  heading: number; // faces toward the tracks!
  side: -1 | 1;
}

export interface StationPlatformZone {
  stationName: string;
  cx: number;
  cz: number;
  deckY: number;
  cosR: number;
  sinR: number;
  platCenterX: number;
  platHalfW: number;
  halfLen: number;
  benches: StationBenchSeat[];
}

export interface StoppedTrainDoorSpot {
  stationName: string;
  trainId: string;
  side: -1 | 1; // +1 Track A (+5.4m -> Right Platform), -1 Track B (-5.4m -> Left Platform)
  doorX: number;
  doorY: number;
  doorZ: number;
}

export interface TrainHudPose {
  id: string;
  name: string;
  x: number;
  z: number;
  heading: number;
  color: string;
}

export interface TrainLightingContext {
  dayTimeHours: number;
  rtxEnabled: boolean;
  highLighting: boolean;
  steamScale?: number;
  overcast?: boolean;
}

export interface TrainUpdateEvents {
  smokePositions: { pos: THREE.Vector3; speedRatio: number }[];
  wheelSteams: { pos: THREE.Vector3; dir: THREE.Vector3 }[];
  smokePos: THREE.Vector3 | null;
  wheelSteamLeft: { pos: THREE.Vector3; dir: THREE.Vector3 } | null;
  wheelSteamRight: { pos: THREE.Vector3; dir: THREE.Vector3 } | null;
  speedRatio: number;
  chugBeat: boolean;
  whistleBlow: boolean;
  hissTrigger: boolean;
  bellRing: boolean;
  distanceToPlayer: number;
}

const STATION_TARGETS: { name: string; x: number; z: number }[] = [
  { name: 'Drybone Gulch Station', x: 248, z: -35 },
  { name: 'Ironwood Rail Depot', x: 1520, z: -1420 },
  { name: 'Copper Wells Lumberyard', x: -1060, z: -1010 },
  { name: 'Silver Spur Station', x: 1100, z: 1170 },
];

interface TrainCar {
  group: THREE.Group;
  offsetMeters: number;
  halfLen: number;
  halfW: number;
  frontLen: number;
  rearLen: number;
  bogieHalfSpan: number;
  frontPinZ: number;
  rearPinZ: number;
  wheels: THREE.Object3D[];
}

interface TrainConnector {
  group: THREE.Group;
  frontIdx: number;
  rearIdx: number;
  baseLength: number;
}

interface TrainShutter {
  carIndex: number;
  mesh: THREE.Mesh;
  brokenStubMesh: THREE.Mesh;
  localPos: THREE.Vector3;
  localNormal: THREE.Vector3;
  halfW: number;
  halfH: number;
  halfD: number;
  intact: boolean;
  repairTimer: number;
}

interface TrainConsist {
  id: string;
  name: string;
  mapColor: string;
  direction: 1 | -1; // +1 Track A (+5.4m clockwise), -1 Track B (-5.4m counter-clockwise)
  trackOffset: number;
  cars: TrainCar[];
  connectors: TrainConnector[];
  shutters: TrainShutter[];
  passengerCarIndices: number[];
  boardingAnchor: THREE.Object3D;
  timberCargoGroups: THREE.Group[];
  timberLogs: THREE.Mesh[];
  timberLoadProgress: number;
  timberLoadTarget: number;
  smokeTip: THREE.Object3D;
  wheelJetL: THREE.Object3D;
  wheelJetR: THREE.Object3D;
  sideRods: THREE.Object3D[];
  wheelPhase: number;
  // Night-time emissive materials & volumetric light-spill meshes (animated smoothly with zero allocs)
  coachWindowMat: THREE.MeshStandardMaterial;
  headlampLensMat: THREE.MeshStandardMaterial;
  fireboxMat: THREE.MeshStandardMaterial;
  markerLampMat: THREE.MeshStandardMaterial;
  tailLanternMat: THREE.MeshStandardMaterial;
  headlampBeamOuterMat: THREE.MeshBasicMaterial;
  headlampBeamInnerMat: THREE.MeshBasicMaterial;
  headlampHaloMat: THREE.MeshBasicMaterial;
  windowSpillMat: THREE.MeshBasicMaterial;
  tailHaloMat: THREE.MeshBasicMaterial;
  headlampVolGroup: THREE.Group;
  windowSpillMeshes: THREE.Mesh[];
  tailHaloMesh: THREE.Mesh;
  dist: number;
  maxSpeed: number;
  currentSpeed: number;
  state: 'moving' | 'stopping' | 'stopped';
  currentStationName: string | null;
  stopTimer: number;
  lastDepartedStationIndex: number;
  lastApproachWhistleStation: string | null;
  departedElapsed: number;
  departedDist: number;
  idleHissTimer: number;
  smokeTimer: number;
  wheelSteamTimer: number;
  chugTimer: number;
  whistleCooldown: number;
  worldPos: THREE.Vector3;
  heading: number;
  forward: THREE.Vector3;
  distToPlayer: number;
  frameChug: boolean;
  frameWhistle: boolean;
  frameHiss: boolean;
  frameBell: boolean;
}

interface CachedGroupBounds {
  group: THREE.Group;
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  extraDist: number;
}

interface StationWalkableSurface {
  cx: number;
  cz: number;
  cosR: number;
  sinR: number;
  minLx: number;
  maxLx: number;
  minLz: number;
  maxLz: number;
  kind: 'flat' | 'ramp_z' | 'stair_z';
  yStart: number;
  yEnd: number;
  stepUpTolerance: number;
}

export class FrontierRailway {
  group = new THREE.Group();
  curve: THREE.CatmullRomCurve3;
  mapPoints: [number, number][] = [];
  stations: RailStation[] = [];
  stationGroups: THREE.Group[] = [];
  trestleGroups: THREE.Group[] = [];
  stationZones: StationPlatformZone[] = [];
  totalLength = 0;

  private railGrid = new Map<
    number,
    {
      ax: number;
      ay: number;
      az: number;
      bx: number;
      by: number;
      bz: number;
      isRiverBridge: boolean;
      isBridgeOrTrestle: boolean;
    }[]
  >();
  private readonly gridCellSize = 26;
  private railCellKey(gx: number, gz: number): number {
    return (gx + 4096) * 8192 + (gz + 4096);
  }
  private stationWalkables: StationWalkableSurface[] = [];
  private wettableMats: { mat: THREE.MeshStandardMaterial; baseRough: number; baseEnv: number; baseMetal: number }[] = [];
  private lastAppliedWetness = -1;
  private lumberSawBlade: THREE.Mesh | null = null;
  private lumberHoists: {
    trolley: THREE.Group;
    bundle: THREE.Group;
    carriedLogs: THREE.Group;
    direction: 1 | -1;
    phase: number;
  }[] = [];
  private unloadingDecks: {
    stationKey: 'Drybone' | 'Ironwood';
    direction: 1 | -1;
    logs: THREE.Mesh[];
    boom: THREE.Group;
    fill: number;
    phase: number;
  }[] = [];
  private stationBounds: CachedGroupBounds[] = [];
  private trestleBounds: CachedGroupBounds[] = [];

  // Two opposite-direction 13-car 2x-wide high-speed (3x speed!) express trains!
  private trains: TrainConsist[] = [];
  private activeBoardedTrainIndex = 0;

  trainWorldPos = new THREE.Vector3();
  trainHeading = 0;
  trainForward = new THREE.Vector3(0, 0, 1);
  currentSpeed = 48.0;
  trainState: 'moving' | 'stopping' | 'stopped' = 'moving';
  currentStationName: string | null = null;

  // Shared <=3-light dynamic night rig tracking ONLY the nearest express train (zero shader recompiles!)
  private locoSpotLight!: THREE.SpotLight;
  private locoSpotTarget!: THREE.Object3D;
  private cabinLightFront!: THREE.PointLight;
  private cabinLightRear!: THREE.PointLight;
  private beamTex!: THREE.CanvasTexture;
  private windowSpillTex!: THREE.CanvasTexture;
  private haloTex!: THREE.CanvasTexture;
  private shutterTex!: THREE.CanvasTexture;
  private lightElapsed = 0;
  private smoothNightFactor = 0;
  private smoothWindowGlow = 0;
  private smoothSpillFactor = 0;
  private smoothDynLightFactor = 0;

  // Pre-allocated zero-GC update pools & reusable return object
  private readonly smokePool: { pos: THREE.Vector3; speedRatio: number }[] = Array.from({ length: 16 }, () => ({
    pos: new THREE.Vector3(),
    speedRatio: 0,
  }));
  private readonly wheelSteamPool: { pos: THREE.Vector3; dir: THREE.Vector3 }[] = Array.from({ length: 16 }, () => ({
    pos: new THREE.Vector3(),
    dir: new THREE.Vector3(),
  }));
  private readonly outSmokePositions: { pos: THREE.Vector3; speedRatio: number }[] = [];
  private readonly outWheelSteams: { pos: THREE.Vector3; dir: THREE.Vector3 }[] = [];
  private smokeUsed = 0;
  private wheelUsed = 0;
  private readonly updateResult: TrainUpdateEvents = {
    smokePositions: [],
    wheelSteams: [],
    smokePos: null,
    wheelSteamLeft: null,
    wheelSteamRight: null,
    speedRatio: 0,
    chugBeat: false,
    whistleBlow: false,
    hissTrigger: false,
    bellRing: false,
    distanceToPlayer: Infinity,
  };

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpTan = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpInvQuat = new THREE.Quaternion();
  private readonly tmpLocalPt = new THREE.Vector3();
  private readonly tmpWorldRight = new THREE.Vector3();
  private readonly tmpWorldFwd = new THREE.Vector3();
  private readonly tmpJetRight = new THREE.Vector3();
  private readonly tmpSmokeWorld = new THREE.Vector3();
  private readonly tmpJetPosL = new THREE.Vector3();
  private readonly tmpJetPosR = new THREE.Vector3();
  private readonly tmpLightPos = new THREE.Vector3();
  private readonly tmpLightTarget = new THREE.Vector3();
  private readonly tmpFrontPos = new THREE.Vector3();
  private readonly tmpRearPos = new THREE.Vector3();
  private readonly tmpBogieTan = new THREE.Vector3();
  private readonly tmpBogieRight = new THREE.Vector3();
  private readonly tmpPinA = new THREE.Vector3();
  private readonly tmpPinB = new THREE.Vector3();
  private readonly tmpConnDir = new THREE.Vector3();
  private readonly tmpRayDirNorm = new THREE.Vector3();
  private readonly tmpRayCarVec = new THREE.Vector3();
  private readonly tmpRayOriginLocal = new THREE.Vector3();
  private readonly tmpRayDirLocal = new THREE.Vector3();
  private readonly tmpShutterInvQuat = new THREE.Quaternion();
  private readonly trainColResult = {
    hit: false,
    ragdoll: false,
    impulse: new THREE.Vector3(),
    pushX: 0,
    pushZ: 0,
  };

  constructor(
    scene: THREE.Scene,
    textures: ProceduralTextureSet,
    colliders: ColliderRegistry,
    virtualLights?: VirtualPointLight[]
  ) {
    // 1. Build grounded, grade-smoothed closed 3D twin-track spline across the 4.4 km frontier!
    const base2D = new THREE.CatmullRomCurve3(
      RAILWAY_WAYPOINTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      true,
      'catmullrom',
      0.32
    );

    const sampleCount = 840;
    const rawPts: THREE.Vector3[] = [];
    const initUp = new THREE.Vector3(0, 1, 0);
    const initTan = new THREE.Vector3();
    const initRight = new THREE.Vector3();

    const sampleTwinGroundRef = (px: number, pz: number, rx: number, rz: number): number => {
      const gC = renderedTerrainHeightAt(px, pz);
      const gL = renderedTerrainHeightAt(px - rx * 6.2, pz - rz * 6.2);
      const gR = renderedTerrainHeightAt(px + rx * 6.2, pz + rz * 6.2);
      const gBlend = gC * 0.5 + (gL + gR) * 0.25;
      return Math.max(gC, gBlend);
    };

    const rawGroundRef = new Float32Array(sampleCount);
    const rawCreekDist = new Float32Array(sampleCount);

    // Pre-sample uniform flat pad elevation across ALL 4 grand station corridors so every station
    // (Drybone Gulch, Ironwood Rail Depot, Copper Wells Lumberyard, Silver Spur) sits dead-level & flush!
    const stationPins: { x: number; z: number; railY: number }[] = [];
    const pinProbe = new THREE.Vector3();
    for (const st of STATION_TARGETS) {
      let bestU = 0;
      let bestD = Infinity;
      for (let k = 0; k < 600; k++) {
        const u = k / 600;
        base2D.getPoint(u, pinProbe);
        const d = Math.hypot(pinProbe.x - st.x, pinProbe.z - st.z);
        if (d < bestD) {
          bestD = d;
          bestU = u;
        }
      }
      base2D.getPoint(bestU, pinProbe);
      base2D.getTangent(bestU, initTan).normalize();
      initRight.crossVectors(initTan, initUp).normalize();

      const samples: number[] = [];
      for (const along of [-60, -30, 0, 30, 60]) {
        for (const across of [-18, 0, 18]) {
          const sx = pinProbe.x + initTan.x * along + initRight.x * across;
          const sz = pinProbe.z + initTan.z * along + initRight.z * across;
          samples.push(renderedTerrainHeightAt(sx, sz));
        }
      }
      samples.sort((a, b) => a - b);
      // Median of the 15-point station corridor grid locks squarely onto the flattened station pad elevation!
      const padY = samples[Math.floor(samples.length * 0.5)];
      stationPins.push({ x: pinProbe.x, z: pinProbe.z, railY: Math.max(WATER_LEVEL + 1.2, padY + 0.22) });
    }

    const stationPinWeight = new Float32Array(sampleCount);
    const stationPinY = new Float32Array(sampleCount);

    for (let i = 0; i < sampleCount; i++) {
      const u = i / sampleCount;
      const p = base2D.getPoint(u);
      base2D.getTangent(u, initTan).normalize();
      initRight.crossVectors(initTan, initUp).normalize();
      const groundY = sampleTwinGroundRef(p.x, p.z, initRight.x, initRight.z);
      const cDist = creekDistanceAt(p.x, p.z);
      rawGroundRef[i] = groundY;
      rawCreekDist[i] = cDist;

      // Check proximity to any of the 4 station pads (dead-level within +-86m, smooth blend out to 150m!)
      let pinW = 0;
      let pinY = groundY + 0.22;
      for (let si = 0; si < stationPins.length; si++) {
        const sp = stationPins[si];
        const dSt = Math.hypot(p.x - sp.x, p.z - sp.z);
        if (dSt < 150) {
          const w = dSt <= 86 ? 1.0 : 1.0 - THREE.MathUtils.smoothstep(dSt, 86, 150);
          if (w > pinW) {
            pinW = w;
            pinY = sp.railY;
          }
        }
      }
      stationPinWeight[i] = pinW;
      stationPinY[i] = pinY;

      // Hug the ground closely (~0.18m above dirt) everywhere on land; rise smoothly to clear the raised river ONLY at creek bridges!
      const riverLiftT = THREE.MathUtils.smoothstep(74 - cDist, 0, 34);
      const riverDeckY = WATER_LEVEL + 4.05;
      const freeY = Math.max(groundY + 0.18, THREE.MathUtils.lerp(groundY + 0.18, riverDeckY, riverLiftT));
      const targetY = THREE.MathUtils.lerp(freeY, pinY, pinW);
      rawPts.push(new THREE.Vector3(p.x, targetY, p.z));
    }

    // Bidirectional grade smoothing + gentle realistic railway grade (<= 4.4% everywhere!)
    const approxSegLen = base2D.getLength() / sampleCount;
    const maxStepDY = approxSegLen * 0.044;
    for (let pass = 0; pass < 24; pass++) {
      const nextY = new Float32Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        const prev = rawPts[(i - 1 + sampleCount) % sampleCount].y;
        const curr = rawPts[i].y;
        const next = rawPts[(i + 1) % sampleCount].y;
        let avg = prev * 0.25 + curr * 0.5 + next * 0.25;
        avg = THREE.MathUtils.clamp(avg, prev - maxStepDY, prev + maxStepDY);
        avg = THREE.MathUtils.clamp(avg, next - maxStepDY, next + maxStepDY);

        const groundY = rawGroundRef[i];
        const cDist = rawCreekDist[i];
        const overRiver = cDist < 44 || groundY < WATER_LEVEL + 0.65;
        const riverMin = overRiver ? WATER_LEVEL + 3.95 : groundY + 0.24;
        const floorY = Math.max(groundY + 0.24, riverMin);
        const ceilY = cDist < 95 ? 999 : groundY + 3.2;
        const clampedY = THREE.MathUtils.clamp(avg, floorY, Math.max(floorY, ceilY));
        const pinW = stationPinWeight[i];
        nextY[i] = pinW > 0 ? THREE.MathUtils.lerp(clampedY, stationPinY[i], pinW) : clampedY;
      }
      for (let i = 0; i < sampleCount; i++) {
        rawPts[i].y = nextY[i];
      }
    }

    this.curve = new THREE.CatmullRomCurve3(rawPts, true, 'catmullrom', 0.35);
    this.totalLength = this.curve.getLength();

    // Save simplified 2D polyline for parchment Frontier Map
    for (let i = 0; i <= 160; i++) {
      const p = this.curve.getPoint((i % 160) / 160);
      this.mapPoints.push([p.x, p.z]);
    }

    // Build dense O(1) spatial hash grid of CONTINUOUS wide twin-track segments (~5.4 km loop -> 2200 segments!)
    const gridSamples = 2200;
    const ptsA = new THREE.Vector3();
    const ptsB = new THREE.Vector3();
    const cell = this.gridCellSize;
    for (let i = 0; i < gridSamples; i++) {
      this.curve.getPointAt(i / gridSamples, ptsA);
      this.curve.getPointAt(((i + 1) % gridSamples) / gridSamples, ptsB);
      const midX = (ptsA.x + ptsB.x) * 0.5;
      const midY = (ptsA.y + ptsB.y) * 0.5;
      const midZ = (ptsA.z + ptsB.z) * 0.5;
      const groundY = renderedTerrainHeightAt(midX, midZ);
      const cDist = creekDistanceAt(midX, midZ);
      // ONLY true river bridges (Hollow Creek channel) allow swimming underneath; all overland tracks are solid grounded embankments!
      const isRiverBridge = groundY < WATER_LEVEL + 0.55 || cDist < 34;
      const isBridgeOrTrestle = isRiverBridge;
      const seg = {
        ax: ptsA.x,
        ay: ptsA.y,
        az: ptsA.z,
        bx: ptsB.x,
        by: ptsB.y,
        bz: ptsB.z,
        isRiverBridge,
        isBridgeOrTrestle,
      };
      const minGx = Math.floor((Math.min(seg.ax, seg.bx) - 16) / cell);
      const maxGx = Math.floor((Math.max(seg.ax, seg.bx) + 16) / cell);
      const minGz = Math.floor((Math.min(seg.az, seg.bz) - 16) / cell);
      const maxGz = Math.floor((Math.max(seg.az, seg.bz) + 16) / cell);
      for (let gx = minGx; gx <= maxGx; gx++) {
        for (let gz = minGz; gz <= maxGz; gz++) {
          const key = this.railCellKey(gx, gz);
          let list = this.railGrid.get(key);
          if (!list) {
            list = [];
            this.railGrid.set(key, list);
          }
          list.push(seg);
        }
      }
    }
    setRailHeightProvider((x, z, currentY) => this.sampleRailDeckHeight(x, z, currentY));

    // Locate exact spline distances for all 4 grand frontier stations!
    const tmpP = new THREE.Vector3();
    for (const st of STATION_TARGETS) {
      let bestU = 0;
      let bestD = Infinity;
      for (let i = 0; i < 1200; i++) {
        const u = i / 1200;
        this.curve.getPointAt(u, tmpP);
        const d = Math.hypot(tmpP.x - st.x, tmpP.z - st.z);
        if (d < bestD) {
          bestD = d;
          bestU = u;
        }
      }
      this.curve.getPointAt(bestU, tmpP);
      this.stations.push({
        name: st.name,
        x: tmpP.x,
        z: tmpP.z,
        splineDist: bestU * this.totalLength,
      });
    }

    this.buildTrackAndStations(textures, colliders, virtualLights);

    // Create shared procedural soft volumetric light textures for night-time beams, coach window spill & slatted wooden shutters!
    this.beamTex = this.createVolumetricBeamTexture();
    this.windowSpillTex = this.createWindowSpillTexture();
    this.haloTex = this.createRadialHaloTexture();
    this.shutterTex = this.createShutterTexture();

    // Shared <= 3 lightweight dynamic lights tracking ONLY the nearest express train at night (when RTX or High lighting is active!)
    this.locoSpotLight = new THREE.SpotLight('#ffd896', 0, 118, Math.PI * 0.23, 0.58, 1.2);
    this.locoSpotLight.castShadow = false;
    this.locoSpotTarget = new THREE.Object3D();
    this.locoSpotLight.target = this.locoSpotTarget;
    this.cabinLightFront = new THREE.PointLight('#ffad52', 0, 38, 1.35);
    this.cabinLightRear = new THREE.PointLight('#ffa84c', 0, 38, 1.35);
    this.group.add(this.locoSpotLight, this.locoSpotTarget, this.cabinLightFront, this.cabinLightRear);

    // Build TWO opposite-direction 2x-wide 13-car high-speed (3x faster!) express trains!
    const dryboneSt = this.stations.find((s) => s.name.includes('Drybone')) ?? this.stations[0];
    const train1Dist = (dryboneSt.splineDist - 240 + this.totalLength) % this.totalLength;
    const train2Dist = (dryboneSt.splineDist + 290) % this.totalLength;

    const trainA = this.buildExpressTrain(textures, {
      id: 'western_pacific',
      name: 'Western Pacific Express #1',
      mapColor: '#a63426',
      direction: 1,
      trackOffset: TRACK_HALF_SEP,
      startDist: train1Dist,
      maxSpeed: 108.0, // 3x faster between stations (~388 km/h high-speed frontier express!)
      coachColor: '#8f3024',
      freightColor: '#8e6243',
      wheelColor: '#7a251c',
      brassTint: '#d4a359',
    });
    const trainB = this.buildExpressTrain(textures, {
      id: 'red_mesa_overland',
      name: 'Red Mesa Overland #2',
      mapColor: '#236b4f',
      direction: -1,
      trackOffset: -TRACK_HALF_SEP,
      startDist: train2Dist,
      maxSpeed: 102.0, // 3x faster running opposite direction!
      coachColor: '#1f4f3c',
      freightColor: '#6b4f3a',
      wheelColor: '#254a3a',
      brassTint: '#e2ba6a',
    });

    this.trains.push(trainA, trainB);
    for (const tr of this.trains) {
      this.positionConsist(tr);
    }
    this.syncPrimaryTrainState();

    // Collect all standard PBR materials across ballast, ties, bridges, stations & trains for post-rain RTX wet reflections!
    const seenMats = new Set<THREE.MeshStandardMaterial>();
    this.group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial && !seenMats.has(m) && !m.userData?.skipWetness) {
          seenMats.add(m);
          this.wettableMats.push({
            mat: m,
            baseRough: m.roughness,
            baseEnv: m.envMapIntensity ?? 1.0,
            baseMetal: m.metalness,
          });
        }
      }
    });
    scene.add(this.group);
  }

  private createVolumetricBeamTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, 'rgba(255, 246, 214, 0.92)');
    grad.addColorStop(0.14, 'rgba(255, 232, 178, 0.62)');
    grad.addColorStop(0.45, 'rgba(255, 212, 140, 0.24)');
    grad.addColorStop(0.78, 'rgba(255, 196, 112, 0.06)');
    grad.addColorStop(1.0, 'rgba(255, 184, 96, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 256);

    // Subtle atmospheric dust shafts along the beam circumference
    const img = ctx.getImageData(0, 0, 128, 256);
    const d = img.data;
    for (let x = 0; x < 128; x++) {
      const ang = (x / 128) * Math.PI * 2;
      const streak = 0.86 + 0.14 * Math.sin(ang * 3) * Math.cos(ang * 2 + 0.6);
      for (let y = 0; y < 256; y++) {
        const idx = (y * 128 + x) * 4;
        d[idx + 3] = Math.round(d[idx + 3] * streak);
      }
    }
    ctx.putImageData(img, 0, 0);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  private createWindowSpillTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 128);

    // 7 warm Pullman passenger coach window shafts softly merging into a golden platform glow
    for (let i = 0; i < 7; i++) {
      const cx = 24 + i * (208 / 6);
      const radGrad = ctx.createRadialGradient(cx, 12, 2, cx, 36, 42);
      radGrad.addColorStop(0.0, 'rgba(255, 218, 138, 0.72)');
      radGrad.addColorStop(0.35, 'rgba(255, 182, 84, 0.36)');
      radGrad.addColorStop(0.75, 'rgba(240, 146, 54, 0.10)');
      radGrad.addColorStop(1.0, 'rgba(235, 132, 42, 0.0)');
      ctx.fillStyle = radGrad;
      ctx.fillRect(0, 0, 256, 128);
    }

    // Soft envelope fade at top, bottom, left, and right edges so zero hard quad seams appear
    const img = ctx.getImageData(0, 0, 256, 128);
    const d = img.data;
    for (let y = 0; y < 128; y++) {
      const v = y / 127;
      const topFade = THREE.MathUtils.smoothstep(v, 0.0, 0.08);
      const botFade = 1.0 - THREE.MathUtils.smoothstep(v, 0.2, 1.0);
      const yEnv = topFade * botFade;
      for (let x = 0; x < 256; x++) {
        const u = x / 255;
        const edgeFade = THREE.MathUtils.smoothstep(u, 0.0, 0.09) * (1.0 - THREE.MathUtils.smoothstep(u, 0.91, 1.0));
        const idx = (y * 256 + x) * 4;
        d[idx + 3] = Math.round(d[idx + 3] * yEnv * edgeFade);
      }
    }
    ctx.putImageData(img, 0, 0);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  private createRadialHaloTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.24, 'rgba(255, 240, 200, 0.72)');
    grad.addColorStop(0.55, 'rgba(255, 206, 130, 0.22)');
    grad.addColorStop(1.0, 'rgba(255, 180, 90, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createShutterTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    // Vintage 1880s weathered cedar/timber louvered shutter frame
    ctx.fillStyle = '#6f482b';
    ctx.fillRect(0, 0, 128, 256);
    // Outer stile & rail wood frame bevel
    ctx.strokeStyle = '#3b2314';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 118, 246);
    // Recessed horizontal louvered slats
    for (let y = 20; y < 236; y += 14) {
      ctx.fillStyle = '#432817';
      ctx.fillRect(14, y, 100, 5);
      ctx.fillStyle = '#8b5c38';
      ctx.fillRect(14, y + 5, 100, 6);
    }
    // Center timber cross-rail & wrought-iron hinge straps
    ctx.fillStyle = '#5c3a22';
    ctx.fillRect(10, 118, 108, 20);
    ctx.fillStyle = '#262321';
    ctx.fillRect(2, 34, 28, 12);
    ctx.fillRect(2, 210, 28, 12);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  setWetness(wet: number) {
    const w = THREE.MathUtils.clamp(wet, 0, 1);
    if (Math.abs(w - this.lastAppliedWetness) < 0.005) return;
    this.lastAppliedWetness = w;
    for (let i = 0; i < this.wettableMats.length; i++) {
      const entry = this.wettableMats[i];
      entry.mat.roughness = THREE.MathUtils.lerp(entry.baseRough, Math.min(entry.baseRough, 0.42), w);
      entry.mat.envMapIntensity = THREE.MathUtils.lerp(entry.baseEnv, Math.max(entry.baseEnv, 1.48), w);
      entry.mat.metalness = THREE.MathUtils.lerp(entry.baseMetal, Math.max(entry.baseMetal, 0.08), w);
    }
  }

  private buildTrackAndStations(
    textures: ProceduralTextureSet,
    colliders: ColliderRegistry,
    virtualLights?: VirtualPointLight[]
  ) {
    // Sleeper spacing scaled for 4.4km twin-track performance (~2.65m spacing -> crisp instanced ties at 60 FPS!)
    const tieCount = Math.floor(this.totalLength / 2.65);
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const pos = new THREE.Vector3();

    // 1. Extra-Wide Twin-Track Crushed-Granite Gravel Ballast Embankment (18.4m flat crown, 29.6m grounded shoulders + deep buried earth skirt!)
    const segs = 1100;
    const ballastVerts: number[] = [];
    const ballastUvs: number[] = [];
    const ballastIdx: number[] = [];
    const ringIsRiver: boolean[] = [];

    for (let i = 0; i <= segs; i++) {
      const u = (i % segs) / segs;
      this.curve.getPointAt(u, pos);
      this.curve.getTangentAt(u, tangent).normalize();
      right.crossVectors(tangent, up).normalize();

      const gC = renderedTerrainHeightAt(pos.x, pos.z);
      const overRiver = gC < WATER_LEVEL + 0.55 || creekDistanceAt(pos.x, pos.z) < 34;
      ringIsRiver.push(overRiver);

      // Sample actual downhill ground across BOTH shoulders & outer toes and plunge the skirt deeply into solid earth
      // so sloped forest hillsides & gullies NEVER expose an underside gap anywhere on the 4.4km loop!
      const leftCrownX = pos.x - right.x * 9.2;
      const leftCrownZ = pos.z - right.z * 9.2;
      const leftMidX = pos.x - right.x * 12.1;
      const leftMidZ = pos.z - right.z * 12.1;
      const leftToeX = pos.x - right.x * 14.8;
      const leftToeZ = pos.z - right.z * 14.8;
      const leftSkirtX = pos.x - right.x * 15.2;
      const leftSkirtZ = pos.z - right.z * 15.2;

      const rightCrownX = pos.x + right.x * 9.2;
      const rightCrownZ = pos.z + right.z * 9.2;
      const rightMidX = pos.x + right.x * 12.1;
      const rightMidZ = pos.z + right.z * 12.1;
      const rightToeX = pos.x + right.x * 14.8;
      const rightToeZ = pos.z + right.z * 14.8;
      const rightSkirtX = pos.x + right.x * 15.2;
      const rightSkirtZ = pos.z + right.z * 15.2;

      const gLeftCrown = renderedTerrainHeightAt(leftCrownX, leftCrownZ);
      const gLeftMid = renderedTerrainHeightAt(leftMidX, leftMidZ);
      const gLeftToe = renderedTerrainHeightAt(leftToeX, leftToeZ);
      const gLeftSkirt = renderedTerrainHeightAt(leftSkirtX, leftSkirtZ);

      const gRightCrown = renderedTerrainHeightAt(rightCrownX, rightCrownZ);
      const gRightMid = renderedTerrainHeightAt(rightMidX, rightMidZ);
      const gRightToe = renderedTerrainHeightAt(rightToeX, rightToeZ);
      const gRightSkirt = renderedTerrainHeightAt(rightSkirtX, rightSkirtZ);

      const gLeftMin = Math.min(gC, gLeftCrown, gLeftMid, gLeftToe, gLeftSkirt);
      const gRightMin = Math.min(gC, gRightCrown, gRightMid, gRightToe, gRightSkirt);

      const yTop = pos.y - 0.02;
      const yOuterL = Math.min(yTop - 0.55, gLeftToe - 0.45);
      const yOuterR = Math.min(yTop - 0.55, gRightToe - 0.45);
      const yMidL = Math.max(yOuterL, THREE.MathUtils.lerp(yTop, Math.min(yTop - 0.35, gLeftMid), 0.5));
      const yMidR = Math.max(yOuterR, THREE.MathUtils.lerp(yTop, Math.min(yTop - 0.35, gRightMid), 0.5));
      const ySkirtL = Math.min(pos.y - 2.2, gLeftMin - 4.5);
      const ySkirtR = Math.min(pos.y - 2.2, gRightMin - 4.5);

      ballastVerts.push(
        leftSkirtX, ySkirtL, leftSkirtZ,
        leftToeX, yOuterL, leftToeZ,
        leftMidX, yMidL, leftMidZ,
        leftCrownX, yTop, leftCrownZ,
        rightCrownX, yTop, rightCrownZ,
        rightMidX, yMidR, rightMidZ,
        rightToeX, yOuterR, rightToeZ,
        rightSkirtX, ySkirtR, rightSkirtZ
      );

      const vCoord = (i / segs) * 4.2;
      ballastUvs.push(
        0.0, vCoord,
        0.08, vCoord,
        0.18, vCoord,
        0.28, vCoord,
        0.72, vCoord,
        0.82, vCoord,
        0.92, vCoord,
        1.0, vCoord
      );
    }
    for (let i = 0; i < segs; i++) {
      if (ringIsRiver[i] && ringIsRiver[i + 1]) continue;
      const base = i * 8;
      const next = (i + 1) * 8;
      for (let k = 0; k < 7; k++) {
        ballastIdx.push(base + k, base + k + 1, next + k);
        ballastIdx.push(base + k + 1, next + k + 1, next + k);
      }
      // Cap the river-facing abutment cross-section so the ballast bank is never hollow when viewed from under a river bridge
      if (ringIsRiver[i] !== ringIsRiver[i + 1]) {
        const capBase = ringIsRiver[i] ? base : next;
        for (let k = 1; k < 7; k++) {
          ballastIdx.push(capBase, capBase + k, capBase + k + 1);
        }
      }
    }

    const ballastGeo = new THREE.BufferGeometry();
    ballastGeo.setAttribute('position', new THREE.Float32BufferAttribute(ballastVerts, 3));
    ballastGeo.setAttribute('uv', new THREE.Float32BufferAttribute(ballastUvs, 2));
    ballastGeo.setIndex(ballastIdx);
    ballastGeo.computeVertexNormals();

    const ballastMat = new THREE.MeshStandardMaterial({
      map: textures.gravelBallast,
      normalMap: textures.gravelBallastNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: textures.gravelBallastRoughness,
      roughness: 0.96,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const ballastMesh = new THREE.Mesh(ballastGeo, ballastMat);
    ballastMesh.receiveShadow = true;
    ballastMesh.matrixAutoUpdate = false;
    ballastMesh.updateMatrix();
    this.group.add(ballastMesh);

    // 2. FOUR Heavy-Gauge Vignoles I-Beam Forged Steel Rails + Burnished Crowns (for 2x-wide trains!)
    const railBodyMat = new THREE.MeshStandardMaterial({
      map: textures.rustIron,
      normalMap: textures.rustIronNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      color: '#6b5b52',
      roughness: 0.46,
      metalness: 0.78,
    });
    const railCrownMat = new THREE.MeshStandardMaterial({
      color: '#e0deda',
      normalMap: textures.rustIronNormal,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.14,
      metalness: 0.96,
    });

    const railProfile: [number, number][] = [
      [-0.12, 0.1],
      [-0.12, 0.125],
      [-0.04, 0.15],
      [-0.036, 0.225],
      [-0.068, 0.24],
      [-0.068, 0.275],
      [-0.052, 0.288],
      [0.052, 0.288],
      [0.068, 0.275],
      [0.068, 0.24],
      [0.036, 0.225],
      [0.04, 0.15],
      [0.12, 0.125],
      [0.12, 0.1],
    ];
    const pLen = railProfile.length;

    const crownProfile: [number, number][] = [
      [-0.056, 0.284],
      [-0.04, 0.294],
      [0.04, 0.294],
      [0.056, 0.284],
    ];
    const cLen = crownProfile.length;

    const railOffsets = [
      -TRACK_HALF_SEP - RAIL_GAUGE_HALF,
      -TRACK_HALF_SEP + RAIL_GAUGE_HALF,
      TRACK_HALF_SEP - RAIL_GAUGE_HALF,
      TRACK_HALF_SEP + RAIL_GAUGE_HALF,
    ];

    for (const side of railOffsets) {
      const rVerts: number[] = [];
      const rUvs: number[] = [];
      const rIdx: number[] = [];
      const cVerts: number[] = [];
      const cUvs: number[] = [];
      const cIdx: number[] = [];

      for (let i = 0; i <= segs; i++) {
        const u = (i % segs) / segs;
        this.curve.getPointAt(u, pos);
        this.curve.getTangentAt(u, tangent).normalize();
        right.crossVectors(tangent, up).normalize();
        const railCenterX = pos.x + right.x * side;
        const railCenterZ = pos.z + right.z * side;
        const vCoord = (i / segs) * 560;

        for (let p = 0; p < pLen; p++) {
          const [lx, ly] = railProfile[p];
          rVerts.push(railCenterX + right.x * lx, pos.y + ly, railCenterZ + right.z * lx);
          rUvs.push(p / (pLen - 1), vCoord);
        }
        for (let p = 0; p < cLen; p++) {
          const [lx, ly] = crownProfile[p];
          cVerts.push(railCenterX + right.x * lx, pos.y + ly, railCenterZ + right.z * lx);
          cUvs.push(p / (cLen - 1), vCoord);
        }

        if (i < segs) {
          const rBase = i * pLen;
          const rNext = (i + 1) * pLen;
          for (let p = 0; p < pLen - 1; p++) {
            rIdx.push(rBase + p, rBase + p + 1, rNext + p);
            rIdx.push(rBase + p + 1, rNext + p + 1, rNext + p);
          }
          const cBase = i * cLen;
          const cNext = (i + 1) * cLen;
          for (let p = 0; p < cLen - 1; p++) {
            cIdx.push(cBase + p, cBase + p + 1, cNext + p);
            cIdx.push(cBase + p + 1, cNext + p + 1, cNext + p);
          }
        }
      }

      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rVerts, 3));
      rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUvs, 2));
      rGeo.setIndex(rIdx);
      rGeo.computeVertexNormals();
      const railMesh = new THREE.Mesh(rGeo, railBodyMat);
      railMesh.receiveShadow = true;
      railMesh.matrixAutoUpdate = false;
      railMesh.updateMatrix();
      this.group.add(railMesh);

      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.Float32BufferAttribute(cVerts, 3));
      cGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUvs, 2));
      cGeo.setIndex(cIdx);
      cGeo.computeVertexNormals();
      const crownMesh = new THREE.Mesh(cGeo, railCrownMat);
      crownMesh.receiveShadow = true;
      crownMesh.matrixAutoUpdate = false;
      crownMesh.updateMatrix();
      this.group.add(crownMesh);
    }

    // 3. Instanced Creosote-Soaked Wide Oak Sleepers + Cast-Iron Tie Plates
    const tieGeo = new THREE.BoxGeometry(5.1, 0.18, 0.34);
    const tieMat = new THREE.MeshStandardMaterial({
      map: textures.railTie,
      normalMap: textures.railTieNormal,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughness: 0.9,
      metalness: 0.04,
    });
    const tieInst = new THREE.InstancedMesh(tieGeo, tieMat, tieCount * 2);
    tieInst.receiveShadow = true;
    tieInst.frustumCulled = false;

    const hardwareMat = new THREE.MeshStandardMaterial({
      map: textures.rustIron,
      normalMap: textures.rustIronNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      color: '#463b35',
      roughness: 0.56,
      metalness: 0.82,
    });
    const plateGeo = new THREE.BoxGeometry(0.36, 0.034, 0.38);
    const plateInst = new THREE.InstancedMesh(plateGeo, hardwareMat, tieCount * 4);
    plateInst.frustumCulled = false;

    const dummy = new THREE.Object3D();
    const lookTarget = new THREE.Vector3();
    let tieIdx = 0;
    let plateIdx = 0;

    const pierTransforms: {
      x: number;
      yTop: number;
      yBot: number;
      groundClearance: number;
      z: number;
      rotY: number;
      isRiver: boolean;
    }[] = [];

    for (let i = 0; i < tieCount; i++) {
      const u = i / tieCount;
      this.curve.getPointAt(u, pos);
      this.curve.getTangentAt(u, tangent).normalize();
      right.crossVectors(tangent, up).normalize();

      const jitter = Math.sin(i * 12.9898) * 0.015;
      const lenJitter = 1.0 + Math.cos(i * 78.233) * 0.02;

      for (const trackOff of [-TRACK_HALF_SEP, TRACK_HALF_SEP]) {
        const tx = pos.x + right.x * trackOff;
        const tz = pos.z + right.z * trackOff;
        lookTarget.set(tx + tangent.x, pos.y + 0.02 + tangent.y, tz + tangent.z);
        dummy.position.set(tx, pos.y + 0.02, tz);
        dummy.lookAt(lookTarget);
        dummy.rotateY(jitter);
        dummy.scale.set(lenJitter, 1.0, 1.0);
        dummy.updateMatrix();
        tieInst.setMatrixAt(tieIdx++, dummy.matrix);

        dummy.scale.set(1, 1, 1);
        for (const rOff of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
          const rx = pos.x + right.x * (trackOff + rOff);
          const rz = pos.z + right.z * (trackOff + rOff);
          dummy.position.set(rx, pos.y + 0.11, rz);
          dummy.lookAt(rx + tangent.x, pos.y + 0.11 + tangent.y, rz + tangent.z);
          dummy.updateMatrix();
          plateInst.setMatrixAt(plateIdx++, dummy.matrix);
        }
      }

      // Every 4th tie (~10.6m), check if twin tracks span a river or deep gully -> drop a Wide Twin-Track Bridge/Trestle!
      if (i % 4 === 0) {
        const groundY = renderedTerrainHeightAt(pos.x, pos.z);
        const isRiver = groundY < WATER_LEVEL + 0.55 || creekDistanceAt(pos.x, pos.z) < 34;
        const groundClearance = pos.y - groundY;
        if (isRiver || groundClearance > 2.6) {
          const gL = renderedTerrainHeightAt(pos.x - right.x * 10.0, pos.z - right.z * 10.0);
          const gR = renderedTerrainHeightAt(pos.x + right.x * 10.0, pos.z + right.z * 10.0);
          const minG = Math.min(groundY, gL, gR);
          pierTransforms.push({
            x: pos.x,
            yTop: pos.y - 0.1,
            yBot: isRiver ? Math.min(minG, WATER_LEVEL - 3.2) - 2.0 : minG - 4.5,
            groundClearance,
            z: pos.z,
            rotY: Math.atan2(tangent.x, tangent.z),
            isRiver,
          });
        }
      }
    }
    tieInst.matrixAutoUpdate = false;
    tieInst.updateMatrix();
    plateInst.matrixAutoUpdate = false;
    plateInst.updateMatrix();
    this.group.add(tieInst, plateInst);

    // 4. Grand Wide Twin-Track River Railway Bridges (with Wide Outer Pedestrian 'Pavements'!) & Overland Trestles
    if (pierTransforms.length > 0) {
      const stoneMat = new THREE.MeshStandardMaterial({
        map: textures.stoneMasonry,
        normalMap: textures.stoneMasonryNormal,
        normalScale: new THREE.Vector2(1.35, 1.35),
        roughness: 0.92,
      });
      const timberMat = new THREE.MeshStandardMaterial({
        map: textures.railTie,
        normalMap: textures.railTieNormal,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughness: 0.88,
      });
      const deckWoodMat = new THREE.MeshStandardMaterial({
        map: textures.woodDark,
        normalMap: textures.woodPlankNormal,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughness: 0.9,
      });
      const pavementMat = new THREE.MeshStandardMaterial({
        map: textures.woodPlank,
        normalMap: textures.woodPlankNormal,
        normalScale: new THREE.Vector2(1.15, 1.15),
        color: '#bfa586',
        roughness: 0.86,
      });
      const trussIronMat = new THREE.MeshStandardMaterial({
        map: textures.rustIron,
        normalMap: textures.rustIronNormal,
        normalScale: new THREE.Vector2(0.8, 0.8),
        color: '#34312f',
        roughness: 0.5,
        metalness: 0.84,
      });

      const clusters: (typeof pierTransforms)[] = [];
      for (const p of pierTransforms) {
        const lastCluster = clusters[clusters.length - 1];
        if (
          lastCluster &&
          Math.hypot(p.x - lastCluster[lastCluster.length - 1].x, p.z - lastCluster[lastCluster.length - 1].z) < 34
        ) {
          lastCluster.push(p);
        } else {
          clusters.push([p]);
        }
      }

      for (const cluster of clusters) {
        const chunkGroup = new THREE.Group();

        for (const p of cluster) {
          const h = Math.max(1.8, p.yTop - p.yBot);
          const pier = new THREE.Group();
          pier.position.set(p.x, p.yBot, p.z);
          pier.rotation.y = p.rotY;

          const cosR = Math.cos(p.rotY);
          const sinR = Math.sin(p.rotY);

          if (p.isRiver) {
            // --- WIDE TWIN-TRACK RIVER RAILWAY BRIDGE WITH OUTER PEDESTRIAN PAVEMENTS (21.4m WIDE!) ---
            const baseH = Math.min(h * 0.62, 6.2);
            const stoneBase = new THREE.Mesh(new THREE.BoxGeometry(20.6, baseH, 2.2), stoneMat);
            stoneBase.position.y = baseH * 0.5;
            stoneBase.receiveShadow = true;
            pier.add(stoneBase);

            for (const side of [-1, 1]) {
              const cutwater = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 1.35, baseH, 4), stoneMat);
              cutwater.position.set(side * 10.4, baseH * 0.5, 0);
              cutwater.rotation.y = Math.PI / 4;
              pier.add(cutwater);
            }

            const capstone = new THREE.Mesh(new THREE.BoxGeometry(21.4, 0.4, 2.6), stoneMat);
            capstone.position.y = baseH + 0.18;
            pier.add(capstone);

            const upperH = Math.max(0.5, h - baseH - 0.28);
            const bentMidY = baseH + 0.28 + upperH * 0.5;
            for (const px of [-9.4, -6.6, -3.5, 0, 3.5, 6.6, 9.4]) {
              const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, upperH, 0.42), timberMat);
              post.position.set(px, bentMidY, 0);
              pier.add(post);
            }

            const capBeam = new THREE.Mesh(new THREE.BoxGeometry(21.4, 0.5, 0.88), timberMat);
            capBeam.position.set(0, h - 0.16, 0);
            pier.add(capBeam);

            for (const sx of railOffsets) {
              const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.52, 11.4), timberMat);
              stringer.position.set(sx, h - 0.2, 0);
              pier.add(stringer);
            }

            // Central Twin-Track Planked Deck (-8.3m .. +8.3m = 16.6m wide!)
            const centerDeck = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.24, 11.4), deckWoodMat);
            centerDeck.position.set(0, h + 0.04, 0);
            centerDeck.receiveShadow = true;
            pier.add(centerDeck);

            // Dedicated Raised Pedestrian 'Pavements' (2.2m wide boardwalk sidewalks flanking BOTH tracks!)
            for (const side of [-1, 1]) {
              const pavement = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.26, 11.4), pavementMat);
              pavement.position.set(side * 9.5, h + 0.16, 0);
              pavement.receiveShadow = true;
              pier.add(pavement);

              const innerCurb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 11.4), timberMat);
              innerCurb.position.set(side * 8.35, h + 0.25, 0);
              pier.add(innerCurb);

              const outerBeam = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.42, 11.4), timberMat);
              outerBeam.position.set(side * 10.65, h + 0.1, 0);
              const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 11.4), timberMat);
              topRail.position.set(side * 10.65, h + 1.56, 0);
              const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 11.4), trussIronMat);
              midRail.position.set(side * 10.65, h + 0.92, 0);
              pier.add(outerBeam, topRail, midRail);

              for (const pz of [-4.2, -1.4, 1.4, 4.2]) {
                const rPost = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.42, 0.2), timberMat);
                rPost.position.set(side * 10.65, h + 0.88, pz);
                pier.add(rPost);
              }

              const railWx = p.x + side * 10.82 * cosR;
              const railWz = p.z - side * 10.82 * sinR;
              colliders.addBox(railWx, railWz, 0.36, 11.5, p.rotY, 'rail_bridge_railing', undefined, p.yTop - 0.55);
            }

            if (p.groundClearance > 2.4) {
              colliders.addBox(p.x, p.z, 19.6, 2.0, p.rotY, 'trestle_pier', p.yTop - 1.6);
            }
          } else {
            // --- WIDE TWIN-TRACK OVERLAND TIMBER TRESTLE BENT (17.2m WIDE) ---
            const baseH = Math.min(h * 0.48, 4.6);
            const stoneBase = new THREE.Mesh(new THREE.BoxGeometry(17.2, baseH, 1.9), stoneMat);
            stoneBase.position.y = baseH * 0.5;
            pier.add(stoneBase);

            const upperH = Math.max(0.5, h - baseH - 0.2);
            const bentMidY = baseH + 0.2 + upperH * 0.5;
            for (const px of [-7.6, -4.0, 0, 4.0, 7.6]) {
              const post = new THREE.Mesh(new THREE.BoxGeometry(0.38, upperH, 0.38), timberMat);
              post.position.set(px, bentMidY, 0);
              pier.add(post);
            }

            const capBeam = new THREE.Mesh(new THREE.BoxGeometry(17.6, 0.46, 0.8), timberMat);
            capBeam.position.set(0, h - 0.16, 0);
            pier.add(capBeam);

            const deckSpan = new THREE.Mesh(new THREE.BoxGeometry(17.2, 0.22, 11.4), deckWoodMat);
            deckSpan.position.set(0, h + 0.05, 0);
            deckSpan.receiveShadow = true;
            pier.add(deckSpan);

            for (const gx of [-8.45, 8.45]) {
              const guardCurb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 11.4), timberMat);
              guardCurb.position.set(gx, h + 0.25, 0);
              pier.add(guardCurb);
            }
            // Overland embankments are solid grounded earth/gravel banks (never walkable underneath),
            // so no underground pier box collider is added here (only river bridges carry underwater pier colliders).
          }

          chunkGroup.add(pier);
        }

        chunkGroup.updateMatrixWorld(true);
        mergeStaticGroupByMaterial(chunkGroup);
        freezeStaticHierarchy(chunkGroup);
        this.group.add(chunkGroup);
        this.trestleGroups.push(chunkGroup);
        this.registerGroupBounds(chunkGroup, this.trestleBounds, 45, 0);
      }
    }

    // 5. GRAND 128m ZERO-OVERLAP WRAP-AROUND FRONTIER STATIONS!
    this.buildWrapAroundStations(textures, colliders, virtualLights);
  }

  private buildWrapAroundStations(
    textures: ProceduralTextureSet,
    colliders: ColliderRegistry,
    virtualLights?: VirtualPointLight[]
  ) {
    const platMat = new THREE.MeshStandardMaterial({
      map: textures.woodPlank,
      normalMap: textures.woodPlankNormal,
      roughness: 0.85,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      map: textures.woodDark,
      normalMap: textures.woodPlankNormal,
      roughness: 0.9,
    });
    const stoneMat = new THREE.MeshStandardMaterial({
      map: textures.stoneMasonry,
      normalMap: textures.stoneMasonryNormal,
      roughness: 0.92,
    });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#33241c', roughness: 0.9 });
    const shedRoofMat = new THREE.MeshStandardMaterial({
      map: textures.rustIron,
      color: '#3f3530',
      roughness: 0.65,
      metalness: 0.55,
      side: THREE.DoubleSide,
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d4a359', roughness: 0.3, metalness: 0.84 });
    const ironMat = new THREE.MeshStandardMaterial({ map: textures.rustIron, roughness: 0.45, metalness: 0.8 });
    const crateMat = new THREE.MeshStandardMaterial({ map: textures.woodPlank, color: '#aa8058', roughness: 0.88 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c311c', roughness: 0.72 });
    const lampGlowMat = new THREE.MeshStandardMaterial({
      color: '#ffe29c',
      emissive: new THREE.Color('#ffaa44'),
      emissiveIntensity: 1.65,
    });
    const windowGlowMat = new THREE.MeshStandardMaterial({
      color: '#ffd694',
      emissive: new THREE.Color('#e08a34'),
      emissiveIntensity: 1.05,
      roughness: 0.25,
    });

    const makeStationSignTex = (title: string) => {
      const c = document.createElement('canvas');
      c.width = 768;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#211610';
      ctx.fillRect(0, 0, 768, 128);
      ctx.strokeStyle = '#d4a359';
      ctx.lineWidth = 6;
      ctx.strokeRect(10, 10, 748, 108);
      ctx.fillStyle = '#f3ece2';
      ctx.font = 'bold 46px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title.toUpperCase(), 384, 66);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const lanternPostGeo = createLatheProfile(
      [
        [0.18, 0.0],
        [0.15, 0.36],
        [0.095, 0.8],
        [0.07, 3.6],
        [0.12, 3.8],
      ],
      16
    );
    const lanternCapGeo = createLatheProfile(
      [
        [0.28, 0.0],
        [0.18, 0.12],
        [0.09, 0.22],
        [0.03, 0.32],
      ],
      18
    );
    const globeGeo = new THREE.SphereGeometry(0.22, 16, 12);

    const pos = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const right = new THREE.Vector3();
    const probePt = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    for (const st of this.stations) {
      const u = st.splineDist / this.totalLength;
      this.curve.getPointAt(u, pos);
      this.curve.getTangentAt(u, tangent).normalize();
      right.crossVectors(tangent, up).normalize();

      const deckLen = 128;
      const halfLen = deckLen * 0.5; // 64m
      const platW = 8.4;
      const platHalfW = platW * 0.5; // 4.2m
      const rampLen = 7.5;

      // Measure worst-case lateral track spline deviation over the ENTIRE 144m station + ramp span
      // so ZERO station platform, pillar, or structure can EVER overlap with either wide track!
      let maxLateralDev = 0;
      const spanCheck = halfLen + rampLen + 6;
      for (let sOff = -spanCheck; sOff <= spanCheck; sOff += 3) {
        const su = (((st.splineDist + sOff) % this.totalLength) + this.totalLength) % this.totalLength / this.totalLength;
        this.curve.getPointAt(su, probePt);
        const lat = Math.abs((probePt.x - pos.x) * right.x + (probePt.z - pos.z) * right.z);
        if (lat > maxLateralDev) maxLateralDev = lat;
      }

      // 2x-wide train outer edge is TRACK_HALF_SEP (5.4) + halfTrainWidth (2.56) = 7.96m!
      // Place inner platform boarding lip cleanly at >= 9.45m + maxLateralDev -> guaranteed ZERO track overlap!
      const innerClearEdge = TRACK_HALF_SEP + 4.05 + maxLateralDev;
      const platCenterX = innerClearEdge + platHalfW; // ~13.65m from track centerline!

      const rotY = Math.atan2(tangent.x, tangent.z);
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);

      const stationGrp = new THREE.Group();
      const baseY = pos.y;
      stationGrp.position.set(pos.x, baseY, pos.z);
      stationGrp.rotation.y = rotY;
      const deckTopY = baseY + 0.85;

      const signMat = new THREE.MeshStandardMaterial({ map: makeStationSignTex(st.name), roughness: 0.68 });
      const benchSeats: StationBenchSeat[] = [];

      // 1. TWIN 128m x 8.4m GRAND BOARDING PLATFORMS (LEFT & RIGHT FLANKING BOTH WIDE TRACKS!)
      for (const side of [-1, 1] as (-1 | 1)[]) {
        const px = side * platCenterX;

        const deck = new THREE.Mesh(new THREE.BoxGeometry(platW, 0.56, deckLen), platMat);
        deck.position.set(px, 0.57, 0);
        deck.receiveShadow = true;
        deck.castShadow = true;
        stationGrp.add(deck);

        // Safety brass boarding edge strip facing the track
        const lip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, deckLen), brassMat);
        lip.position.set(side * (platCenterX - platHalfW + 0.16), 0.79, 0);
        stationGrp.add(lip);

        // Deep 11m stone foundation skirt so ZERO corners float even on steep mountain/canyon terrain!
        const foundation = new THREE.Mesh(new THREE.BoxGeometry(platW - 0.24, 11.0, deckLen - 0.4), stoneMat);
        foundation.position.set(px, -5.1, 0);
        foundation.receiveShadow = true;
        stationGrp.add(foundation);

        // Wide sloped boarding ramps at BOTH front & rear ends, flush-aligned to exact ground height!
        let rampEndPosY = baseY - 0.22;
        let rampEndNegY = baseY - 0.22;
        for (const zSign of [-1, 1]) {
          const endLz = zSign * (halfLen + rampLen);
          const endWx = pos.x + px * cosR + endLz * sinR;
          const endWz = pos.z - px * sinR + endLz * cosR;
          const gEnd = renderedTerrainHeightAt(endWx, endWz);
          const endLocalY = THREE.MathUtils.clamp(gEnd - baseY, -2.6, 0.52);
          if (zSign > 0) rampEndPosY = baseY + endLocalY;
          else rampEndNegY = baseY + endLocalY;

          const topInnerY = 0.85;
          const topOuterY = endLocalY - 0.04;
          const rise = Math.max(0.15, topInnerY - topOuterY);
          const hyp = Math.hypot(rampLen, rise);
          const slopeAngle = Math.atan2(rise, rampLen);
          const midTopY = (topInnerY + topOuterY) * 0.5;
          const midZ = zSign * (halfLen + rampLen * 0.5);

          const ramp = new THREE.Mesh(new THREE.BoxGeometry(platW - 0.26, 0.36, hyp + 0.12), platMat);
          ramp.position.set(
            px,
            midTopY - 0.18 * Math.cos(slopeAngle),
            midZ - zSign * 0.18 * Math.sin(slopeAngle)
          );
          ramp.rotation.x = zSign * slopeAngle;
          ramp.receiveShadow = true;
          stationGrp.add(ramp);

          // Solid stone ramp abutment skirt underneath so ZERO underside gap ever appears!
          const apronH = 4.2;
          const rampApron = new THREE.Mesh(new THREE.BoxGeometry(platW - 0.42, apronH, rampLen - 0.35), stoneMat);
          rampApron.position.set(px, topOuterY - apronH * 0.5 + rise * 0.32, midZ - zSign * 0.15);
          rampApron.receiveShadow = true;
          stationGrp.add(rampApron);
        }

        const minLx = px - platHalfW - 0.25;
        const maxLx = px + platHalfW + 0.25;
        this.stationWalkables.push({
          cx: pos.x,
          cz: pos.z,
          cosR,
          sinR,
          minLx,
          maxLx,
          minLz: -halfLen - 0.08,
          maxLz: halfLen + 0.08,
          kind: 'flat',
          yStart: deckTopY,
          yEnd: deckTopY,
          stepUpTolerance: 1.25,
        });
        this.stationWalkables.push({
          cx: pos.x,
          cz: pos.z,
          cosR,
          sinR,
          minLx,
          maxLx,
          minLz: halfLen,
          maxLz: halfLen + rampLen + 0.35,
          kind: 'ramp_z',
          yStart: deckTopY,
          yEnd: rampEndPosY,
          stepUpTolerance: 1.25,
        });
        this.stationWalkables.push({
          cx: pos.x,
          cz: pos.z,
          cosR,
          sinR,
          minLx,
          maxLx,
          minLz: -(halfLen + rampLen + 0.35),
          maxLz: -halfLen,
          kind: 'ramp_z',
          yStart: rampEndNegY,
          yEnd: deckTopY,
          stepUpTolerance: 1.25,
        });

        // 7 Slatted Wooden Waiting Benches per platform (with world-space seat coordinates for sitting NPCs!)
        for (const bz of [-48, -36, -24, -12, 0, 12, 50.5]) {
          const bx = side * (platCenterX + 1.85);
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.12, 3.2), darkWoodMat);
          seat.position.set(bx, 1.32, bz);
          const back = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 3.2), darkWoodMat);
          back.position.set(bx + side * 0.38, 1.72, bz);
          stationGrp.add(seat, back);
          for (const az of [bz - 1.45, bz + 1.45]) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.56, 8), ironMat);
            leg.position.set(bx, 1.04, az);
            stationGrp.add(leg);
          }

          // Register 2 sitting passenger slots on this bench facing toward the tracks!
          for (const seatOff of [-0.75, 0.75]) {
            const slx = bx - side * 0.08;
            const slz = bz + seatOff;
            const wx = pos.x + slx * cosR + slz * sinR;
            const wz = pos.z - slx * sinR + slz * cosR;
            // Local -side X faces the tracks -> world vector (-side * cosR, +side * sinR)
            const faceX = -side * cosR;
            const faceZ = side * sinR;
            benchSeats.push({
              stationName: st.name,
              x: wx,
              y: deckTopY,
              z: wz,
              heading: Math.atan2(-faceX, -faceZ),
              side,
            });
          }
        }

        // Freight crates, passenger trunks & spoked baggage carts near platform ends
        for (const [ox, oz, s] of [
          [2.1, -55.5, 1.3],
          [1.0, -57.2, 1.0],
          [2.1, 54.5, 1.25],
          [0.9, 56.2, 0.95],
        ]) {
          const cr = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.85, s), crateMat);
          cr.position.set(side * (platCenterX + ox), 0.85 + s * 0.42, oz);
          cr.rotation.y = (ox + oz) * 0.3;
          stationGrp.add(cr);
        }
        const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.6, 1.5), trunkMat);
        trunk.position.set(side * (platCenterX + 1.6), 1.15, -42.0);
        stationGrp.add(trunk);

        const cartX = side * (platCenterX + 1.2);
        const cartZ = -51.5;
        const cartBed = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.16, 2.7), darkWoodMat);
        cartBed.position.set(cartX, 1.25, cartZ);
        const cartRail = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.82, 0.12), darkWoodMat);
        cartRail.position.set(cartX, 1.66, cartZ - 1.26);
        stationGrp.add(cartBed, cartRail);
        for (const [wx, wz] of [
          [-0.75, -0.92],
          [0.75, -0.92],
          [-0.75, 0.92],
          [0.75, 0.92],
        ]) {
          const cw = buildHighPolySpokedWheel(0.38, 0.038, 8, ironMat, ironMat, brassMat);
          cw.rotation.y = Math.PI / 2;
          cw.position.set(cartX + wx, 1.18, cartZ + wz);
          stationGrp.add(cw);
        }

        // 8 Brass Station Oil Lanterns lighting each 128m platform
        for (const lz of [-56, -40, -24, -8, 8, 24, 40, 56]) {
          const lx = side * (platCenterX - platHalfW + 0.65);
          const lPost = new THREE.Mesh(lanternPostGeo, ironMat);
          lPost.position.set(lx, 0.75, lz);
          const globe = new THREE.Mesh(globeGeo, lampGlowMat);
          globe.position.set(lx, 4.6, lz);
          const cap = new THREE.Mesh(lanternCapGeo, brassMat);
          cap.position.set(lx, 4.78, lz);
          stationGrp.add(lPost, globe, cap);
        }

        // Tall Trackside Semaphore Signal Mast
        const semZ = side * 61.5;
        const semX = side * (platCenterX - platHalfW + 0.6);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 9.6, 14), ironMat);
        mast.position.set(semX, 5.5, semZ);
        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(2.1, 0.36, 0.1),
          new THREE.MeshStandardMaterial({ color: '#c84b31', roughness: 0.5 })
        );
        blade.position.set(semX - side * 0.95, 9.4, semZ);
        blade.rotation.z = side * -0.35;
        stationGrp.add(mast, blade);

        // Twin Giant Water Tank Towers (one servicing each wide express track, seated flush on local ground!)
        const wtLx = side * (platCenterX + platHalfW + 3.8);
        const wtLz = side * -54.0;
        const wtWx = pos.x + wtLx * cosR + wtLz * sinR;
        const wtWz = pos.z - wtLx * sinR + wtLz * cosR;
        const wtGroundLocalY = THREE.MathUtils.clamp(renderedTerrainHeightAt(wtWx, wtWz) - baseY, -3.0, 0.6);
        const wtGrp = new THREE.Group();
        wtGrp.position.set(wtLx, wtGroundLocalY, wtLz);
        for (const [lx, lz] of [
          [-1.6, -1.6],
          [1.6, -1.6],
          [-1.6, 1.6],
          [1.6, 1.6],
        ]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 9.2, 12), darkWoodMat);
          leg.position.set(lx, 2.8, lz);
          wtGrp.add(leg);
        }
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.85, 4.6, 24), platMat);
        tank.position.y = 9.2;
        for (let b = 0; b < 4; b++) {
          const hoop = new THREE.Mesh(new THREE.TorusGeometry(2.82 - b * 0.02, 0.05, 8, 28), ironMat);
          hoop.rotation.x = Math.PI / 2;
          hoop.position.y = 7.4 + b * 1.15;
          wtGrp.add(hoop);
        }
        const tankRoof = new THREE.Mesh(new THREE.ConeGeometry(3.2, 2.0, 24), roofMat);
        tankRoof.position.y = 12.5;
        const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 4.6, 14), ironMat);
        spout.rotation.z = side * (Math.PI / 2 + 0.35);
        spout.position.set(-side * 3.4, 7.8, 0);
        wtGrp.add(tank, tankRoof, spout);
        stationGrp.add(wtGrp);
      }

      // 2. MONUMENTAL 92m x 36.6m ARCHED OVERHEAD TRAIN SHED WRAPPING OVER BOTH WIDE TRACKS!
      const shedLen = 92;
      const shedHalfW = platCenterX + platHalfW + 0.5; // ~18.35m half-width -> 36.7m full span!
      const shedWallH = 11.4; // huge clearance above taller 2x-wide locomotives!

      const archSegs = 12;
      const archRoofW = shedHalfW * 2;
      for (let s = 0; s < archSegs; s++) {
        const a0 = -Math.PI * 0.44 + (s / archSegs) * Math.PI * 0.88;
        const a1 = -Math.PI * 0.44 + ((s + 1) / archSegs) * Math.PI * 0.88;
        const x0 = Math.sin(a0) * shedHalfW * 1.04;
        const y0 = shedWallH + Math.cos(a0) * 5.8;
        const x1 = Math.sin(a1) * shedHalfW * 1.04;
        const y1 = shedWallH + Math.cos(a1) * 5.8;
        const panelW = Math.hypot(x1 - x0, y1 - y0) + 0.1;
        const tilt = Math.atan2(y1 - y0, x1 - x0);
        const panel = new THREE.Mesh(new THREE.BoxGeometry(panelW, 0.28, shedLen), shedRoofMat);
        panel.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, -4);
        panel.rotation.z = tilt;
        panel.castShadow = true;
        stationGrp.add(panel);
      }

      // Grand Clerestory Daylight Ridge Skylight
      const ridgeBox = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.8, shedLen - 3), roofMat);
      ridgeBox.position.set(0, shedWallH + 6.2, -4);
      const ridgeGlowL = new THREE.Mesh(new THREE.PlaneGeometry(shedLen - 6, 0.95), windowGlowMat);
      ridgeGlowL.rotation.y = -Math.PI / 2;
      ridgeGlowL.position.set(-2.82, shedWallH + 5.95, -4);
      const ridgeGlowR = new THREE.Mesh(new THREE.PlaneGeometry(shedLen - 6, 0.95), windowGlowMat);
      ridgeGlowR.rotation.y = Math.PI / 2;
      ridgeGlowR.position.set(2.82, shedWallH + 5.95, -4);
      stationGrp.add(ridgeBox, ridgeGlowL, ridgeGlowR);

      // Steel-and-Timber Supporting Columns & Overhead Arch Trusses every 11.2m
      const bridgeY = 8.95;
      const bridgeZ = 20.0;
      const bridgeW = 5.2;
      const bridgeHalfSpan = platCenterX + platHalfW - 0.45;
      const bridgeSpan = bridgeHalfSpan * 2;
      const stairW = 3.3;
      const stairCenterAbsX = platCenterX + 1.15;
      const stairInnerAbsX = stairCenterAbsX - stairW * 0.5;
      const stairOuterAbsX = stairCenterAbsX + stairW * 0.5;

      const trussZs = [-48, -36.8, -25.6, -14.4, -3.2, 8.0, 19.2, 30.4, 41.6];
      for (const tz of trussZs) {
        const overlapsBridge = Math.abs(tz - bridgeZ) < bridgeW * 0.5 + 0.85;
        for (const side of [-1, 1]) {
          const outerCol = new THREE.Mesh(new THREE.BoxGeometry(0.46, shedWallH, 0.46), darkWoodMat);
          outerCol.position.set(side * (platCenterX + platHalfW - 0.42), shedWallH * 0.5 + 0.6, tz);
          stationGrp.add(outerCol);

          // Skip inner shed column inside the walkable overhead bridge deck (replaced by sturdy under-bridge support piers!)
          if (!overlapsBridge) {
            const innerCol = new THREE.Mesh(new THREE.BoxGeometry(0.38, shedWallH, 0.38), ironMat);
            innerCol.position.set(side * (platCenterX - platHalfW + 0.55), shedWallH * 0.5 + 0.6, tz);
            stationGrp.add(innerCol);
          }

          const knee = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.6, 0.22), ironMat);
          knee.position.set(side * (platCenterX - platHalfW + 1.6), shedWallH - 0.5, tz);
          knee.rotation.z = side * 0.62;
          stationGrp.add(knee);
        }
        const tieRod = new THREE.Mesh(new THREE.BoxGeometry(archRoofW - 1.4, 0.3, 0.26), ironMat);
        tieRod.position.set(0, shedWallH + 0.85, tz);
        const kingPost = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.8, 0.26), ironMat);
        kingPost.position.set(0, shedWallH + 3.25, tz);
        stationGrp.add(tieRod, kingPost);
      }

      // Giant Gilded Station Nameboards over BOTH shed portals
      for (const portalZ of [-50.2, 42.2]) {
        const portalBeam = new THREE.Mesh(new THREE.BoxGeometry(archRoofW - 0.8, 2.4, 0.46), darkWoodMat);
        portalBeam.position.set(0, shedWallH + 1.2, portalZ);
        const signOut = new THREE.Mesh(new THREE.PlaneGeometry(18.5, 2.8), signMat);
        signOut.position.set(0, shedWallH + 1.2, portalZ + (portalZ > 0 ? 0.28 : -0.28));
        if (portalZ < 0) signOut.rotation.y = Math.PI;
        stationGrp.add(portalBeam, signOut);
      }

      // 3. WALKABLE OVERHEAD CONCOURSE FOOTBRIDGE (y = 8.95m — clears locomotives!) + FULL-HEIGHT BALUSTRADES + STAIRS!
      const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(bridgeSpan, 0.42, bridgeW), platMat);
      bridgeDeck.position.set(0, bridgeY - 0.21, bridgeZ);
      bridgeDeck.receiveShadow = true;
      stationGrp.add(bridgeDeck);

      // Heavy steel under-deck girders + vertical structural support piers seated cleanly on both platforms
      for (const gz of [bridgeZ - bridgeW * 0.5 + 0.3, bridgeZ + bridgeW * 0.5 - 0.3]) {
        const girder = new THREE.Mesh(new THREE.BoxGeometry(bridgeSpan, 0.44, 0.28), ironMat);
        girder.position.set(0, bridgeY - 0.56, gz);
        stationGrp.add(girder);
      }
      const pierH = bridgeY - 0.85 - 0.4;
      for (const side of [-1, 1]) {
        for (const pz of [bridgeZ - bridgeW * 0.5 + 0.32, bridgeZ + bridgeW * 0.5 - 0.32]) {
          const innerPier = new THREE.Mesh(new THREE.BoxGeometry(0.46, pierH, 0.46), ironMat);
          innerPier.position.set(side * (platCenterX - platHalfW + 0.65), 0.85 + pierH * 0.5, pz);
          stationGrp.add(innerPier);
        }
      }

      // Helper: Build full-height timber-and-iron balustrade segments with top rail, mid rail, kickboard & vertical balusters
      const addBridgeBalustradeX = (x0: number, x1: number, zPos: number) => {
        const len = x1 - x0;
        if (len < 0.25) return;
        const cx = (x0 + x1) * 0.5;
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.2), darkWoodMat);
        topRail.position.set(cx, bridgeY + 1.28, zPos);
        const midRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.14), ironMat);
        midRail.position.set(cx, bridgeY + 0.72, zPos);
        const kickBoard = new THREE.Mesh(new THREE.BoxGeometry(len, 0.24, 0.16), darkWoodMat);
        kickBoard.position.set(cx, bridgeY + 0.12, zPos);
        stationGrp.add(topRail, midRail, kickBoard);
        const steps = Math.max(2, Math.round(len / 2.2));
        for (let bi = 0; bi <= steps; bi++) {
          const bx = THREE.MathUtils.lerp(x0 + 0.08, x1 - 0.08, bi / steps);
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.32, 0.14), ironMat);
          post.position.set(bx, bridgeY + 0.64, zPos);
          stationGrp.add(post);
        }
      };

      const northRailZ = bridgeZ - bridgeW * 0.5 + 0.12;
      const southRailZ = bridgeZ + bridgeW * 0.5 - 0.12;
      // Full North railing (zero gaps!)
      addBridgeBalustradeX(-bridgeHalfSpan, bridgeHalfSpan, northRailZ);
      // South railing cleanly split around the two open staircase entrances (ZERO railing bar across stair tops!)
      addBridgeBalustradeX(-stairInnerAbsX, stairInnerAbsX, southRailZ);
      addBridgeBalustradeX(-bridgeHalfSpan, -stairOuterAbsX, southRailZ);
      addBridgeBalustradeX(stairOuterAbsX, bridgeHalfSpan, southRailZ);

      // Full-height end-cap balustrades at BOTH outer ends (x = ±bridgeHalfSpan) so players can NEVER walk off either end!
      for (const side of [-1, 1]) {
        const ex = side * (bridgeHalfSpan - 0.12);
        const endTop = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, bridgeW), darkWoodMat);
        endTop.position.set(ex, bridgeY + 1.28, bridgeZ);
        const endMid = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, bridgeW), ironMat);
        endMid.position.set(ex, bridgeY + 0.72, bridgeZ);
        const endKick = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, bridgeW), darkWoodMat);
        endKick.position.set(ex, bridgeY + 0.12, bridgeZ);
        stationGrp.add(endTop, endMid, endKick);
        for (const ez of [bridgeZ - 2.4, bridgeZ - 0.8, bridgeZ + 0.8, bridgeZ + 2.4]) {
          const ep = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.32, 0.14), ironMat);
          ep.position.set(ex, bridgeY + 0.64, ez);
          stationGrp.add(ep);
        }
      }

      this.stationWalkables.push({
        cx: pos.x,
        cz: pos.z,
        cosR,
        sinR,
        minLx: -bridgeHalfSpan + 0.12,
        maxLx: bridgeHalfSpan - 0.12,
        minLz: bridgeZ - bridgeW * 0.5,
        maxLz: bridgeZ + bridgeW * 0.5,
        kind: 'flat',
        yStart: baseY + bridgeY,
        yEnd: baseY + bridgeY,
        stepUpTolerance: 1.45,
      });

      // Wide walkable timber staircases on BOTH platforms climbing smoothly from z = 43.0 up to z = 22.6!
      const stairZBot = 43.0;
      const stairZTop = bridgeZ + bridgeW * 0.5; // 22.6
      const stairLen = stairZBot - stairZTop; // 20.4m -> gentle ~21.6 deg slope!
      const stairRise = bridgeY - 0.85; // 8.1m
      const stairHyp = Math.hypot(stairLen, stairRise);
      const stairAngle = Math.atan2(stairRise, stairLen);
      const cosSt = Math.cos(stairAngle);
      const sinSt = Math.sin(stairAngle);

      for (const side of [-1, 1]) {
        const sx = side * stairCenterAbsX;
        const stairMidZ = (stairZTop + stairZBot) * 0.5;
        const stairMidY = (0.85 + bridgeY) * 0.5;

        // Sloped structural under-deck flush with top & bottom landings
        const stairDeck = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.36, stairHyp + 0.2), platMat);
        stairDeck.position.set(sx, stairMidY - 0.18 * cosSt, stairMidZ - 0.18 * sinSt);
        stairDeck.rotation.x = stairAngle;
        stairDeck.receiveShadow = true;
        stationGrp.add(stairDeck);

        // Stepped wooden treads along the full stair flight for authentic visual steps
        const treadCount = 24;
        for (let ti = 0; ti < treadCount; ti++) {
          const tf = (ti + 0.5) / treadCount;
          const tz = THREE.MathUtils.lerp(stairZTop, stairZBot, tf);
          const ty = THREE.MathUtils.lerp(bridgeY, 0.85, tf);
          const tread = new THREE.Mesh(new THREE.BoxGeometry(stairW - 0.18, 0.14, stairLen / treadCount + 0.12), darkWoodMat);
          tread.position.set(sx, ty - 0.07, tz);
          tread.receiveShadow = true;
          stationGrp.add(tread);
        }

        // Twin heavy timber side stringers + full-height sloped guardrails + vertical balustrade posts
        for (const hrOff of [-stairW * 0.5 + 0.08, stairW * 0.5 - 0.08]) {
          const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.52, stairHyp + 0.25), darkWoodMat);
          stringer.position.set(sx + hrOff, stairMidY - 0.08, stairMidZ);
          stringer.rotation.x = stairAngle;
          const hrTop = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, stairHyp + 0.25), darkWoodMat);
          hrTop.position.set(sx + hrOff, stairMidY + 1.24, stairMidZ);
          hrTop.rotation.x = stairAngle;
          const hrMid = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, stairHyp + 0.25), ironMat);
          hrMid.position.set(sx + hrOff, stairMidY + 0.68, stairMidZ);
          hrMid.rotation.x = stairAngle;
          stationGrp.add(stringer, hrTop, hrMid);

          // Vertical balustrade pickets connecting sloped handrail cleanly to stringer
          for (let pi = 0; pi <= 8; pi++) {
            const pf = pi / 8;
            const pz = THREE.MathUtils.lerp(stairZTop + 0.15, stairZBot - 0.15, pf);
            const py = THREE.MathUtils.lerp(bridgeY, 0.85, pf);
            const picket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 0.12), ironMat);
            picket.position.set(sx + hrOff, py + 0.62, pz);
            stationGrp.add(picket);
          }
        }

        // Grounded vertical timber support columns beneath the staircase down to platform deck
        for (const supF of [0.18, 0.44, 0.7]) {
          const sz = THREE.MathUtils.lerp(stairZTop, stairZBot, supF);
          const syTop = THREE.MathUtils.lerp(bridgeY, 0.85, supF) - 0.22;
          const colH = Math.max(0.4, syTop - 0.85);
          for (const colOff of [-stairW * 0.5 + 0.22, stairW * 0.5 - 0.22]) {
            const supCol = new THREE.Mesh(new THREE.BoxGeometry(0.28, colH, 0.28), darkWoodMat);
            supCol.position.set(sx + colOff, 0.85 + colH * 0.5, sz);
            stationGrp.add(supCol);
          }
        }

        this.stationWalkables.push({
          cx: pos.x,
          cz: pos.z,
          cosR,
          sinR,
          minLx: sx - stairW * 0.5 - 0.1,
          maxLx: sx + stairW * 0.5 + 0.1,
          minLz: stairZTop - 0.45,
          maxLz: stairZBot + 0.45,
          kind: 'stair_z',
          yStart: baseY + bridgeY,
          yEnd: deckTopY,
          stepUpTolerance: 1.55,
        });
      }

      // 4. GRAND TWO-STORY WESTERN TERMINAL DEPOT HALL ON OUTER CONCOURSE (+X SIDE)!
      const depotW = 13.5;
      const depotLen = 38;
      const depotH = 10.6;
      const depotX = platCenterX + platHalfW + depotW * 0.5 - 0.15;
      const depotZ = -6;

      const depotBody = new THREE.Mesh(new THREE.BoxGeometry(depotW, depotH, depotLen), platMat);
      depotBody.position.set(depotX, depotH * 0.5 + 0.5, depotZ);
      depotBody.castShadow = true;
      depotBody.receiveShadow = true;
      const depotFound = new THREE.Mesh(new THREE.BoxGeometry(depotW + 0.5, 10.5, depotLen + 0.5), stoneMat);
      depotFound.position.set(depotX, -4.75, depotZ);
      const depotRoof = new THREE.Mesh(new THREE.BoxGeometry(depotW + 2.2, 0.65, depotLen + 2.0), roofMat);
      depotRoof.position.set(depotX, depotH + 0.8, depotZ);
      const depotParapet = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.8, 16.5), darkWoodMat);
      depotParapet.position.set(depotX + depotW * 0.5 + 0.12, depotH + 1.8, depotZ);
      const outerSign = new THREE.Mesh(new THREE.PlaneGeometry(15.2, 2.3), signMat);
      outerSign.rotation.y = Math.PI / 2;
      outerSign.position.set(depotX + depotW * 0.5 + 0.45, depotH + 1.8, depotZ);
      stationGrp.add(depotBody, depotFound, depotRoof, depotParapet, outerSign);

      for (const wz of [-19, -12.5, -6, 0.5, 7, 13.5]) {
        for (const wy of [3.4, 7.6]) {
          const wIn = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.3), windowGlowMat);
          wIn.rotation.y = -Math.PI / 2;
          wIn.position.set(depotX - depotW * 0.5 - 0.07, wy, wz);
          const wOut = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.3), windowGlowMat);
          wOut.rotation.y = Math.PI / 2;
          wOut.position.set(depotX + depotW * 0.5 + 0.07, wy, wz);
          stationGrp.add(wIn, wOut);
        }
      }

      // Register COMPLETE solid colliders for EVERY station part!
      stationGrp.updateMatrixWorld(true);
      const addStBox = (
        lx: number,
        lz: number,
        w: number,
        d: number,
        tag: string,
        maxY?: number,
        minY?: number
      ) => {
        const wPt = new THREE.Vector3(lx, 0, lz).applyMatrix4(stationGrp.matrixWorld);
        colliders.addBox(wPt.x, wPt.z, w, d, rotY, tag, maxY, minY);
      };
      const addStCircle = (lx: number, lz: number, r: number, tag: string) => {
        const wPt = new THREE.Vector3(lx, 0, lz).applyMatrix4(stationGrp.matrixWorld);
        colliders.addCircle(wPt.x, wPt.z, r, tag);
      };

      for (const side of [-1, 1]) {
        const px = side * platCenterX;
        addStBox(px, 0, platW - 0.16, deckLen - 0.4, 'station_foundation', deckTopY - 0.42);
        for (const tz of trussZs) {
          const overlapsBridge = Math.abs(tz - bridgeZ) < bridgeW * 0.5 + 0.85;
          addStBox(side * (platCenterX + platHalfW - 0.42), tz, 0.6, 0.6, 'station_pillar', undefined, baseY - 0.2);
          if (!overlapsBridge) {
            addStBox(side * (platCenterX - platHalfW + 0.55), tz, 0.52, 0.52, 'station_pillar', undefined, baseY - 0.2);
          }
        }
        // Under-bridge support pier colliders (capped below bridge deck so they never obstruct bridge crossing!)
        for (const pz of [bridgeZ - bridgeW * 0.5 + 0.32, bridgeZ + bridgeW * 0.5 - 0.32]) {
          addStBox(
            side * (platCenterX - platHalfW + 0.65),
            pz,
            0.56,
            0.56,
            'station_bridge_pier',
            baseY + bridgeY - 0.5,
            baseY - 0.2
          );
        }
        for (const bz of [-48, -36, -24, -12, 0, 12, 50.5]) {
          addStBox(side * (platCenterX + 1.85), bz, 1.0, 3.25, 'station_bench', baseY + 3.4, baseY - 0.2);
        }
        for (const [ox, oz, s] of [
          [2.1, -55.5, 1.3],
          [1.0, -57.2, 1.0],
          [2.1, 54.5, 1.25],
          [0.9, 56.2, 0.95],
        ]) {
          addStBox(side * (platCenterX + ox), oz, s + 0.1, s + 0.1, 'station_crate', baseY + 3.2, baseY - 0.2);
        }
        addStBox(side * (platCenterX + 1.6), -42.0, 1.05, 1.6, 'station_trunk', baseY + 3.0, baseY - 0.2);
        addStBox(side * (platCenterX + 1.2), -51.5, 1.65, 2.8, 'station_cart', baseY + 3.0, baseY - 0.2);
        addStCircle(side * (platCenterX + platHalfW + 3.8), side * -54.0, 2.9, 'station_tower');
        addStCircle(side * (platCenterX - platHalfW + 0.6), side * 61.5, 0.34, 'station_semaphore');
        for (const lz of [-56, -40, -24, -8, 8, 24, 40, 56]) {
          addStCircle(side * (platCenterX - platHalfW + 0.65), lz, 0.26, 'station_lantern');
        }
      }

      addStBox(depotX, depotZ, depotW + 0.4, depotLen + 0.4, 'station_depot_hall');

      // COMPLETE Overhead Crossing Guardrail Colliders (North edge, split South edge around stairs, & BOTH outer ends!)
      const brMinY = baseY + bridgeY - 0.65;
      const brMaxY = baseY + bridgeY + 2.8;
      // Full North guardrail across entire bridge span
      addStBox(0, northRailZ, bridgeSpan + 0.35, 0.44, 'station_bridge_rail', brMaxY, brMinY);
      // South guardrail center span across both tracks (flush to inner stair edges!)
      addStBox(0, southRailZ, stairInnerAbsX * 2 + 0.2, 0.44, 'station_bridge_rail', brMaxY, brMinY);
      // South guardrail outer stubs + Full outer end-cap guardrails at x = ±bridgeHalfSpan
      const outerStubLen = Math.max(0.4, bridgeHalfSpan - stairOuterAbsX);
      const outerStubCx = stairOuterAbsX + outerStubLen * 0.5;
      for (const side of [-1, 1]) {
        addStBox(side * outerStubCx, southRailZ, outerStubLen + 0.25, 0.44, 'station_bridge_rail', brMaxY, brMinY);
        addStBox(
          side * (bridgeHalfSpan - 0.08),
          bridgeZ,
          0.44,
          bridgeW + 0.35,
          'station_bridge_end_rail',
          brMaxY,
          brMinY
        );

        // Stepped solid guardrail colliders climbing along BOTH sides of each staircase (prevents falling off stairs
        // while keeping the platform space cleanly walkable underneath the upper half of the staircase!)
        const sx = side * stairCenterAbsX;
        const stairSegs = 6;
        const segLen = stairLen / stairSegs;
        for (let si = 0; si < stairSegs; si++) {
          const f0 = si / stairSegs;
          const f1 = (si + 1) / stairSegs;
          const segMidZ = THREE.MathUtils.lerp(stairZTop, stairZBot, (f0 + f1) * 0.5);
          const segHighY = baseY + THREE.MathUtils.lerp(bridgeY, 0.85, f0);
          const segLowY = baseY + THREE.MathUtils.lerp(bridgeY, 0.85, f1);
          for (const railSign of [-1, 1]) {
            const rx = sx + railSign * (stairW * 0.5 + 0.08);
            addStBox(
              rx,
              segMidZ,
              0.36,
              segLen + 0.35,
              'station_stair_rail',
              segHighY + 2.5,
              segLowY - 0.45
            );
          }
        }
      }

      // Save station passenger zone metadata so NPCs sit on benches, stroll platforms & board trains!
      this.stationZones.push({
        stationName: st.name,
        cx: pos.x,
        cz: pos.z,
        deckY: deckTopY,
        cosR,
        sinR,
        platCenterX,
        platHalfW,
        halfLen,
        benches: benchSeats,
      });

      if (virtualLights) {
        for (const side of [-1, 1]) {
          const wLight = new THREE.Vector3(side * platCenterX, 6.2, -4).applyMatrix4(stationGrp.matrixWorld);
          virtualLights.push({
            x: wLight.x,
            y: wLight.y,
            z: wLight.z,
            color: 0xffbb66,
            baseIntensity: 3.2,
            distance: 56,
            decay: 1.4,
            isNightLantern: false,
            phase: virtualLights.length * 1.7,
          });
        }
      }

      mergeStaticGroupByMaterial(stationGrp);
      freezeStaticHierarchy(stationGrp);
      this.stationGroups.push(stationGrp);
      this.group.add(stationGrp);
      this.registerGroupBounds(stationGrp, this.stationBounds, 85, 0);

      // BIG FOREST LUMBERYARD AT COPPER WELLS LUMBERYARD (Sawmill Shed, Giant Log Stacks & Live Timber Loading Cranes!)
      if (st.name.includes('Copper Wells')) {
        this.buildCopperWellsLumberyard(
          pos,
          rotY,
          platCenterX,
          platHalfW,
          textures,
          colliders,
          platMat,
          darkWoodMat,
          roofMat,
          ironMat
        );
      } else if (st.name.includes('Drybone') || st.name.includes('Ironwood')) {
        this.buildTimberUnloadingDeck(
          st.name.includes('Ironwood') ? 'Ironwood' : 'Drybone',
          pos,
          rotY,
          platCenterX,
          platHalfW,
          textures,
          colliders,
          darkWoodMat,
          ironMat
        );
      }
    }
  }

  /**
   * Builds trackside Timber Unloading Decks / Stacked Lumber Receiving Skids + Wooden Jib-Boom Derricks
   * right beside the stopped timber carriage bays (z = +-56.8) at Drybone Gulch & Ironwood Rail Depot!
   */
  private buildTimberUnloadingDeck(
    stationKey: 'Drybone' | 'Ironwood',
    stationPos: THREE.Vector3,
    rotY: number,
    platCenterX: number,
    platHalfW: number,
    textures: ProceduralTextureSet,
    colliders: ColliderRegistry,
    darkWoodMat: THREE.MeshStandardMaterial,
    ironMat: THREE.MeshStandardMaterial
  ) {
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    const localGroundY = (lx: number, lz: number) => {
      const wx = stationPos.x + lx * cosR + lz * sinR;
      const wz = stationPos.z - lx * sinR + lz * cosR;
      return THREE.MathUtils.clamp(renderedTerrainHeightAt(wx, wz) - stationPos.y, -3.5, 1.5);
    };

    const barkLogMat = new THREE.MeshStandardMaterial({
      map: textures.woodDark,
      normalMap: textures.woodPlankNormal,
      color: '#634631',
      roughness: 0.9,
    });
    const skidGrp = new THREE.Group();
    skidGrp.position.set(stationPos.x, stationPos.y, stationPos.z);
    skidGrp.rotation.y = rotY;

    const animGrp = new THREE.Group();
    animGrp.position.set(stationPos.x, stationPos.y, stationPos.z);
    animGrp.rotation.y = rotY;

    const deckLogGeo = new THREE.CylinderGeometry(0.42, 0.45, 10.6, 10);
    deckLogGeo.rotateX(Math.PI / 2);

    // Opposite each water tower (Track A Car 10 stops at lz = -56.8 -> -X yard; Track B Car 10 at lz = +56.8 -> +X yard)
    for (const dir of [1, -1] as (1 | -1)[]) {
      const side = -dir; // -1 for Track A (lz = -56.8), +1 for Track B (lz = +56.8)
      const dx = side * (platCenterX + platHalfW + 4.8); // ~22.6m from centerline (clear of depot, towers & Ironwood Town!)
      const dz = -dir * 56.8;
      const gy = localGroundY(dx, dz);

      // Heavy timber receiving skids + iron end-retaining stakes
      for (const sz of [-4.0, 0, 4.0]) {
        const skid = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.48, 0.52), darkWoodMat);
        skid.position.set(dx, gy + 0.24, dz + sz);
        skid.receiveShadow = true;
        skidGrp.add(skid);
      }
      for (const sxOff of [-2.6, 2.6]) {
        for (const sz of [-3.4, 3.4]) {
          const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 3.2, 8), ironMat);
          stake.position.set(dx + sxOff, gy + 1.55, dz + sz);
          skidGrp.add(stake);
        }
      }

      // Rustic Wooden Trackside Timber Unloading Derrick Mast & Pivoting Jib Boom
      const mastX = dx - side * 1.4;
      const mastZ = dz + dir * 6.4;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 8.6, 10), darkWoodMat);
      mast.position.set(mastX, gy + 4.3, mastZ);
      skidGrp.add(mast);

      const boomPivot = new THREE.Group();
      boomPivot.position.set(mastX, gy + 7.4, mastZ);
      const boomArm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 10.5), darkWoodMat);
      boomArm.position.set(0, 0.9, -dir * 4.8);
      boomArm.rotation.x = dir * 0.2;
      const hoistLine = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.6, 6), ironMat);
      hoistLine.position.set(0, -0.4, -dir * 9.2);
      boomPivot.add(boomArm, hoistLine);
      animGrp.add(boomPivot);

      // Dynamic stack of 9 receiving pine logs on the unloading deck (visibly fills as train unloads!)
      const deckLogs: THREE.Mesh[] = [];
      for (let li = 0; li < 9; li++) {
        const row = li < 4 ? 0 : li < 7 ? 1 : 2;
        const col = row === 0 ? li - 1.5 : row === 1 ? li - 5.0 : li - 7.5;
        const log = new THREE.Mesh(deckLogGeo, barkLogMat);
        log.position.set(dx + col * 0.96, gy + 0.88 + row * 0.72, dz);
        log.castShadow = row === 2;
        log.receiveShadow = true;
        log.visible = li < 3; // Start with a modest base stack of 3 logs on the skid
        animGrp.add(log);
        deckLogs.push(log);
      }

      this.unloadingDecks.push({
        stationKey,
        direction: dir,
        logs: deckLogs,
        boom: boomPivot,
        fill: 0.34,
        phase: dir > 0 ? 0 : Math.PI,
      });

      const wx = stationPos.x + dx * cosR + dz * sinR;
      const wz = stationPos.z - dx * sinR + dz * cosR;
      colliders.addBox(wx, wz, 5.8, 11.4, rotY, 'station_timber_deck', stationPos.y + 6, stationPos.y - 2);
      const mastWx = stationPos.x + mastX * cosR + mastZ * sinR;
      const mastWz = stationPos.z - mastX * sinR + mastZ * cosR;
      colliders.addCircle(mastWx, mastWz, 0.45, 'station_derrick_mast');
    }

    skidGrp.updateMatrixWorld(true);
    mergeStaticGroupByMaterial(skidGrp);
    freezeStaticHierarchy(skidGrp);
    this.stationGroups.push(skidGrp);
    this.group.add(skidGrp);
    this.registerGroupBounds(skidGrp, this.stationBounds, 85, 0);

    this.group.add(animGrp);
    this.registerGroupBounds(animGrp, this.stationBounds, 85, 10);
  }

  /**
   * Builds a massive industrial forest Lumberyard flanking Copper Wells Station with giant stacked pine log decks,
   * sawed lumber piles, an animated circular sawmill shed, and twin live overhead timber loading gantry cranes!
   */
  private buildCopperWellsLumberyard(
    stationPos: THREE.Vector3,
    rotY: number,
    platCenterX: number,
    platHalfW: number,
    textures: ProceduralTextureSet,
    colliders: ColliderRegistry,
    platMat: THREE.MeshStandardMaterial,
    darkWoodMat: THREE.MeshStandardMaterial,
    roofMat: THREE.MeshStandardMaterial,
    ironMat: THREE.MeshStandardMaterial
  ) {
    const yardStatic = new THREE.Group();
    yardStatic.position.set(stationPos.x, stationPos.y, stationPos.z);
    yardStatic.rotation.y = rotY;
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    const localGroundY = (lx: number, lz: number) => {
      const wx = stationPos.x + lx * cosR + lz * sinR;
      const wz = stationPos.z - lx * sinR + lz * cosR;
      return THREE.MathUtils.clamp(renderedTerrainHeightAt(wx, wz) - stationPos.y, -3.5, 1.5);
    };
    const addYardCollider = (lx: number, lz: number, w: number, d: number, label: string, rotOff = 0) => {
      const wx = stationPos.x + lx * cosR + lz * sinR;
      const wz = stationPos.z - lx * sinR + lz * cosR;
      colliders.addBox(wx, wz, w, d, rotY + rotOff, label, stationPos.y + 12, stationPos.y - 3);
    };

    const barkLogMat = new THREE.MeshStandardMaterial({
      map: textures.woodDark,
      normalMap: textures.woodPlankNormal,
      color: '#5c412d',
      roughness: 0.92,
    });
    const freshTimberMat = new THREE.MeshStandardMaterial({
      map: textures.woodPlank,
      normalMap: textures.woodPlankNormal,
      color: '#cfa46e',
      roughness: 0.82,
    });
    const sawSteelMat = new THREE.MeshStandardMaterial({
      color: '#cfd5dc',
      roughness: 0.24,
      metalness: 0.92,
    });

    // Helper: Build a towering stacked pyramid of freshly felled 11m pine timber logs!
    const logGeo = new THREE.CylinderGeometry(0.46, 0.5, 11.2, 10);
    logGeo.rotateX(Math.PI / 2);
    const addLogDeck = (cx: number, cz: number, baseCols: number, rows: number, rotOff = 0) => {
      const g = new THREE.Group();
      g.position.set(cx, localGroundY(cx, cz), cz);
      g.rotation.y = rotOff;
      // Timber skid sleepers beneath log pile
      for (const sz of [-4.2, 0, 4.2]) {
        const skid = new THREE.Mesh(new THREE.BoxGeometry(baseCols * 1.05 + 1.2, 0.45, 0.48), darkWoodMat);
        skid.position.set(0, 0.22, sz);
        g.add(skid);
      }
      for (let r = 0; r < rows; r++) {
        const cols = Math.max(1, baseCols - r);
        for (let c = 0; c < cols; c++) {
          const lx = (c - (cols - 1) * 0.5) * 1.02;
          const ly = 0.88 + r * 0.84;
          const m = new THREE.Mesh(logGeo, barkLogMat);
          m.position.set(lx, ly, 0);
          m.castShadow = r === rows - 1;
          m.receiveShadow = true;
          g.add(m);
        }
      }
      // Retaining end stakes
      for (const side of [-1, 1]) {
        for (const sz of [-3.6, 3.6]) {
          const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, rows * 0.95 + 1.4, 8), darkWoodMat);
          stake.position.set(side * (baseCols * 0.54 + 0.2), (rows * 0.95 + 1.4) * 0.5, sz);
          g.add(stake);
        }
      }
      yardStatic.add(g);
      addYardCollider(cx, cz, baseCols * 1.12 + 0.8, 11.6, 'lumberyard_logs', rotOff);
    };

    // Helper: Build crisp sawed golden lumber plank stacks!
    const addPlankStack = (cx: number, cz: number, w: number, h: number, l: number) => {
      const gy = localGroundY(cx, cz);
      const stack = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), freshTimberMat);
      stack.position.set(cx, gy + h * 0.5, cz);
      stack.castShadow = true;
      stack.receiveShadow = true;
      yardStatic.add(stack);
      for (const sz of [-l * 0.36, 0, l * 0.36]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, h + 0.08, 0.16), ironMat);
        strap.position.set(cx, gy + h * 0.5, cz + sz);
        yardStatic.add(strap);
      }
      addYardCollider(cx, cz, w + 0.4, l + 0.4, 'lumberyard_planks');
    };

    // 1. Massive Timber Log Decks & Cut Lumber Yards flanking BOTH outer sides of Copper Wells Lumberyard!
    const outerX = platCenterX + platHalfW + 9.5;
    addLogDeck(-outerX, -34, 6, 4);
    addLogDeck(-outerX, -14, 7, 5);
    addLogDeck(-outerX, 14, 6, 4);
    addLogDeck(-outerX, 34, 5, 4);
    addLogDeck(-(outerX + 12.5), -24, 6, 4);
    addLogDeck(-(outerX + 12.5), 4, 6, 5);

    addPlankStack(outerX + 14.5, -36, 5.2, 3.4, 12.0);
    addPlankStack(outerX + 14.5, -20, 5.2, 3.8, 12.0);
    addPlankStack(outerX + 14.5, 22, 5.2, 3.4, 12.0);
    addPlankStack(outerX + 14.5, 38, 5.2, 3.0, 12.0);
    addLogDeck(outerX + 15.0, 44, 5, 4, Math.PI * 0.5);

    // 2. Giant Open-Timber Steam Sawmill Millhouse on the -X Timber Yard side!
    const millX = -(outerX + 15.0);
    const millZ = 28;
    const millW = 14.5;
    const millL = 24.0;
    const millH = 8.4;
    const millBaseY = localGroundY(millX, millZ);
    const millFloor = new THREE.Mesh(new THREE.BoxGeometry(millW, 2.8, millL), platMat);
    millFloor.position.set(millX, millBaseY - 0.5, millZ);
    millFloor.receiveShadow = true;
    const millRoofL = new THREE.Mesh(new THREE.BoxGeometry(millW * 0.62, 0.35, millL + 2.4), roofMat);
    millRoofL.position.set(millX - millW * 0.25, millBaseY + millH + 1.5, millZ);
    millRoofL.rotation.z = 0.34;
    const millRoofR = new THREE.Mesh(new THREE.BoxGeometry(millW * 0.62, 0.35, millL + 2.4), roofMat);
    millRoofR.position.set(millX + millW * 0.25, millBaseY + millH + 1.5, millZ);
    millRoofR.rotation.z = -0.34;
    const millStack = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.9, 13.5, 14), ironMat);
    millStack.position.set(millX - 4.2, millBaseY + millH + 4.5, millZ - 7.5);
    const sawTable = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.4, 12.0), darkWoodMat);
    sawTable.position.set(millX + 1.2, millBaseY + 1.6, millZ);
    yardStatic.add(millFloor, millRoofL, millRoofR, millStack, sawTable);
    for (const px of [-millW * 0.46, millW * 0.46]) {
      for (const pz of [-millL * 0.44, -millL * 0.14, millL * 0.14, millL * 0.44]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, millH, 0.55), darkWoodMat);
        col.position.set(millX + px, millBaseY + millH * 0.5 + 0.5, millZ + pz);
        yardStatic.add(col);
      }
    }
    addYardCollider(millX, millZ, millW, millL, 'lumberyard_sawmill');

    // 3. Two Towering Overhead Timber Loading Gantry Cranes Straddling BOTH Express Tracks
    // Positioned at gz = -56.8 (Track A Car 10) & gz = +56.8 (Track B Car 10) — right over the open timber carriages!
    const gantrySpan = (outerX + 4.5) * 2;
    const gantryH = 15.2;
    for (const gz of [-56.8, 56.8]) {
      for (const side of [-1, 1]) {
        const gx = side * (outerX + 3.5);
        for (const dz of [-2.4, 2.4]) {
          const legFootY = Math.min(-2.5, localGroundY(gx, gz + dz) - 1.5);
          const legH = gantryH - legFootY;
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.75, legH, 0.75), darkWoodMat);
          leg.position.set(gx, legFootY + legH * 0.5, gz + dz);
          yardStatic.add(leg);
          addYardCollider(gx, gz + dz, 0.9, 0.9, 'lumberyard_crane_leg');
        }
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 5.6), darkWoodMat);
        brace.position.set(gx, gantryH - 2.2, gz);
        yardStatic.add(brace);
      }
      // Twin steel I-beam overhead crane rails spanning cleanly above the designated timber carriage bay!
      for (const dz of [-1.4, 1.4]) {
        const girder = new THREE.Mesh(new THREE.BoxGeometry(gantrySpan, 0.95, 0.48), ironMat);
        girder.position.set(0, gantryH, gz + dz);
        yardStatic.add(girder);
      }
    }

    yardStatic.updateMatrixWorld(true);
    mergeStaticGroupByMaterial(yardStatic);
    freezeStaticHierarchy(yardStatic);
    this.stationGroups.push(yardStatic);
    this.group.add(yardStatic);
    this.registerGroupBounds(yardStatic, this.stationBounds, 85, 0);

    // 4. Live Animated Sawmill Circular Sawblade + Swinging Timber Crane Hoists (NOT frozen so they animate smoothly!)
    const animGrp = new THREE.Group();
    animGrp.position.set(stationPos.x, stationPos.y, stationPos.z);
    animGrp.rotation.y = rotY;

    const blade = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.08, 24), sawSteelMat);
    blade.rotation.z = Math.PI / 2;
    blade.position.set(millX + 1.2, millBaseY + 2.55, millZ);
    animGrp.add(blade);
    this.lumberSawBlade = blade;

    const hoistLogGeo = new THREE.CylinderGeometry(0.38, 0.4, 8.8, 10);
    hoistLogGeo.rotateX(Math.PI / 2);
    for (let hi = 0; hi < 2; hi++) {
      const dir: 1 | -1 = hi === 0 ? 1 : -1;
      const gz = hi === 0 ? -56.8 : 56.8;
      const trolley = new THREE.Group();
      trolley.position.set(-outerX + 2.0, gantryH - 0.5, gz);

      const carriage = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 3.4), ironMat);
      trolley.add(carriage);

      const bundle = new THREE.Group();
      bundle.position.set(0, -4.6, 0);
      // Twin iron hoist chains + spreader bar + strapped pine log bundle lowered directly INTO the timber carriage!
      const spreader = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 5.4), ironMat);
      spreader.position.set(0, 1.05, 0);
      bundle.add(spreader);
      for (const cz of [-2.4, 2.4]) {
        const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 12.6, 6), ironMat);
        chain.position.set(0, 7.35, cz);
        bundle.add(chain);
      }
      const carriedLogs = new THREE.Group();
      for (const [bx, by] of [
        [-0.44, 0],
        [0.44, 0],
        [0, 0.68],
      ]) {
        const hLog = new THREE.Mesh(hoistLogGeo, barkLogMat);
        hLog.position.set(bx, by, 0);
        hLog.castShadow = true;
        carriedLogs.add(hLog);
      }
      bundle.add(carriedLogs);
      trolley.add(bundle);
      animGrp.add(trolley);
      this.lumberHoists.push({ trolley, bundle, carriedLogs, direction: dir, phase: hi * Math.PI });
    }
    this.group.add(animGrp);
    animGrp.updateMatrixWorld(true);
    this.registerGroupBounds(animGrp, this.stationBounds, 85, 18);
  }

  private registerGroupBounds(
    group: THREE.Group,
    target: CachedGroupBounds[],
    extraDist: number,
    radiusPad = 0
  ) {
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(group);
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    target.push({
      group,
      cx: sphere.center.x,
      cy: sphere.center.y,
      cz: sphere.center.z,
      radius: sphere.radius + radiusPad,
      extraDist,
    });
  }

  private buildExpressTrain(
    textures: ProceduralTextureSet,
    cfg: {
      id: string;
      name: string;
      mapColor: string;
      direction: 1 | -1;
      trackOffset: number;
      startDist: number;
      maxSpeed: number;
      coachColor: string;
      freightColor: string;
      wheelColor: string;
      brassTint: string;
    }
  ): TrainConsist {
    const blackIron = new THREE.MeshStandardMaterial({
      map: textures.rustIron,
      color: '#1e1c1b',
      roughness: 0.4,
      metalness: 0.84,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: cfg.brassTint,
      roughness: 0.24,
      metalness: 0.9,
    });
    const wheelAccent = new THREE.MeshStandardMaterial({
      color: cfg.wheelColor,
      roughness: 0.46,
      metalness: 0.58,
    });
    const liveryWood = new THREE.MeshStandardMaterial({
      map: textures.woodPlank,
      color: cfg.coachColor,
      roughness: 0.68,
    });
    const goldTrimWood = new THREE.MeshStandardMaterial({
      map: textures.woodPlank,
      color: '#b88844',
      roughness: 0.62,
    });
    const freightWood = new THREE.MeshStandardMaterial({
      map: textures.woodDark,
      color: cfg.freightColor,
      roughness: 0.84,
    });
    const coachWindowMat = new THREE.MeshStandardMaterial({
      color: '#524436',
      emissive: new THREE.Color('#ff9d3b'),
      emissiveIntensity: 0.12,
      roughness: 0.16,
      metalness: 0.2,
    });
    coachWindowMat.userData.skipWetness = true;

    const headlampLensMat = new THREE.MeshStandardMaterial({
      color: '#fff6de',
      emissive: new THREE.Color('#ffd98c'),
      emissiveIntensity: 0.35,
      roughness: 0.12,
      metalness: 0.1,
    });
    headlampLensMat.userData.skipWetness = true;

    const markerLampMat = new THREE.MeshStandardMaterial({
      color: '#ffdd94',
      emissive: new THREE.Color('#ffaa38'),
      emissiveIntensity: 0.25,
      roughness: 0.18,
    });
    markerLampMat.userData.skipWetness = true;

    const fireboxMat = new THREE.MeshStandardMaterial({
      color: '#ff9038',
      emissive: new THREE.Color('#ff4d0e'),
      emissiveIntensity: 1.4,
      roughness: 0.4,
    });
    fireboxMat.userData.skipWetness = true;

    const tailLanternMat = new THREE.MeshStandardMaterial({
      color: '#ff421e',
      emissive: new THREE.Color('#ff2808'),
      emissiveIntensity: 0.45,
      roughness: 0.18,
    });
    tailLanternMat.userData.skipWetness = true;

    const headlampBeamOuterMat = new THREE.MeshBasicMaterial({
      map: this.beamTex,
      color: '#ffd894',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const headlampBeamInnerMat = new THREE.MeshBasicMaterial({
      map: this.beamTex,
      color: '#fff2cf',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const headlampHaloMat = new THREE.MeshBasicMaterial({
      map: this.haloTex,
      color: '#ffe2a6',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const windowSpillMat = new THREE.MeshBasicMaterial({
      map: this.windowSpillTex,
      color: '#ffb658',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const tailHaloMat = new THREE.MeshBasicMaterial({
      map: this.haloTex,
      color: '#ff4b22',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const windowSpillMeshes: THREE.Mesh[] = [];
    const makeSpillQuadGeo = (side: -1 | 1): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry();
      const xIn = side * 2.55;
      const xOut = side * 6.45;
      const yTop = 3.68;
      const yBot = 0.92;
      const zIn = 5.65;
      const zOut = 6.2;
      const pos = new Float32Array([
        xIn, yTop, -zIn,
        xIn, yTop, zIn,
        xOut, yBot, -zOut,
        xOut, yBot, zOut,
      ]);
      const uv = new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]);
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex([0, 2, 1, 1, 2, 3]);
      return g;
    };
    const spillGeoL = makeSpillQuadGeo(-1);
    const spillGeoR = makeSpillQuadGeo(1);

    const coalMat = new THREE.MeshStandardMaterial({ color: '#141313', roughness: 0.95 });
    const diaphragmMat = new THREE.MeshStandardMaterial({ color: '#1a1817', roughness: 0.92, metalness: 0.08 });
    const steelMat = new THREE.MeshStandardMaterial({ color: '#a8a29c', roughness: 0.26, metalness: 0.92 });
    const logMat = new THREE.MeshStandardMaterial({ map: textures.pineBark, roughness: 0.9 });
    const crateMat = new THREE.MeshStandardMaterial({ map: textures.woodPlank, color: '#b58a5e', roughness: 0.86 });

    const cars: TrainCar[] = [];
    const connectors: TrainConnector[] = [];
    const shutters: TrainShutter[] = [];
    const smokeTip = new THREE.Object3D();
    const wheelJetL = new THREE.Object3D();
    const wheelJetR = new THREE.Object3D();
    const boardingAnchor = new THREE.Object3D();

    // Shootable vintage 1880s slatted wooden window shutters + splintered hinge stubs (shared mats/geos, never merged!)
    const shutterMat = new THREE.MeshStandardMaterial({
      map: this.shutterTex,
      roughness: 0.78,
      metalness: 0.06,
    });
    const brokenStubMat = new THREE.MeshStandardMaterial({
      map: textures.woodDark,
      color: '#6b472a',
      roughness: 0.92,
    });
    const coachShutterGeo = new THREE.BoxGeometry(0.11, 1.4, 0.44);
    const mailShutterGeo = new THREE.BoxGeometry(0.11, 1.04, 0.46);
    const cabooseShutterGeo = new THREE.BoxGeometry(0.11, 1.2, 0.46);
    const brokenStubGeo = new THREE.BoxGeometry(0.11, 0.34, 0.16);
    const addShootableShutter = (
      parent: THREE.Group,
      carIndex: number,
      side: -1 | 1,
      xPos: number,
      yPos: number,
      zPos: number,
      geo: THREE.BufferGeometry,
      widthZ: number,
      heightY: number
    ) => {
      const shMesh = new THREE.Mesh(geo, shutterMat);
      shMesh.position.set(xPos, yPos, zPos);
      shMesh.castShadow = true;
      parent.add(shMesh);

      const stub = new THREE.Mesh(brokenStubGeo, brokenStubMat);
      stub.position.set(xPos, yPos - heightY * 0.28, zPos + (zPos >= 0 ? -widthZ * 0.26 : widthZ * 0.26));
      stub.rotation.x = zPos >= 0 ? 0.32 : -0.32;
      stub.visible = false;
      parent.add(stub);

      shutters.push({
        carIndex,
        mesh: shMesh,
        brokenStubMesh: stub,
        localPos: new THREE.Vector3(xPos, yPos, zPos),
        localNormal: new THREE.Vector3(side, 0, 0),
        halfW: widthZ * 0.5 + 0.08,
        halfH: heightY * 0.5 + 0.08,
        halfD: 0.15,
        intact: true,
        repairTimer: 0,
      });
    };

    // Shared end-frame heavy iron buffer beam + twin spring buffers + coupler pocket mounted cleanly on car ends
    const endBeamGeo = new THREE.BoxGeometry(4.62, 0.34, 0.24);
    const bufferShaftGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.34, 10);
    bufferShaftGeo.rotateX(Math.PI / 2);
    const bufferPlateGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.08, 14);
    bufferPlateGeo.rotateX(Math.PI / 2);
    const couplerPocketGeo = new THREE.BoxGeometry(0.56, 0.44, 0.32);
    const addEndCouplerGear = (parent: THREE.Group, zFace: number, dirSign: 1 | -1) => {
      const beam = new THREE.Mesh(endBeamGeo, blackIron);
      beam.position.set(0, 1.32, zFace + dirSign * 0.08);
      const pocket = new THREE.Mesh(couplerPocketGeo, blackIron);
      pocket.position.set(0, 1.28, zFace + dirSign * 0.22);
      parent.add(beam, pocket);
      for (const bx of [-1.46, 1.46]) {
        const shaft = new THREE.Mesh(bufferShaftGeo, steelMat);
        shaft.position.set(bx, 1.28, zFace + dirSign * 0.22);
        const plate = new THREE.Mesh(bufferPlateGeo, blackIron);
        plate.position.set(bx, 1.28, zFace + dirSign * 0.36);
        parent.add(shaft, plate);
      }
    };

    // Wide heavy-gauge spoked wheels sitting squarely on +-1.55m rails!
    const addWheels = (
      parent: THREE.Group,
      zList: number[],
      radius: number,
      mat: THREE.Material,
      spokes = 10
    ) => {
      const list: THREE.Object3D[] = [];
      const axleGeo = new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, RAIL_GAUGE_HALF * 2 + 0.12, 12);
      axleGeo.rotateZ(Math.PI / 2);
      for (const z of zList) {
        const axleGroup = new THREE.Group();
        axleGroup.position.set(0, radius + 0.24, z);
        const axle = new THREE.Mesh(axleGeo, steelMat);
        const wL = buildHighPolySpokedWheel(radius, radius * 0.13, spokes, mat, steelMat, brassMat);
        wL.rotation.y = Math.PI / 2;
        wL.position.x = -RAIL_GAUGE_HALF;
        const wR = buildHighPolySpokedWheel(radius, radius * 0.13, spokes, mat, steelMat, brassMat);
        wR.rotation.y = Math.PI / 2;
        wR.position.x = RAIL_GAUGE_HALF;
        axleGroup.add(axle, wL, wR);
        parent.add(axleGroup);
        list.push(axleGroup);
      }
      return list;
    };

    // -------------------------------------------------------------------------
    // CAR 1: VINTAGE 1880s OLD WEST 4-6-0 "AMERICAN" STEAM LOCOMOTIVE (4.9m wide!)
    // -------------------------------------------------------------------------
    const loco = new THREE.Group();
    const sideRods: THREE.Object3D[] = [];
    const vintageTimberMat = new THREE.MeshStandardMaterial({
      map: textures.woodDark,
      color: '#4e3120',
      roughness: 0.78,
    });
    const crimsonWheelMat = new THREE.MeshStandardMaterial({
      color: cfg.direction > 0 ? '#9e2118' : '#8a231c',
      roughness: 0.4,
      metalness: 0.45,
    });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(4.35, 0.62, 12.6), blackIron);
    chassis.position.set(0, 1.48, 0);
    chassis.castShadow = true;
    loco.add(chassis);

    // Wide riveted steel running boards with brass outer edge trim on both sides of the boiler
    for (const side of [-1, 1]) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 8.2), blackIron);
      board.position.set(side * 2.08, 2.25, 1.4);
      const boardTrim = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 8.2), brassMat);
      boardTrim.position.set(side * 2.46, 2.25, 1.4);
      loco.add(board, boardTrim);
    }

    // Massive Riveted Cylindrical Boiler & Domed Smokebox with External Brass Bands
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(1.68, 1.72, 7.6, 36, 4), blackIron);
    boiler.rotation.x = Math.PI / 2;
    boiler.position.set(0, 3.25, 1.7);
    boiler.castShadow = true;
    loco.add(boiler);

    const smokeboxDoor = new THREE.Mesh(
      new THREE.SphereGeometry(1.65, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.48),
      blackIron
    );
    smokeboxDoor.rotation.x = Math.PI / 2;
    smokeboxDoor.scale.set(1, 0.28, 1);
    smokeboxDoor.position.set(0, 3.25, 5.48);
    const doorRing = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.045, 10, 32), brassMat);
    doorRing.position.set(0, 3.25, 5.66);
    const doorLatch = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.045, 10, 18), brassMat);
    doorLatch.position.set(0, 3.25, 5.96);
    loco.add(smokeboxDoor, doorRing, doorLatch);

    for (const bz of [-1.6, -0.3, 1.0, 2.3, 3.6, 4.8]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(1.73, 0.06, 12, 36), brassMat);
      band.position.set(0, 3.25, bz);
      loco.add(band);
    }

    // Oversized Twin Steam Cylinders, Curved External Steam Pipes, Reciprocating Steel Side Rods & Brass Handrails
    for (const side of [-1, 1]) {
      const steamCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 2.15, 20), blackIron);
      steamCyl.rotation.x = Math.PI / 2;
      steamCyl.position.set(side * 1.98, 1.45, 3.6);
      const cylCapFront = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.14, 20), brassMat);
      cylCapFront.rotation.x = Math.PI / 2;
      cylCapFront.position.set(side * 1.98, 1.45, 4.7);
      const cylCapRear = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.12, 20), brassMat);
      cylCapRear.rotation.x = Math.PI / 2;
      cylCapRear.position.set(side * 1.98, 1.45, 2.5);
      // Curved external steam delivery pipe arching from smokebox down into cylinder chest
      const steamPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.1, 12), blackIron);
      steamPipe.position.set(side * 1.72, 2.55, 3.85);
      steamPipe.rotation.z = side * 0.32;
      const pipeCollar = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.04, 8, 14), brassMat);
      pipeCollar.rotation.x = Math.PI / 2;
      pipeCollar.position.set(side * 1.94, 1.98, 3.85);

      // Reciprocating horizontal steel side connecting rod linking the driving wheels!
      const sideRodGrp = new THREE.Group();
      sideRodGrp.position.set(side * 1.94, 1.36, -0.35);
      const mainRod = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.18, 6.2), steelMat);
      const rodFlute = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.06, 5.8), brassMat);
      sideRodGrp.add(mainRod, rodFlute);
      for (const cz of [-2.95, -0.68, 1.6]) {
        const crankPin = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.18, 10), brassMat);
        crankPin.rotation.z = Math.PI / 2;
        crankPin.position.set(0, 0, cz);
        sideRodGrp.add(crankPin);
      }
      loco.add(sideRodGrp);
      sideRods.push(sideRodGrp);

      // Piston crosshead slide bar from cylinder to driving wheels
      const slideBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 2.3), steelMat);
      slideBar.position.set(side * 1.92, 1.45, 1.65);

      const handrail = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 7.4, 10), brassMat);
      handrail.rotation.x = Math.PI / 2;
      handrail.position.set(side * 1.84, 3.68, 1.7);
      // Side ornate brass classification marker lamps on smokebox front
      const mLampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.38, 12), brassMat);
      mLampBody.position.set(side * 1.56, 4.18, 5.35);
      const mLamp = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), markerLampMat);
      mLamp.position.set(side * 1.56, 4.3, 5.42);
      loco.add(steamCyl, cylCapFront, cylCapRear, steamPipe, pipeCollar, slideBar, handrail, mLampBody, mLamp);
    }

    // Iconic Tall 1880s Flared Diamond / Balloon Spark-Arrestor Smokestack with Ornate Brass Crown Rim
    const diamondStackGeo = createLatheProfile(
      [
        [0.54, 0.0],
        [0.44, 0.32],
        [0.36, 1.38],
        [0.42, 1.62],
        [0.98, 2.36],
        [1.04, 2.66],
        [0.86, 2.98],
        [0.64, 3.12],
        [0.52, 2.95],
      ],
      30
    );
    const diamondStack = new THREE.Mesh(diamondStackGeo, blackIron);
    diamondStack.position.set(0, 4.55, 4.4);
    diamondStack.castShadow = true;
    const stackWaistBrass = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.05, 10, 24), brassMat);
    stackWaistBrass.rotation.x = Math.PI / 2;
    stackWaistBrass.position.set(0, 6.08, 4.4);
    const stackLip = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.068, 12, 30), brassMat);
    stackLip.rotation.x = Math.PI / 2;
    stackLip.position.set(0, 7.12, 4.4);
    const stackCrown = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.048, 10, 24), brassMat);
    stackCrown.rotation.x = Math.PI / 2;
    stackCrown.position.set(0, 7.62, 4.4);
    loco.add(diamondStack, stackWaistBrass, stackLip, stackCrown);

    smokeTip.position.set(0, 7.8, 4.4);
    wheelJetL.position.set(-2.25, 1.1, 3.1);
    wheelJetR.position.set(2.25, 1.1, 3.1);
    loco.add(smokeTip, wheelJetL, wheelJetR);

    // Gleaming Fluted Brass Steam Dome, Fluted Brass Sand Dome, Steam Whistle Pipe & Brass Bell in Yoke!
    const domeGeo = createLatheProfile(
      [
        [0.7, 0.0],
        [0.6, 0.22],
        [0.54, 0.86],
        [0.6, 1.02],
        [0.44, 1.32],
        [0.18, 1.54],
        [0.05, 1.7],
      ],
      24
    );
    const steamDome = new THREE.Mesh(domeGeo, brassMat);
    steamDome.position.set(0, 4.65, 0.35);
    const sandDome = new THREE.Mesh(domeGeo, brassMat);
    sandDome.scale.set(0.92, 0.86, 0.92);
    sandDome.position.set(0, 4.65, 2.05);
    // Decorative fluted vertical ribs on both brass domes + twin safety valves / brass whistle
    for (let fi = 0; fi < 8; fi++) {
      const ang = (fi / 8) * Math.PI * 2;
      const fluteS = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.85, 6), brassMat);
      fluteS.position.set(Math.cos(ang) * 0.56, 5.2, 0.35 + Math.sin(ang) * 0.56);
      const fluteN = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.72, 6), blackIron);
      fluteN.position.set(Math.cos(ang) * 0.51, 5.12, 2.05 + Math.sin(ang) * 0.51);
      loco.add(fluteS, fluteN);
    }
    const whistlePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.85, 10), brassMat);
    whistlePipe.position.set(0.32, 5.72, -0.55);

    // Ornate Brass Locomotive Bell Mounted in Curved Yoke Frame atop Boiler
    const bellGrp = new THREE.Group();
    bellGrp.position.set(0, 4.9, 3.15);
    for (const side of [-1, 1]) {
      const yokeArm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.055, 0.92, 8), brassMat);
      yokeArm.position.set(side * 0.38, 0.36, 0);
      yokeArm.rotation.z = side * 0.14;
      bellGrp.add(yokeArm);
    }
    const yokeBar = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.84, 8), brassMat);
    yokeBar.rotation.z = Math.PI / 2;
    yokeBar.position.set(0, 0.78, 0);
    const bellMesh = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.48, 18), brassMat);
    bellMesh.position.set(0, 0.46, 0);
    const bellLip = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.042, 8, 18), brassMat);
    bellLip.rotation.x = Math.PI / 2;
    bellLip.position.set(0, 0.23, 0);
    bellGrp.add(yokeBar, bellMesh, bellLip);
    loco.add(steamDome, sandDome, whistlePipe, bellGrp);

    // Classic 1880s Timber-and-Iron Slatted Cowcatcher Pilot + Heavy Front Buffer Beam & Brass Coupler
    const cowGroup = new THREE.Group();
    cowGroup.position.set(0, 0.98, 6.45);
    const pilotBeam = new THREE.Mesh(new THREE.BoxGeometry(4.72, 0.38, 0.42), vintageTimberMat);
    pilotBeam.position.set(0, 0.64, -0.24);
    const pilotIronCap = new THREE.Mesh(new THREE.BoxGeometry(4.76, 0.1, 0.46), blackIron);
    pilotIronCap.position.set(0, 0.84, -0.24);
    const frontCoupler = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.65), brassMat);
    frontCoupler.position.set(0, 0.62, 0.14);
    cowGroup.add(pilotBeam, pilotIronCap, frontCoupler);
    for (const side of [-1, 1]) {
      const flagPost = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.92, 8), brassMat);
      flagPost.position.set(side * 2.15, 1.24, -0.24);
      const flagFinial = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), brassMat);
      flagFinial.position.set(side * 2.15, 1.72, -0.24);
      cowGroup.add(flagPost, flagFinial);
    }
    for (let s = -7; s <= 7; s++) {
      const frac = s / 7;
      const barMat = Math.abs(s) % 2 === 0 ? blackIron : vintageTimberMat;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.06, 2.28, 8), barMat);
      const tipZ = 1.82 - Math.abs(frac) * 1.48;
      bar.position.set(frac * 2.02, -0.06, tipZ * 0.5);
      bar.rotation.x = 0.74;
      bar.rotation.z = -frac * 0.16;
      cowGroup.add(bar);
    }
    const cowRimL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 2.75), blackIron);
    cowRimL.position.set(-1.05, -0.58, 0.85);
    cowRimL.rotation.y = 0.66;
    const cowRimR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 2.75), blackIron);
    cowRimR.position.set(1.05, -0.58, 0.85);
    cowRimR.rotation.y = -0.66;
    cowGroup.add(cowRimL, cowRimR);
    loco.add(cowGroup);

    // Vintage 1880s Elevated Brass Box Oil Headlamp with Curved Reflector Housing on Smokebox Bracket
    const lampBracket = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 0.96), blackIron);
    lampBracket.position.set(0, 4.22, 5.56);
    const lampBox = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.14, 0.88), blackIron);
    lampBox.position.set(0, 4.84, 5.58);
    const lampBrassTrim = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.14, 0.94), brassMat);
    lampBrassTrim.position.set(0, 5.42, 5.58);
    const lampVent = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.36, 12), brassMat);
    lampVent.position.set(0, 5.64, 5.58);
    const lampHood = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.56, 0.42, 20), brassMat);
    lampHood.rotation.x = Math.PI / 2;
    lampHood.position.set(0, 4.82, 5.96);
    for (const side of [-1, 1]) {
      const sidePlate = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.42), coachWindowMat);
      sidePlate.rotation.y = side * (Math.PI / 2);
      sidePlate.position.set(side * 0.525, 4.86, 5.58);
      loco.add(sidePlate);
    }
    const lampGlass = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.45),
      headlampLensMat
    );
    lampGlass.rotation.x = Math.PI / 2;
    lampGlass.scale.set(1, 0.35, 1);
    lampGlass.position.set(0, 4.82, 6.14);
    loco.add(lampBracket, lampBox, lampBrassTrim, lampVent, lampHood, lampGlass);

    const headlampVolGroup = new THREE.Group();
    headlampVolGroup.position.set(0, 4.82, 6.16);
    headlampVolGroup.visible = false;

    const outerConeGeo = new THREE.CylinderGeometry(0.44, 5.6, 46, 20, 1, true);
    outerConeGeo.rotateX(-Math.PI / 2);
    outerConeGeo.translate(0, 0, 23);
    const outerCone = new THREE.Mesh(outerConeGeo, headlampBeamOuterMat);
    outerCone.rotation.x = 0.095;
    outerCone.renderOrder = 4;

    const innerConeGeo = new THREE.CylinderGeometry(0.32, 2.35, 22, 16, 1, true);
    innerConeGeo.rotateX(-Math.PI / 2);
    innerConeGeo.translate(0, 0, 11);
    const innerCone = new THREE.Mesh(innerConeGeo, headlampBeamInnerMat);
    innerCone.rotation.x = 0.095;
    innerCone.renderOrder = 5;

    const lensHalo = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 2.9), headlampHaloMat);
    lensHalo.position.set(0, 0, 0.14);
    lensHalo.renderOrder = 6;

    headlampVolGroup.add(outerCone, innerCone, lensHalo);
    loco.add(headlampVolGroup);

    // Ornate 1880s Arched Wooden Engineer Cab with Overhanging Curved Roof, Brass Window Trim & Firebox!
    const cab = new THREE.Mesh(new THREE.BoxGeometry(4.92, 3.68, 3.92), liveryWood);
    cab.position.set(0, 3.66, -3.75);
    cab.castShadow = true;
    const cabWainscot = new THREE.Mesh(new THREE.BoxGeometry(4.98, 0.2, 3.96), brassMat);
    cabWainscot.position.set(0, 3.12, -3.75);
    const cabRoof = new THREE.Mesh(
      new THREE.CylinderGeometry(3.08, 3.08, 5.15, 22, 1, false, -Math.PI * 0.36, Math.PI * 0.72),
      vintageTimberMat
    );
    cabRoof.rotation.x = Math.PI / 2;
    cabRoof.scale.set(1.0, 1.0, 0.34);
    cabRoof.position.set(0, 4.98, -3.95);
    const cabRoofTrim = new THREE.Mesh(new THREE.BoxGeometry(5.32, 0.14, 5.18), brassMat);
    cabRoofTrim.position.set(0, 5.5, -3.95);
    const fireboxGlow = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 0.35), fireboxMat);
    fireboxGlow.position.set(0, 2.6, -2.05);
    for (const side of [-1, 1]) {
      for (const wz of [-4.52, -3.02]) {
        const cabWin = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.38), coachWindowMat);
        cabWin.rotation.y = side * (Math.PI / 2);
        cabWin.position.set(side * 2.48, 4.02, wz);
        const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 1.24), brassMat);
        frameTop.position.set(side * 2.48, 4.74, wz);
        const frameBot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 1.24), brassMat);
        frameBot.position.set(side * 2.48, 3.3, wz);
        loco.add(cabWin, frameTop, frameBot);
      }
      const cabGrab = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.95, 8), brassMat);
      cabGrab.position.set(side * 2.52, 2.75, -5.65);
      loco.add(cabGrab);
    }
    loco.add(cab, cabWainscot, cabRoof, cabRoofTrim, fireboxGlow);

    // 4-6-0 Ten-Wheeler Crimson-and-Gold Spoked Driving Wheels + Front Pilot Truck!
    const locoWheels = [
      ...addWheels(loco, [-3.35, -1.05, 1.25], 1.12, crimsonWheelMat, 14),
      ...addWheels(loco, [3.55, 5.15], 0.62, wheelAccent, 8),
    ];
    addEndCouplerGear(loco, -6.18, -1);
    this.group.add(loco);
    cars.push({
      group: loco,
      offsetMeters: 0,
      halfLen: 6.5,
      halfW: 2.85,
      frontLen: 8.45,
      rearLen: 6.75,
      bogieHalfSpan: 3.6,
      frontPinZ: 6.3,
      rearPinZ: 6.2,
      wheels: locoWheels,
    });

    // -------------------------------------------------------------------------
    // CAR 2: HEAVY 2x-WIDE COAL & WATER TENDER
    // -------------------------------------------------------------------------
    const tender = new THREE.Group();
    const tenderBody = new THREE.Mesh(new THREE.BoxGeometry(4.65, 2.75, 8.2), blackIron);
    tenderBody.position.set(0, 2.55, 0);
    tenderBody.castShadow = true;
    const tenderTrim = new THREE.Mesh(new THREE.BoxGeometry(4.74, 0.36, 8.26), liveryWood);
    tenderTrim.position.set(0, 3.45, 0);
    const coalHeap = new THREE.Mesh(createSculptedBoulder(1.85, 2, 4.2), coalMat);
    coalHeap.scale.set(1.18, 0.65, 2.2);
    coalHeap.position.set(0, 4.05, 0);
    tender.add(tenderBody, tenderTrim, coalHeap);
    addEndCouplerGear(tender, 4.08, 1);
    addEndCouplerGear(tender, -4.08, -1);
    const tenderWheels = addWheels(tender, [-2.85, -1.5, 1.5, 2.85], 0.6, blackIron, 8);
    this.group.add(tender);
    cars.push({
      group: tender,
      offsetMeters: 10.95,
      halfLen: 4.25,
      halfW: 2.75,
      frontLen: 4.75,
      rearLen: 4.75,
      bogieHalfSpan: 2.2,
      frontPinZ: 4.05,
      rearPinZ: 4.05,
      wheels: tenderWheels,
    });

    // -------------------------------------------------------------------------
    // CAR 3 & 4: EXPRESS MAIL & TELEGRAPH CAR + GOLD VAULT BAGGAGE CAR
    // -------------------------------------------------------------------------
    const buildUtilityCar = (offsetMeters: number, isVault: boolean) => {
      const car = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(4.88, 3.65, 11.8), isVault ? freightWood : liveryWood);
      body.position.set(0, 3.12, 0);
      body.castShadow = true;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(5.18, 0.34, 12.2), blackIron);
      roof.position.set(0, 5.05, 0);
      const underframe = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.42, 12.0), blackIron);
      underframe.position.set(0, 1.25, 0);
      car.add(body, roof, underframe);
      for (const side of [-1, 1]) {
        const slideDoor = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.85, 3.2), isVault ? blackIron : freightWood);
        slideDoor.position.set(side * 2.46, 2.95, 0);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 11.7), brassMat);
        stripe.position.set(side * 2.48, 4.48, 0);
        car.add(slideDoor, stripe);
        if (!isVault) {
          const mailCarIndex = cars.length;
          for (const wz of [-3.6, 3.6]) {
            const mailWin = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.95), coachWindowMat);
            mailWin.rotation.y = side * (Math.PI / 2);
            mailWin.position.set(side * 2.47, 3.45, wz);
            car.add(mailWin);
            // Flanking shootable vintage wooden shutters on BOTH sides of each mail car window
            addShootableShutter(car, mailCarIndex, side as -1 | 1, side * 2.51, 3.45, wz - 0.84, mailShutterGeo, 0.46, 1.04);
            addShootableShutter(car, mailCarIndex, side as -1 | 1, side * 2.51, 3.45, wz + 0.84, mailShutterGeo, 0.46, 1.04);
          }
        }
      }
      addEndCouplerGear(car, 5.88, 1);
      addEndCouplerGear(car, -5.88, -1);
      const wheels = addWheels(car, [-4.3, -2.95, 2.95, 4.3], 0.6, blackIron, 8);
      this.group.add(car);
      cars.push({
        group: car,
        offsetMeters,
        halfLen: 6.0,
        halfW: 2.85,
        frontLen: 6.55,
        rearLen: 6.55,
        bogieHalfSpan: 3.65,
        frontPinZ: 5.85,
        rearPinZ: 5.85,
        wheels,
      });
    };
    buildUtilityCar(21.55, false);
    buildUtilityCar(33.95, true);

    // -------------------------------------------------------------------------
    // CARS 5, 6, 7, 8, 9: FIVE 2x-WIDE PULLMAN LUXURY PASSENGER & DINING COACHES!
    // -------------------------------------------------------------------------
    const buildPassengerCoach = (offsetMeters: number, isBoardingCoach: boolean, isDining = false) => {
      const coach = new THREE.Group();
      const bodyMat = isDining ? goldTrimWood : liveryWood;
      const coachBody = new THREE.Mesh(new THREE.BoxGeometry(4.96, 3.7, 12.2), bodyMat);
      coachBody.position.set(0, 3.18, 0);
      coachBody.castShadow = true;
      const underframe = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.42, 12.4), blackIron);
      underframe.position.set(0, 1.24, 0);
      const coachRoof = new THREE.Mesh(
        new THREE.CylinderGeometry(2.96, 2.96, 12.6, 22, 1, false, -Math.PI * 0.34, Math.PI * 0.68),
        blackIron
      );
      coachRoof.rotation.x = Math.PI / 2;
      coachRoof.scale.set(1.0, 1.0, 0.32);
      coachRoof.position.set(0, 4.55, 0);
      const clerestory = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.72, 11.4), vintageTimberMat);
      clerestory.position.set(0, 5.62, 0);
      const clerestoryCap = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.16, 11.8), blackIron);
      clerestoryCap.position.set(0, 6.02, 0);
      coach.add(coachBody, underframe, coachRoof, clerestory, clerestoryCap);
      // Vintage 1880s brass clerestory roof ventilator cowls along the ridge
      for (const vz of [-4.2, -1.4, 1.4, 4.2]) {
        const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.36, 10), brassMat);
        vent.position.set(0, 6.26, vz);
        const ventCap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.14, 10), brassMat);
        ventCap.position.set(0, 6.48, vz);
        coach.add(vent, ventCap);
      }

      for (const side of [-1, 1]) {
        const trimTop = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 12.15), brassMat);
        trimTop.position.set(side * 2.51, 4.62, 0);
        const trimMid = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 12.15), brassMat);
        trimMid.position.set(side * 2.51, 2.58, 0);
        const trimBot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 12.15), brassMat);
        trimBot.position.set(side * 2.51, 1.88, 0);
        coach.add(trimTop, trimMid, trimBot);
        // Vertical board-and-batten timber siding pilasters between window bays
        for (let b = -3.5; b <= 3.5; b += 1.0) {
          const batten = new THREE.Mesh(new THREE.BoxGeometry(0.09, 3.56, 0.14), vintageTimberMat);
          batten.position.set(side * 2.5, 3.18, b * 1.56);
          coach.add(batten);
        }
      }

      // Arched brass-framed Pullman windows + shootable slatted wooden shutters + clerestory lantern transom lights
      const coachCarIndex = cars.length;
      for (let w = -3; w <= 3; w++) {
        const wz = w * 1.56;
        for (const side of [-1, 1]) {
          const wPane = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.38), coachWindowMat);
          wPane.rotation.y = side * (Math.PI / 2);
          wPane.position.set(side * 2.515, 3.42, wz);
          const archHeader = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 12, 1, false, 0, Math.PI), brassMat);
          archHeader.rotation.z = Math.PI / 2;
          archHeader.position.set(side * 2.51, 4.12, wz);
          const sill = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 1.18), brassMat);
          sill.position.set(side * 2.52, 2.7, wz);
          coach.add(wPane, archHeader, sill);
        }
      }
      for (const side of [-1, 1] as (-1 | 1)[]) {
        for (let b = -3.5; b <= 3.5; b += 1.0) {
          addShootableShutter(coach, coachCarIndex, side, side * 2.54, 3.42, b * 1.56, coachShutterGeo, 0.44, 1.4);
        }
      }
      for (const side of [-1, 1]) {
        const skyStrip = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 0.42), coachWindowMat);
        skyStrip.rotation.y = side * (Math.PI / 2);
        skyStrip.position.set(side * 1.44, 5.66, 0);
        coach.add(skyStrip);
      }

      // Soft warm translucent window light-spill sheets projecting outward onto platforms/ground at night!
      const spillL = new THREE.Mesh(spillGeoL, windowSpillMat);
      spillL.visible = false;
      spillL.renderOrder = 3;
      const spillR = new THREE.Mesh(spillGeoR, windowSpillMat);
      spillR.visible = false;
      spillR.renderOrder = 3;
      coach.add(spillL, spillR);
      windowSpillMeshes.push(spillL, spillR);

      if (isBoardingCoach) {
        // Authentic Pullman side vestibule boarding steps & brass grab handrails on BOTH sides (no exposed gap balcony!)
        for (const side of [-1, 1]) {
          const stepTop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 1.35), blackIron);
          stepTop.position.set(side * 2.52, 1.06, 0);
          const stepBot = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 1.35), blackIron);
          stepBot.position.set(side * 2.6, 0.72, 0);
          coach.add(stepTop, stepBot);
          for (const rz of [-0.62, 0.62]) {
            const grabBar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.65, 8), brassMat);
            grabBar.position.set(side * 2.54, 2.15, rz);
            coach.add(grabBar);
          }
        }
        // Boarding anchor sits cleanly INSIDE the passenger coach interior center (never in the gap between cars!)
        boardingAnchor.position.set(0, 1.85, 0);
        coach.add(boardingAnchor);
      }

      addEndCouplerGear(coach, 6.08, 1);
      addEndCouplerGear(coach, -6.08, -1);
      const wheels = addWheels(coach, [-4.5, -3.1, 3.1, 4.5], 0.6, blackIron, 8);
      this.group.add(coach);
      cars.push({
        group: coach,
        offsetMeters,
        halfLen: 6.2,
        halfW: 2.85,
        frontLen: 6.75,
        rearLen: 6.75,
        bogieHalfSpan: 3.8,
        frontPinZ: 6.05,
        rearPinZ: 6.05,
        wheels,
      });
    };

    buildPassengerCoach(46.55, true, false);  // Car index 4 (player boarding passenger coach!)
    buildPassengerCoach(59.35, false, false); // Car index 5
    buildPassengerCoach(72.15, false, true);  // Car index 6 (Grand Dining & Parlor Car)
    buildPassengerCoach(84.95, false, false); // Car index 7
    buildPassengerCoach(97.75, false, false); // Car index 8

    // -------------------------------------------------------------------------
    // CARS 10, 11 & 12: BOXCAR + TWO WIDE TIMBER & LUMBER FLATCARS (LOADED AT COPPER WELLS LUMBERYARD!)
    // -------------------------------------------------------------------------
    const boxcar = new THREE.Group();
    const boxBody = new THREE.Mesh(new THREE.BoxGeometry(4.92, 3.85, 11.8), freightWood);
    boxBody.position.set(0, 3.24, 0);
    boxBody.castShadow = true;
    const boxRoof = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.3, 12.1), blackIron);
    boxRoof.position.set(0, 5.24, 0);
    const catwalk = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 12.2), freightWood);
    catwalk.position.set(0, 5.44, 0);
    boxcar.add(boxBody, boxRoof, catwalk);
    addEndCouplerGear(boxcar, 5.88, 1);
    addEndCouplerGear(boxcar, -5.88, -1);
    const boxWheels = addWheels(boxcar, [-4.3, -2.95, 2.95, 4.3], 0.6, blackIron, 8);
    this.group.add(boxcar);
    cars.push({
      group: boxcar,
      offsetMeters: 110.35,
      halfLen: 6.0,
      halfW: 2.85,
      frontLen: 6.55,
      rearLen: 6.55,
      bogieHalfSpan: 3.65,
      frontPinZ: 5.85,
      rearPinZ: 5.85,
      wheels: boxWheels,
    });

    const timberCargoGroups: THREE.Group[] = [];
    const perCarTimberLogs: THREE.Mesh[][] = [];
    const timberLogGeo = new THREE.CylinderGeometry(0.42, 0.45, 10.6, 10);
    timberLogGeo.rotateX(Math.PI / 2);

    for (const flatOff of [122.75, 135.15]) {
      const flatcar = new THREE.Group();
      const underframe = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.34, 12.0), blackIron);
      underframe.position.set(0, 1.22, 0);
      const flatDeck = new THREE.Mesh(new THREE.BoxGeometry(4.92, 0.36, 11.8), freightWood);
      flatDeck.position.set(0, 1.54, 0);
      flatDeck.castShadow = true;
      flatcar.add(underframe, flatDeck);

      // Authentic 1880s Staked Timber Gondola / Log Carriage: front & rear timber bulkheads + cribbed side walls
      for (const bz of [-5.58, 5.58]) {
        const bulkhead = new THREE.Mesh(new THREE.BoxGeometry(4.74, 2.38, 0.24), vintageTimberMat);
        bulkhead.position.set(0, 2.88, bz);
        bulkhead.castShadow = true;
        const bulkCap = new THREE.Mesh(new THREE.BoxGeometry(4.82, 0.14, 0.3), blackIron);
        bulkCap.position.set(0, 4.1, bz);
        flatcar.add(bulkhead, bulkCap);
      }
      for (const sx of [-2.36, 2.36]) {
        // Lower solid timber crib containment wall keeping all logs strictly INSIDE the carriage bed!
        const cribWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.08, 11.2), freightWood);
        cribWall.position.set(sx, 2.24, 0);
        cribWall.castShadow = true;
        // Upper forged-iron containment rail linking the 6 vertical stakes
        const topStakeRail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 11.2), blackIron);
        topStakeRail.position.set(sx, 4.02, 0);
        flatcar.add(cribWall, topStakeRail);
        for (const sz of [-5.0, -3.0, -1.0, 1.0, 3.0, 5.0]) {
          const stake = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.52, 0.15), blackIron);
          stake.position.set(sx, 2.86, sz);
          flatcar.add(stake);
        }
      }

      // 9 Discrete Whole Pine Logs seated cleanly INSIDE the carriage crib walls & bulkheads (y = 2.12..3.48 < 4.02)!
      const cargo = new THREE.Group();
      const carLogs: THREE.Mesh[] = [];
      for (let li = 0; li < 9; li++) {
        const row = li < 4 ? 0 : li < 7 ? 1 : 2;
        const col = row === 0 ? li - 1.5 : row === 1 ? li - 5.0 : li - 7.5;
        const log = new THREE.Mesh(timberLogGeo, logMat);
        log.position.set(col * 0.92, 2.12 + row * 0.68, 0);
        log.castShadow = row === 2;
        log.receiveShadow = true;
        cargo.add(log);
        carLogs.push(log);
      }
      flatcar.add(cargo);
      timberCargoGroups.push(cargo);
      perCarTimberLogs.push(carLogs);

      addEndCouplerGear(flatcar, 5.88, 1);
      addEndCouplerGear(flatcar, -5.88, -1);
      const flatWheels = addWheels(flatcar, [-4.3, -2.95, 2.95, 4.3], 0.6, blackIron, 8);
      this.group.add(flatcar);
      cars.push({
        group: flatcar,
        offsetMeters: flatOff,
        halfLen: 6.0,
        halfW: 2.8,
        frontLen: 6.55,
        rearLen: 6.55,
        bogieHalfSpan: 3.65,
        frontPinZ: 5.85,
        rearPinZ: 5.85,
        wheels: flatWheels,
      });
    }
    // Interleave logs bottom-to-top across both timber carriages so loading fills both beds evenly!
    const timberLogs: THREE.Mesh[] = [];
    for (let li = 0; li < 9; li++) {
      for (let ci = 0; ci < perCarTimberLogs.length; ci++) {
        timberLogs.push(perCarTimberLogs[ci][li]);
      }
    }

    // -------------------------------------------------------------------------
    // CAR 13: WIDE CUPOLA CABOOSE WITH STOVEPIPE, GLOWING WINDOWS & RED/AMBER TAIL LANTERNS
    // -------------------------------------------------------------------------
    const caboose = new THREE.Group();
    const cabBody = new THREE.Mesh(new THREE.BoxGeometry(4.82, 3.45, 9.6), liveryWood);
    cabBody.position.set(0, 3.0, 0);
    cabBody.castShadow = true;
    const cupola = new THREE.Mesh(new THREE.BoxGeometry(3.3, 1.42, 3.6), liveryWood);
    cupola.position.set(0, 5.44, 0);
    const cupolaRoof = new THREE.Mesh(new THREE.BoxGeometry(3.75, 0.2, 4.05), vintageTimberMat);
    cupolaRoof.position.set(0, 6.22, 0);
    const cabRoof2 = new THREE.Mesh(new THREE.BoxGeometry(5.22, 0.28, 10.6), vintageTimberMat);
    cabRoof2.position.set(0, 4.82, 0);
    const stovePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 1.65, 14), blackIron);
    stovePipe.position.set(1.1, 5.72, 2.8);
    const stoveCap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.22, 12), blackIron);
    stoveCap.position.set(1.1, 6.62, 2.8);

    // Warm brass-framed caboose side & cupola windows + flanking shootable wooden shutters + rear brakeman veranda rail
    const cabooseCarIndex = cars.length;
    for (const side of [-1, 1] as (-1 | 1)[]) {
      for (const wz of [-2.3, 2.3]) {
        const cWin = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.12), coachWindowMat);
        cWin.rotation.y = side * (Math.PI / 2);
        cWin.position.set(side * 2.44, 3.25, wz);
        const cSill = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.48), brassMat);
        cSill.position.set(side * 2.44, 2.66, wz);
        caboose.add(cWin, cSill);
        addShootableShutter(caboose, cabooseCarIndex, side, side * 2.48, 3.25, wz - 0.94, cabooseShutterGeo, 0.46, 1.2);
        addShootableShutter(caboose, cabooseCarIndex, side, side * 2.48, 3.25, wz + 0.94, cabooseShutterGeo, 0.46, 1.2);
      }
      const cupSideWin = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.78), coachWindowMat);
      cupSideWin.rotation.y = side * (Math.PI / 2);
      cupSideWin.position.set(side * 1.67, 5.42, 0);
      caboose.add(cupSideWin);

      // Rear outer brass amber/red marker lanterns flanking the caboose platform
      const cornerLantern = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), tailLanternMat);
      cornerLantern.position.set(side * 2.15, 4.25, -4.92);
      caboose.add(cornerLantern);
    }
    const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(4.78, 0.2, 1.1), vintageTimberMat);
    rearDeck.position.set(0, 1.38, -5.25);
    const rearRail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 4.5, 10), brassMat);
    rearRail.rotation.z = Math.PI / 2;
    rearRail.position.set(0, 2.65, -5.72);
    caboose.add(cupolaRoof, stoveCap, rearDeck, rearRail);
    for (const rx of [-2.1, -0.7, 0.7, 2.1]) {
      const rp = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 1.28, 8), brassMat);
      rp.position.set(rx, 2.02, -5.72);
      caboose.add(rp);
    }
    const cupBackWin = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.78), coachWindowMat);
    cupBackWin.rotation.y = Math.PI;
    cupBackWin.position.set(0, 5.42, -1.82);
    caboose.add(cupBackWin);

    const tailLamp = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), tailLanternMat);
    tailLamp.position.set(0, 3.3, -5.0);
    const tailHaloMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), tailHaloMat);
    tailHaloMesh.rotation.y = Math.PI;
    tailHaloMesh.position.set(0, 3.3, -5.24);
    tailHaloMesh.visible = false;
    tailHaloMesh.renderOrder = 5;
    caboose.add(cabBody, cupola, cabRoof2, stovePipe, tailLamp, tailHaloMesh);
    addEndCouplerGear(caboose, 4.78, 1);
    const cabWheels = addWheels(caboose, [-3.1, 3.1], 0.6, blackIron, 8);
    this.group.add(caboose);
    cars.push({
      group: caboose,
      offsetMeters: 146.45,
      halfLen: 4.95,
      halfW: 2.85,
      frontLen: 5.35,
      rearLen: 6.1,
      bogieHalfSpan: 3.1,
      frontPinZ: 4.75,
      rearPinZ: 4.75,
      wheels: cabWheels,
    });

    // -------------------------------------------------------------------------
    // ARTICULATED RIGID COUPLERS & ENCLOSED PLEATED ACCORDION CORRIDOR DIAPHRAGMS
    // Connecting EVERY adjacent compartment pin-to-pin so the entire 13-car train moves as one unified steel machine!
    // -------------------------------------------------------------------------
    const drawbarGeo = new THREE.BoxGeometry(0.4, 0.3, 1.0);
    const knuckleHeadGeo = new THREE.BoxGeometry(0.62, 0.44, 0.42);
    const bufferLinkGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.0, 8);
    bufferLinkGeo.rotateX(Math.PI / 2);
    const airHoseGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.0, 8);
    airHoseGeo.rotateX(Math.PI / 2);
    const tenderApronGeo = new THREE.BoxGeometry(3.85, 0.16, 1.0);
    const tenderChainGeo = new THREE.CylinderGeometry(0.045, 0.045, 1.0, 6);
    tenderChainGeo.rotateX(Math.PI / 2);
    const bellowsCoreGeo = new THREE.BoxGeometry(2.72, 3.22, 1.0);
    const bellowsPleatGeo = new THREE.BoxGeometry(2.94, 3.38, 0.12);
    const bellowsHoodGeo = new THREE.BoxGeometry(3.04, 0.24, 1.0);

    for (let i = 0; i < cars.length - 1; i++) {
      const connGrp = new THREE.Group();
      const isTenderBridge = i === 0;
      const isDiaphragm = i >= 2 && i <= 7; // Mail <-> Vault <-> All 5 Pullman Coaches!

      // Heavy forged iron central drawbar + knuckle coupler head + twin buffer links on EVERY joint
      const drawbar = new THREE.Mesh(drawbarGeo, blackIron);
      drawbar.position.set(0, 1.28, 0);
      const knuckle = new THREE.Mesh(knuckleHeadGeo, steelMat);
      knuckle.position.set(0, 1.28, 0);
      connGrp.add(drawbar, knuckle);
      for (const bx of [-1.46, 1.46]) {
        const bLink = new THREE.Mesh(bufferLinkGeo, steelMat);
        bLink.position.set(bx, 1.28, 0);
        connGrp.add(bLink);
      }
      for (const hx of [-0.52, 0.52]) {
        const hose = new THREE.Mesh(airHoseGeo, diaphragmMat);
        hose.position.set(hx, 0.96, 0);
        connGrp.add(hose);
      }

      if (isTenderBridge) {
        // Heavy steel locomotive-to-tender footplate apron + side safety rails
        const apron = new THREE.Mesh(tenderApronGeo, blackIron);
        apron.position.set(0, 1.56, 0);
        connGrp.add(apron);
        for (const sx of [-1.85, 1.85]) {
          const chain = new THREE.Mesh(tenderChainGeo, steelMat);
          chain.position.set(sx, 2.48, 0);
          connGrp.add(chain);
        }
      } else if (isDiaphragm) {
        // Enclosed dark pleated accordion rubber/canvas corridor diaphragm bridging passenger/mail compartments!
        const core = new THREE.Mesh(bellowsCoreGeo, diaphragmMat);
        core.position.set(0, 3.16, 0);
        core.castShadow = true;
        const hood = new THREE.Mesh(bellowsHoodGeo, blackIron);
        hood.position.set(0, 4.8, 0);
        connGrp.add(core, hood);
        for (const pz of [-0.34, -0.17, 0, 0.17, 0.34]) {
          const pleat = new THREE.Mesh(bellowsPleatGeo, diaphragmMat);
          pleat.position.set(0, 3.16, pz);
          connGrp.add(pleat);
        }
      }

      this.group.add(connGrp);
      connectors.push({
        group: connGrp,
        frontIdx: i,
        rearIdx: i + 1,
        baseLength: 1.0,
      });
    }

    return {
      id: cfg.id,
      name: cfg.name,
      mapColor: cfg.mapColor,
      direction: cfg.direction,
      trackOffset: cfg.trackOffset,
      cars,
      connectors,
      shutters,
      passengerCarIndices: [4, 5, 6, 7, 8],
      boardingAnchor,
      timberCargoGroups,
      timberLogs,
      timberLoadProgress: cfg.direction > 0 ? 1.0 : 0.78,
      timberLoadTarget: cfg.direction > 0 ? 1.0 : 0.78,
      smokeTip,
      wheelJetL,
      wheelJetR,
      sideRods,
      wheelPhase: 0,
      coachWindowMat,
      headlampLensMat,
      fireboxMat,
      markerLampMat,
      tailLanternMat,
      headlampBeamOuterMat,
      headlampBeamInnerMat,
      headlampHaloMat,
      windowSpillMat,
      tailHaloMat,
      headlampVolGroup,
      windowSpillMeshes,
      tailHaloMesh,
      dist: cfg.startDist,
      maxSpeed: cfg.maxSpeed,
      currentSpeed: cfg.maxSpeed * 0.48,
      state: 'moving',
      currentStationName: null,
      stopTimer: 0,
      lastDepartedStationIndex: -1,
      lastApproachWhistleStation: null,
      departedElapsed: 30,
      departedDist: 200,
      idleHissTimer: 18.0,
      smokeTimer: Math.random() * 0.1,
      wheelSteamTimer: Math.random() * 0.2,
      chugTimer: Math.random() * 0.25,
      whistleCooldown: 45 + Math.random() * 40,
      worldPos: new THREE.Vector3(),
      heading: 0,
      forward: new THREE.Vector3(0, 0, 1),
      distToPlayer: Infinity,
      frameChug: false,
      frameWhistle: false,
      frameHiss: false,
      frameBell: false,
    };
  }

  private sampleRailTrackPoint(dist: number, trackOffset: number, out: THREE.Vector3) {
    let d = dist % this.totalLength;
    if (d < 0) d += this.totalLength;
    const u = d / this.totalLength;
    this.curve.getPointAt(u, out);
    this.curve.getTangentAt(u, this.tmpBogieTan).normalize();
    this.tmpBogieRight.crossVectors(this.tmpBogieTan, this.tmpUp).normalize();
    out.x += this.tmpBogieRight.x * trackOffset;
    out.z += this.tmpBogieRight.z * trackOffset;
  }

  private positionConsist(tr: TrainConsist) {
    const pos = this.tmpPos;
    const dir = this.tmpTan;
    const lookTarget = this.tmpLook;
    const frontPt = this.tmpFrontPos;
    const rearPt = this.tmpRearPos;

    // 1. True rigid 2-bogie railway kinematics: lock front & rear wheel trucks directly onto the offset rails!
    for (let i = 0; i < tr.cars.length; i++) {
      const car = tr.cars[i];
      const dCenter = tr.dist - tr.direction * car.offsetMeters;
      const dFront = dCenter + tr.direction * car.bogieHalfSpan;
      const dRear = dCenter - tr.direction * car.bogieHalfSpan;

      this.sampleRailTrackPoint(dFront, tr.trackOffset, frontPt);
      this.sampleRailTrackPoint(dRear, tr.trackOffset, rearPt);

      pos.addVectors(frontPt, rearPt).multiplyScalar(0.5);
      dir.subVectors(frontPt, rearPt).normalize();

      car.group.position.copy(pos);
      car.group.up.copy(this.tmpUp);
      lookTarget.copy(pos).add(dir);
      car.group.lookAt(lookTarget);

      if (i === 0) {
        tr.worldPos.copy(pos);
        tr.forward.copy(dir);
        tr.heading = Math.atan2(-dir.x, -dir.z);
      }
    }

    // 2. Pin-to-pin articulated iron couplers & enclosed accordion corridor diaphragms between every adjacent pair!
    for (let i = 0; i < tr.connectors.length; i++) {
      const conn = tr.connectors[i];
      const carA = tr.cars[conn.frontIdx];
      const carB = tr.cars[conn.rearIdx];

      this.tmpPinA.set(0, 0, -carA.rearPinZ).applyQuaternion(carA.group.quaternion).add(carA.group.position);
      this.tmpPinB.set(0, 0, carB.frontPinZ).applyQuaternion(carB.group.quaternion).add(carB.group.position);

      conn.group.position.addVectors(this.tmpPinA, this.tmpPinB).multiplyScalar(0.5);
      this.tmpConnDir.subVectors(this.tmpPinA, this.tmpPinB);
      const span = Math.max(0.18, this.tmpConnDir.length());
      this.tmpConnDir.multiplyScalar(1 / span);

      conn.group.up.copy(this.tmpUp);
      lookTarget.copy(conn.group.position).add(this.tmpConnDir);
      conn.group.lookAt(lookTarget);
      conn.group.scale.set(1, 1, (span + 0.16) / conn.baseLength);
    }
  }

  private syncTimberLogVisuals(tr: TrainConsist) {
    const exactLogs = THREE.MathUtils.clamp(tr.timberLoadProgress, 0, 1) * tr.timberLogs.length;
    for (let li = 0; li < tr.timberLogs.length; li++) {
      const log = tr.timberLogs[li];
      if (li + 1 <= exactLogs) {
        log.visible = true;
        log.scale.set(1, 1, 1);
      } else if (li < exactLogs) {
        const frac = exactLogs - li;
        const sc = 0.35 + 0.65 * frac;
        log.visible = true;
        log.scale.set(sc, sc, sc);
      } else {
        log.visible = false;
      }
    }
  }

  private syncPrimaryTrainState() {
    const tr = this.trains[this.activeBoardedTrainIndex] ?? this.trains[0];
    if (!tr) return;
    this.trainWorldPos.copy(tr.worldPos);
    this.trainForward.copy(tr.forward);
    this.trainHeading = tr.heading;
    this.currentSpeed = tr.currentSpeed;
    this.trainState = tr.state;
    this.currentStationName = tr.currentStationName;
  }

  exportTrainState(): { boardedTrainIndex: number; trains: TrainSaveSnapshot[] } {
    return {
      boardedTrainIndex: this.activeBoardedTrainIndex,
      trains: this.trains.map((tr) => ({
        id: tr.id,
        dist: tr.dist,
        speed: tr.currentSpeed,
        state: tr.state,
        stopTimer: tr.stopTimer,
        timberLoadProgress: tr.timberLoadProgress,
      })),
    };
  }

  restoreTrainState(trains?: TrainSaveSnapshot[], boardedTrainIndex?: number): void {
    if (
      typeof boardedTrainIndex === 'number' &&
      Number.isInteger(boardedTrainIndex) &&
      boardedTrainIndex >= 0 &&
      boardedTrainIndex < this.trains.length
    ) {
      this.activeBoardedTrainIndex = boardedTrainIndex;
    } else if (this.activeBoardedTrainIndex < 0 || this.activeBoardedTrainIndex >= this.trains.length) {
      this.activeBoardedTrainIndex = 0;
    }

    const hasSnapshots = Array.isArray(trains) && trains.length > 0;
    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      const snap = hasSnapshots
        ? (trains.find((s) => s && s.id === tr.id) ?? trains[ti])
        : undefined;

      if (snap) {
        if (typeof snap.dist === 'number' && Number.isFinite(snap.dist) && this.totalLength > 0) {
          let d = snap.dist % this.totalLength;
          if (d < 0) d += this.totalLength;
          tr.dist = d;
        }
        tr.state =
          snap.state === 'stopped' || snap.state === 'stopping' || snap.state === 'moving'
            ? snap.state
            : 'moving';
        const rawSpeed =
          typeof snap.speed === 'number' && Number.isFinite(snap.speed) ? snap.speed : tr.currentSpeed;
        tr.currentSpeed = tr.state === 'stopped' ? 0 : THREE.MathUtils.clamp(rawSpeed, 0, tr.maxSpeed);
        const rawStopTimer =
          typeof snap.stopTimer === 'number' && Number.isFinite(snap.stopTimer) ? Math.max(0, snap.stopTimer) : 0;
        tr.stopTimer = tr.state === 'stopped' ? Math.max(0.5, rawStopTimer) : 0;

        if (typeof snap.timberLoadProgress === 'number' && Number.isFinite(snap.timberLoadProgress)) {
          tr.timberLoadProgress = THREE.MathUtils.clamp(snap.timberLoadProgress, 0, 1);
          tr.timberLoadTarget = tr.timberLoadProgress;
        }

        // Reconstruct station & departure tracking so stopped trains depart cleanly and moving trains don't re-brake
        const stopLead = tr.direction * 66;
        if (tr.state === 'stopped') {
          let bestSi = -1;
          let bestAbs = Infinity;
          for (let si = 0; si < this.stations.length; si++) {
            const targetStopDist = (this.stations[si].splineDist + stopLead + this.totalLength) % this.totalLength;
            let diff = Math.abs(tr.dist - targetStopDist);
            diff = Math.min(diff, this.totalLength - diff);
            if (diff < bestAbs) {
              bestAbs = diff;
              bestSi = si;
            }
          }
          if (bestSi >= 0 && bestAbs < 160) {
            const stName = this.stations[bestSi].name;
            tr.currentStationName = stName;
            tr.lastDepartedStationIndex = bestSi;
            tr.lastApproachWhistleStation = stName;
            if (stName.includes('Copper Wells')) {
              tr.timberLoadTarget = 1.0;
            } else if (stName.includes('Drybone')) {
              tr.timberLoadTarget = tr.timberLoadProgress > 0.5 ? 0.5 : tr.timberLoadProgress;
            } else if (stName.includes('Ironwood')) {
              tr.timberLoadTarget = 0.0;
            }
          } else {
            tr.currentStationName = null;
            tr.lastDepartedStationIndex = -1;
            tr.lastApproachWhistleStation = null;
          }
          tr.departedElapsed = 0;
          tr.departedDist = 0;
        } else if (tr.state === 'stopping') {
          let approachSi = -1;
          let approachAhead = Infinity;
          for (let si = 0; si < this.stations.length; si++) {
            const targetStopDist = (this.stations[si].splineDist + stopLead + this.totalLength) % this.totalLength;
            let ahead = ((targetStopDist - tr.dist) * tr.direction) % this.totalLength;
            if (ahead < 0) ahead += this.totalLength;
            if (ahead < 340 && ahead < approachAhead) {
              approachAhead = ahead;
              approachSi = si;
            }
          }
          tr.currentStationName = approachSi >= 0 ? this.stations[approachSi].name : null;
          tr.lastDepartedStationIndex = -1;
          tr.lastApproachWhistleStation = tr.currentStationName;
          tr.departedElapsed = 30;
          tr.departedDist = 200;
        } else {
          tr.currentStationName = null;
          tr.lastApproachWhistleStation = null;
          tr.lastDepartedStationIndex = -1;
          for (let si = 0; si < this.stations.length; si++) {
            const targetStopDist = (this.stations[si].splineDist + stopLead + this.totalLength) % this.totalLength;
            let ahead = ((targetStopDist - tr.dist) * tr.direction) % this.totalLength;
            if (ahead < 0) ahead += this.totalLength;
            const behind = this.totalLength - ahead;
            if (behind < 320 || ahead < 8) {
              tr.lastDepartedStationIndex = si;
              break;
            }
          }
          tr.departedElapsed = tr.currentSpeed > 18 ? 30 : 3;
          tr.departedDist = tr.currentSpeed > 18 ? 200 : 12;
        }
      }

      // Clear stale whistle / hiss / audio event timers so loading a save never fires phantom sounds
      tr.idleHissTimer = 16.0 + Math.random() * 6.0;
      tr.whistleCooldown = 45.0 + Math.random() * 35.0;
      tr.smokeTimer = 0.05;
      tr.wheelSteamTimer = 0.12;
      tr.chugTimer = 0.2;
      tr.frameChug = false;
      tr.frameWhistle = false;
      tr.frameHiss = false;
      tr.frameBell = false;

      // Immediately update Car 10 & Car 11 timber logs, consist world transforms & Car 4 boarding matrices for Frame 0!
      this.syncTimberLogVisuals(tr);
      this.positionConsist(tr);
      for (let ci = 0; ci < tr.cars.length; ci++) {
        tr.cars[ci].group.updateMatrixWorld(true);
      }
    }

    this.syncPrimaryTrainState();
  }

  getTrainHudPoses(): TrainHudPose[] {
    return this.trains.map((tr) => ({
      id: tr.id,
      name: tr.direction > 0 ? 'EXP #1' : 'EXP #2',
      x: tr.worldPos.x,
      z: tr.worldPos.z,
      heading: tr.heading,
      color: tr.mapColor,
    }));
  }

  /**
   * Returns live passenger-coach boarding doors projected strictly onto the MATCHING outer platform edge
   * in station local coordinates so waiting NPCs NEVER cross railway tracks to board a train!
   */
  getStoppedTrainDoors(): StoppedTrainDoorSpot[] {
    const spots: StoppedTrainDoorSpot[] = [];
    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      if (tr.state !== 'stopped' || !tr.currentStationName) continue;
      const zone = this.stationZones.find((z) => z.stationName === tr.currentStationName);
      if (!zone) continue;

      for (const ci of tr.passengerCarIndices) {
        const car = tr.cars[ci];
        const cp = car.group.position;
        // Project coach world position directly into station local coordinates (exact side, zero sign-flip bugs!)
        const dx = cp.x - zone.cx;
        const dz = cp.z - zone.cz;
        const lx = dx * zone.cosR - dz * zone.sinR;
        const lz = dx * zone.sinR + dz * zone.cosR;
        const side: -1 | 1 = lx >= 0 ? 1 : -1;
        // Place door spot cleanly on the adjacent outer platform boarding strip right next to the coach steps!
        const lxDoor = side * (zone.platCenterX - zone.platHalfW + 0.65);
        const lzDoor = THREE.MathUtils.clamp(lz, -44, 44);
        const doorX = zone.cx + lxDoor * zone.cosR + lzDoor * zone.sinR;
        const doorZ = zone.cz - lxDoor * zone.sinR + lzDoor * zone.cosR;
        spots.push({
          stationName: tr.currentStationName,
          trainId: tr.id,
          side,
          doorX,
          doorY: zone.deckY,
          doorZ,
        });
      }
    }
    return spots;
  }

  getActiveTrainName(): string {
    return this.trains[this.activeBoardedTrainIndex]?.name ?? 'Western Pacific Express #1';
  }

  getPassengerBoardingPos(target = new THREE.Vector3()): THREE.Vector3 {
    const tr = this.trains[this.activeBoardedTrainIndex] ?? this.trains[0];
    tr.cars[4].group.updateMatrixWorld(true);
    return tr.boardingAnchor.getWorldPosition(target);
  }

  getPassengerStepApproachPos(fromPos: THREE.Vector3, target = new THREE.Vector3()): THREE.Vector3 {
    const tr = this.trains[this.activeBoardedTrainIndex] ?? this.trains[0];
    const bp = this.getPassengerBoardingPos(target);
    this.tmpWorldFwd.set(0, 0, 1).applyQuaternion(tr.cars[4].group.quaternion);
    this.tmpRight.crossVectors(this.tmpWorldFwd, this.tmpUp).normalize();
    const toPlayerDot = (fromPos.x - bp.x) * this.tmpRight.x + (fromPos.z - bp.z) * this.tmpRight.z;
    const side = toPlayerDot >= 0 ? 1 : -1;
    // Place walk-up target right outside Car 4's side boarding steps at platform deck height!
    bp.addScaledVector(this.tmpRight, side * 3.15);
    bp.y = tr.cars[4].group.position.y + 0.85;
    return bp;
  }

  getTrainPanoramicFocus(target = new THREE.Vector3()): THREE.Vector3 {
    const tr = this.trains[this.activeBoardedTrainIndex] ?? this.trains[0];
    const coach = tr.cars[5]?.group.position ?? tr.worldPos;
    const dining = tr.cars[6]?.group.position ?? tr.worldPos;
    return target.copy(coach).lerp(dining, 0.35);
  }

  getPassengerDisembarkPos(target = new THREE.Vector3()): THREE.Vector3 {
    const tr = this.trains[this.activeBoardedTrainIndex] ?? this.trains[0];
    const p = this.getPassengerBoardingPos(target);
    this.tmpWorldFwd.set(0, 0, 1).applyQuaternion(tr.cars[4].group.quaternion);
    this.tmpRight.crossVectors(this.tmpWorldFwd, this.tmpUp).normalize();
    // Always step out onto the outer station platform / clear outer trackside (away from the opposing twin track!)
    p.addScaledVector(this.tmpRight, 6.2);
    p.y = tr.cars[4].group.position.y + 0.85;
    return p;
  }

  isNearPassengerCoach(px: number, pz: number, selectIfNear = false): boolean {
    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      if (tr.currentSpeed >= 14.0) continue;
      for (const ci of tr.passengerCarIndices) {
        const cp = tr.cars[ci].group.position;
        if (Math.hypot(px - cp.x, pz - cp.z) < 12.5) {
          if (selectIfNear) {
            this.activeBoardedTrainIndex = ti;
            this.syncPrimaryTrainState();
          }
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Checks zero-allocation oriented bounding-box collision with ALL 26 cars (0..12 on both trains),
   * including locomotive cowcatcher, caboose rear deck, and all inter-car coupler/diaphragm joints!
   */
  checkTrainCollision(
    px: number,
    py: number,
    pz: number
  ): { hit: boolean; ragdoll: boolean; impulse: THREE.Vector3; pushX: number; pushZ: number } {
    const res = this.trainColResult;
    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      for (let i = 0; i < tr.cars.length; i++) {
        const car = tr.cars[i];
        const cp = car.group.position;
        if (Math.abs(py - (cp.y + 2.2)) > 3.8) continue;
        const dx = px - cp.x;
        const dz = pz - cp.z;
        const maxR = (car.frontLen > car.rearLen ? car.frontLen : car.rearLen) + car.halfW + 1.5;
        if (dx * dx + dz * dz > maxR * maxR) continue;

        this.tmpInvQuat.copy(car.group.quaternion).invert();
        this.tmpLocalPt.set(dx, py - cp.y, dz).applyQuaternion(this.tmpInvQuat);

        const lx = this.tmpLocalPt.x;
        const lz = this.tmpLocalPt.z;
        if (Math.abs(lx) < car.halfW && lz > -car.rearLen && lz < car.frontLen) {
          const sideSign = lx >= 0 ? 1 : -1;
          this.tmpWorldRight.set(1, 0, 0).applyQuaternion(car.group.quaternion);
          this.tmpWorldFwd.set(0, 0, 1).applyQuaternion(car.group.quaternion);

          if (tr.currentSpeed > 3.2) {
            const clampedSpd = Math.min(30, tr.currentSpeed);
            res.hit = true;
            res.ragdoll = true;
            res.impulse
              .set(0, 0, 0)
              .addScaledVector(this.tmpWorldFwd, clampedSpd * 0.95)
              .addScaledVector(this.tmpWorldRight, sideSign * (9.5 + clampedSpd * 0.35));
            res.impulse.y = 9.0 + clampedSpd * 0.2;
            res.pushX = 0;
            res.pushZ = 0;
            return res;
          }

          const penX = car.halfW - Math.abs(lx) + 0.18;
          const penFront = car.frontLen - lz + 0.18;
          const penRear = lz + car.rearLen + 0.18;
          const penZ = penFront < penRear ? penFront : penRear;
          res.hit = true;
          res.ragdoll = false;
          res.impulse.set(0, 0, 0);
          if (penX <= penZ) {
            res.pushX = this.tmpWorldRight.x * sideSign * penX;
            res.pushZ = this.tmpWorldRight.z * sideSign * penX;
          } else {
            const endSign = penFront < penRear ? 1 : -1;
            res.pushX = this.tmpWorldFwd.x * endSign * penZ;
            res.pushZ = this.tmpWorldFwd.z * endSign * penZ;
          }
          return res;
        }
      }
    }
    res.hit = false;
    res.ragdoll = false;
    res.impulse.set(0, 0, 0);
    res.pushX = 0;
    res.pushZ = 0;
    return res;
  }

  /**
   * Fast zero-allocation world raycast against all intact vintage slatted wooden shutters across BOTH express trains.
   * On hit: breaks the closest shutter (hiding the shutter and revealing its splintered hinge stub), writes world
   * impact point & outward normal into `outHitPos` / `outHitNormal`, and returns `true`.
   */
  checkShutterHit(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    maxDist: number,
    outHitPos: THREE.Vector3,
    outHitNormal: THREE.Vector3
  ): boolean {
    const dirLen = rayDir.length();
    if (dirLen < 1e-6 || maxDist <= 0) return false;
    const dirNorm = this.tmpRayDirNorm.copy(rayDir).multiplyScalar(1 / dirLen);

    let bestT = maxDist;
    let bestShutter: TrainShutter | null = null;
    let bestTrain: TrainConsist | null = null;

    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      const shutters = tr.shutters;
      let cachedCarIdx = -1;
      let carValid = false;

      for (let si = 0; si < shutters.length; si++) {
        const sh = shutters[si];
        if (!sh.intact) continue;

        if (sh.carIndex !== cachedCarIdx) {
          cachedCarIdx = sh.carIndex;
          const car = tr.cars[cachedCarIdx];
          const cp = car.group.position;
          // Broad-phase sphere reject (behind ray, past bestT + 16m, or > 16m laterally off ray!)
          this.tmpRayCarVec.subVectors(cp, rayOrigin);
          const proj = this.tmpRayCarVec.dot(dirNorm);
          if (proj < -16 || proj > bestT + 16) {
            carValid = false;
            continue;
          }
          const perpSq = this.tmpRayCarVec.lengthSq() - proj * proj;
          if (perpSq > 256) {
            carValid = false;
            continue;
          }
          carValid = true;
          this.tmpShutterInvQuat.copy(car.group.quaternion).invert();
          this.tmpRayOriginLocal.subVectors(rayOrigin, cp).applyQuaternion(this.tmpShutterInvQuat);
          this.tmpRayDirLocal.copy(dirNorm).applyQuaternion(this.tmpShutterInvQuat);
        }
        if (!carValid) continue;

        // Exact car-local AABB slab intersection against intact wooden shutter bounds
        const ox = this.tmpRayOriginLocal.x;
        const oy = this.tmpRayOriginLocal.y;
        const oz = this.tmpRayOriginLocal.z;
        const dx = this.tmpRayDirLocal.x;
        const dy = this.tmpRayDirLocal.y;
        const dz = this.tmpRayDirLocal.z;
        const lp = sh.localPos;

        let tmin = 0;
        let tmax = bestT;

        // X slab (thin shutter depth)
        const minX = lp.x - sh.halfD;
        const maxX = lp.x + sh.halfD;
        if (Math.abs(dx) < 1e-8) {
          if (ox < minX || ox > maxX) continue;
        } else {
          const inv = 1 / dx;
          let t1 = (minX - ox) * inv;
          let t2 = (maxX - ox) * inv;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) continue;
        }

        // Y slab (vertical shutter height)
        const minY = lp.y - sh.halfH;
        const maxY = lp.y + sh.halfH;
        if (Math.abs(dy) < 1e-8) {
          if (oy < minY || oy > maxY) continue;
        } else {
          const inv = 1 / dy;
          let t1 = (minY - oy) * inv;
          let t2 = (maxY - oy) * inv;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) continue;
        }

        // Z slab (shutter width along coach side)
        const minZ = lp.z - sh.halfW;
        const maxZ = lp.z + sh.halfW;
        if (Math.abs(dz) < 1e-8) {
          if (oz < minZ || oz > maxZ) continue;
        } else {
          const inv = 1 / dz;
          let t1 = (minZ - oz) * inv;
          let t2 = (maxZ - oz) * inv;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) continue;
        }

        const tHit = tmin >= 0 ? tmin : tmax;
        if (tHit >= 0 && tHit < bestT) {
          bestT = tHit;
          bestShutter = sh;
          bestTrain = tr;
        }
      }
    }

    if (!bestShutter || !bestTrain) return false;

    bestShutter.intact = false;
    bestShutter.repairTimer = 90.0;
    bestShutter.mesh.visible = false;
    bestShutter.brokenStubMesh.visible = true;

    outHitPos.copy(rayOrigin).addScaledVector(dirNorm, bestT);
    outHitNormal
      .copy(bestShutter.localNormal)
      .applyQuaternion(bestTrain.cars[bestShutter.carIndex].group.quaternion)
      .normalize();
    return true;
  }

  private pushSmoke(x: number, y: number, z: number, sr: number) {
    if (this.smokeUsed >= this.smokePool.length) return;
    const slot = this.smokePool[this.smokeUsed++];
    slot.pos.set(x, y, z);
    slot.speedRatio = sr;
    this.outSmokePositions.push(slot);
  }

  private pushWheelSteam(px: number, py: number, pz: number, dx: number, dy: number, dz: number) {
    if (this.wheelUsed >= this.wheelSteamPool.length) return;
    const slot = this.wheelSteamPool[this.wheelUsed++];
    slot.pos.set(px, py, pz);
    slot.dir.set(dx, dy, dz);
    this.outWheelSteams.push(slot);
  }

  update(dt: number, playerPos: THREE.Vector3, lightingCtx?: TrainLightingContext): TrainUpdateEvents {
    const outSmoke = this.outSmokePositions;
    const outWheel = this.outWheelSteams;
    outSmoke.length = 0;
    outWheel.length = 0;
    this.smokeUsed = 0;
    this.wheelUsed = 0;

    const dayTimeHours = lightingCtx?.dayTimeHours ?? 11.0;
    const rtxEnabled = lightingCtx?.rtxEnabled ?? false;
    const highLighting = lightingCtx?.highLighting ?? false;
    const rawSteamScale = lightingCtx?.steamScale ?? 1.2;
    const steamScale = THREE.MathUtils.clamp(rawSteamScale, 0.5, 3.0);
    const overcast = lightingCtx?.overcast ?? false;

    let closestDist = Infinity;
    let closestSpeedRatio = 0;
    let closestTrainIdx = 0;

    const simActive = dt > 0;
    const steamRoot = Math.sqrt(steamScale);

    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      tr.frameChug = false;
      tr.frameWhistle = false;
      tr.frameHiss = false;
      tr.frameBell = false;

      if (simActive) {
        // Early Smooth Station Braking (~490m out!), Slow 105m Station Rollout + Gradual ~18–22s Express Acceleration!
        if (tr.state === 'stopped') {
          tr.currentSpeed = 0;
          tr.stopTimer -= dt;
          tr.idleHissTimer -= dt;
          // Rare quiet idle steam hiss ONLY while stopped at a station (~every 16–22s)
          if (tr.idleHissTimer <= 0) {
            tr.idleHissTimer = 16.0 + Math.random() * 6.0;
            tr.frameHiss = true;
          }
          if (tr.stopTimer <= 0) {
            tr.state = 'moving';
            tr.departedElapsed = 0;
            tr.departedDist = 0;
            tr.lastApproachWhistleStation = null;
            tr.whistleCooldown = 50 + Math.random() * 40;
            // Departure whistle right as train starts rolling out of the station!
            tr.frameWhistle = true;
          }
        } else {
          let approachIdx = -1;
          let approachName = '';
          let approachAhead = Infinity;
          // Stop with locomotive near the front of the 128m station so all 5 passenger coaches line up with the platforms!
          const stopLead = tr.direction * 66;
          // Brisk smooth station braking (~310m out — >=50% faster slow-down than before while staying silky!)
          const brakeZone = 310;
          for (let i = 0; i < this.stations.length; i++) {
            if (i === tr.lastDepartedStationIndex) continue;
            const targetStopDist = (this.stations[i].splineDist + stopLead + this.totalLength) % this.totalLength;
            let ahead = ((targetStopDist - tr.dist) * tr.direction) % this.totalLength;
            if (ahead < 0) ahead += this.totalLength;
            if (ahead < brakeZone) {
              approachIdx = i;
              approachName = this.stations[i].name;
              approachAhead = ahead;
              break;
            }
          }

          if (approachIdx >= 0) {
            tr.state = 'stopping';
            tr.currentStationName = approachName;

            // Crisp station-entry whistle fired strictly ONCE right before entering each railway station zone!
            if (
              approachAhead < 210 &&
              approachAhead > 135 &&
              tr.lastApproachWhistleStation !== approachName
            ) {
              tr.lastApproachWhistleStation = approachName;
              tr.frameWhistle = true;
              tr.whistleCooldown = 50 + Math.random() * 40;
            }

            // Smooth, brisk 3-stage station arrival curve (>= 50% faster than before, zero hiss/whistle while braking):
            // (1) Express braking 310m -> 95m down to 14.5 m/s
            // (2) Smooth platform entry 14.5 -> 9.2 m/s across 95m -> 28m
            // (3) Crisp final halt 9.2 -> 0.85 -> 0 m/s over the last 28m!
            let targetSpeed: number;
            if (approachAhead > 95) {
              const aHigh = (tr.maxSpeed * tr.maxSpeed - 210.25) / (2 * 215);
              targetSpeed = Math.min(tr.maxSpeed, Math.sqrt(210.25 + 2 * aHigh * (approachAhead - 95)));
            } else if (approachAhead > 28) {
              targetSpeed = 9.2 + 5.3 * ((approachAhead - 28) / 67);
            } else {
              targetSpeed = Math.max(0.85, Math.sqrt(2 * 1.5 * Math.max(0, approachAhead - 0.25)));
            }

            if (tr.currentSpeed > targetSpeed) {
              tr.currentSpeed = Math.max(targetSpeed, tr.currentSpeed - 30.0 * dt);
            } else {
              tr.currentSpeed = Math.min(targetSpeed, tr.currentSpeed + 5.5 * dt);
            }

            if (approachAhead <= 1.35 && tr.currentSpeed < 2.8) {
              tr.state = 'stopped';
              tr.currentSpeed = 0;
              // Longer 17s stop at Copper Wells Lumberyard so overhead timber cranes visibly load fresh logs!
              tr.stopTimer = approachName.includes('Copper Wells') ? 17.0 : 14.0;
              tr.idleHissTimer = 16.0 + Math.random() * 6.0;
              tr.lastDepartedStationIndex = approachIdx;
              if (approachName.includes('Copper Wells')) {
                tr.timberLoadTarget = 1.0; // Fill designated timber carriages completely inside the walls!
              } else if (approachName.includes('Drybone')) {
                // Take out half the lumber onto Drybone Gulch's unloading deck!
                tr.timberLoadTarget = tr.timberLoadProgress > 0.5 ? 0.5 : tr.timberLoadProgress;
              } else if (approachName.includes('Ironwood')) {
                // Take out all remaining lumber onto Ironwood Rail Depot's unloading skids!
                tr.timberLoadTarget = 0.0;
              } else {
                tr.timberLoadTarget = tr.timberLoadProgress;
              }
              tr.frameBell = true;
              // One gentle brake-release hiss right as the train halts at the station!
              tr.frameHiss = true;
            }
          } else {
            tr.state = 'moving';
            tr.currentStationName = null;
            tr.departedElapsed = Math.min(90, tr.departedElapsed + dt);
            tr.departedDist = Math.min(1000, tr.departedDist + tr.currentSpeed * dt);

            if (tr.departedDist < 55) {
              // Brisk heavy rollout (~55m clearing station at 9 -> 21 m/s)
              const rolloutCap = 9.0 + (tr.departedDist / 55) * 12.0;
              const rolloutAccel = 2.6 + 0.12 * tr.currentSpeed;
              tr.currentSpeed = Math.min(rolloutCap, tr.currentSpeed + rolloutAccel * dt);
            } else {
              // Smooth gradual ramp up to full cruising express speed over ~10–12 seconds!
              const speedFrac = tr.currentSpeed / tr.maxSpeed;
              const accelRate = 4.6 + 9.2 * Math.pow(speedFrac, 0.55) * (1.0 - 0.12 * speedFrac);
              tr.currentSpeed = Math.min(tr.maxSpeed, tr.currentSpeed + accelRate * dt);
            }

            if (tr.lastDepartedStationIndex >= 0) {
              let distFromLast = Math.abs(tr.dist - this.stations[tr.lastDepartedStationIndex].splineDist);
              distFromLast = Math.min(distFromLast, this.totalLength - distFromLast);
              if (distFromLast > 340) {
                tr.lastDepartedStationIndex = -1;
                tr.lastApproachWhistleStation = null;
              }
            }
          }
        }

        tr.dist = (tr.dist + tr.direction * tr.currentSpeed * dt + this.totalLength) % this.totalLength;
        this.positionConsist(tr);

        const wheelSpin = (tr.currentSpeed * dt) / 0.85;
        tr.wheelPhase += wheelSpin;
        for (let c = 0; c < tr.cars.length; c++) {
          const wheels = tr.cars[c].wheels;
          for (let w = 0; w < wheels.length; w++) {
            wheels[w].rotation.x += wheelSpin;
          }
        }
        // Animate reciprocating vintage steel side connecting rods (quartered 90 deg left/right!)
        for (let r = 0; r < tr.sideRods.length; r++) {
          const phase = tr.wheelPhase + r * (Math.PI * 0.5);
          tr.sideRods[r].position.y = 1.36 + Math.sin(phase) * 0.34;
          tr.sideRods[r].position.z = -0.35 + Math.cos(phase) * 0.34;
        }
      }

      const dist = Math.hypot(playerPos.x - tr.worldPos.x, playerPos.z - tr.worldPos.z);
      tr.distToPlayer = dist;
      const speedRatio = THREE.MathUtils.clamp(tr.currentSpeed / tr.maxSpeed, 0, 1);
      if (dist < closestDist) {
        closestDist = dist;
        closestSpeedRatio = speedRatio;
        closestTrainIdx = ti;
      }

      if (simActive) {
        const isDepartingHard = tr.state === 'moving' && tr.departedElapsed < 11.5;
        let locoMatrixUpdated = false;

        // 1. Rich Smokestack Plumes (heavy billowing departure chug bursts + cruising plumes + visible idle wisps!)
        tr.smokeTimer -= dt;
        if (tr.smokeTimer <= 0 && dist < 980) {
          if (tr.state === 'stopped') {
            tr.smokeTimer = Math.max(0.055, 0.11 / steamRoot);
          } else if (isDepartingHard) {
            tr.smokeTimer = Math.max(0.018, 0.032 / steamRoot);
          } else if (tr.state === 'stopping') {
            tr.smokeTimer = Math.max(0.024, 0.055 / steamRoot);
          } else {
            tr.smokeTimer = Math.max(0.02, 0.04 / steamRoot);
          }

          tr.cars[0].group.updateMatrixWorld(true);
          locoMatrixUpdated = true;
          tr.smokeTip.getWorldPosition(this.tmpSmokeWorld);

          const puffs = tr.state === 'stopped'
            ? (steamScale >= 2.1 ? 2 : 1)
            : isDepartingHard
            ? (steamScale >= 2.1 ? 3 : steamScale >= 1.35 ? 2 : 1)
            : (steamScale >= 2.2 ? 3 : steamScale >= 1.45 ? 2 : 1);
          const emitRatio = tr.state === 'stopped'
            ? 0.09
            : isDepartingHard
            ? Math.max(speedRatio, 0.58)
            : speedRatio;

          for (let p = 0; p < puffs; p++) {
            const jx = p === 0 ? 0 : (Math.random() - 0.5) * 0.45;
            const jy = p * 0.28;
            const jz = p === 0 ? 0 : (Math.random() - 0.5) * 0.45;
            this.pushSmoke(
              this.tmpSmokeWorld.x + jx,
              this.tmpSmokeWorld.y + jy,
              this.tmpSmokeWorld.z + jz,
              emitRatio
            );
          }
        }

        // 2. Side Cylinder Wheel-Steam Jets (heavy departure chug blasts, braking/hiss clouds & idle wisps!)
        tr.wheelSteamTimer -= dt;
        const triggerHissBurst = tr.frameHiss && dist < 480;
        if ((tr.wheelSteamTimer <= 0 || triggerHissBurst) && dist < 520) {
          if (tr.state === 'stopped') {
            tr.wheelSteamTimer = Math.max(0.14, 0.34 / steamRoot);
          } else if (isDepartingHard) {
            tr.wheelSteamTimer = Math.max(0.045, 0.085 / steamRoot);
          } else if (tr.state === 'stopping') {
            tr.wheelSteamTimer = Math.max(0.055, 0.11 / steamRoot);
          } else {
            tr.wheelSteamTimer = Math.max(0.065, 0.145 / steamRoot);
          }

          if (!locoMatrixUpdated) {
            tr.cars[0].group.updateMatrixWorld(true);
          }
          this.tmpJetRight.set(1, 0, 0).applyQuaternion(tr.cars[0].group.quaternion);
          tr.wheelJetL.getWorldPosition(this.tmpJetPosL);
          tr.wheelJetR.getWorldPosition(this.tmpJetPosR);

          const pairs = triggerHissBurst
            ? (steamScale >= 1.5 ? 2 : 1)
            : isDepartingHard && steamScale >= 1.55
            ? 2
            : 1;

          for (let p = 0; p < pairs; p++) {
            const off = p * 0.35;
            this.pushWheelSteam(
              this.tmpJetPosL.x - this.tmpJetRight.x * off,
              this.tmpJetPosL.y + p * 0.12,
              this.tmpJetPosL.z - this.tmpJetRight.z * off,
              -this.tmpJetRight.x,
              -this.tmpJetRight.y,
              -this.tmpJetRight.z
            );
            this.pushWheelSteam(
              this.tmpJetPosR.x + this.tmpJetRight.x * off,
              this.tmpJetPosR.y + p * 0.12,
              this.tmpJetPosR.z + this.tmpJetRight.z * off,
              this.tmpJetRight.x,
              this.tmpJetRight.y,
              this.tmpJetRight.z
            );
          }
        }

        tr.chugTimer -= dt;
        if (tr.chugTimer <= 0 && tr.currentSpeed > 0.6) {
          tr.chugTimer = Math.max(0.11, 0.42 - speedRatio * 0.29);
          tr.frameChug = true;
        }

        tr.whistleCooldown -= dt;
        if (tr.whistleCooldown <= 0 && dist < 520 && tr.state === 'moving') {
          let nearestStationDist = Infinity;
          for (let si = 0; si < this.stations.length; si++) {
            let sd = Math.abs(tr.dist - this.stations[si].splineDist);
            sd = Math.min(sd, this.totalLength - sd);
            if (sd < nearestStationDist) nearestStationDist = sd;
          }
          // Random open-track whistle ONLY far from any station (> 320m), rare 50–90s interval!
          if (nearestStationDist > 320) {
            tr.whistleCooldown = 50 + Math.random() * 40;
            tr.frameWhistle = true;
          } else {
            tr.whistleCooldown = 12 + Math.random() * 8;
          }
        }

        // Gradually repair shot wooden shutters after ~90s or once the train loops far away from the player
        for (let si = 0; si < tr.shutters.length; si++) {
          const sh = tr.shutters[si];
          if (!sh.intact) {
            sh.repairTimer -= dt;
            if (sh.repairTimer <= 0 || dist > 680) {
              sh.intact = true;
              sh.repairTimer = 0;
              sh.mesh.visible = true;
              sh.brokenStubMesh.visible = false;
            }
          }
        }
      }
    }

    // Filter audio events cleanly so distant trains never trigger phantom loud sounds next to the player
    let chugBeat = false;
    let whistleBlow = false;
    let hissTrigger = false;
    let bellRing = false;
    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      const isClosest = ti === closestTrainIdx;
      const d = tr.distToPlayer;
      if (tr.frameChug && isClosest && d < 340) chugBeat = true;
      if (tr.frameWhistle && ((isClosest && d < 760) || d < 340)) whistleBlow = true;
      if (tr.frameHiss && ((isClosest && d < 420) || d < 240)) hissTrigger = true;
      if (tr.frameBell && ((isClosest && d < 320) || d < 200)) bellRing = true;
    }

    // -------------------------------------------------------------------------
    // NIGHT-TIME TRAIN LIGHTING + VOLUMETRIC / RTX LIGHT SPILL (ZERO ALLOCS!)
    // -------------------------------------------------------------------------
    const lightDt = simActive ? dt : 0.05;
    this.lightElapsed += simActive ? dt : 0.016;
    const duskT = THREE.MathUtils.smoothstep(dayTimeHours, 17.8, 19.5);
    const dawnT = 1.0 - THREE.MathUtils.smoothstep(dayTimeHours, 4.9, 6.5);
    const targetNight = Math.max(duskT, dawnT);
    const stormGlow = overcast ? 0.48 : Math.max(0, this.lastAppliedWetness) * 0.35;
    const targetWinGlow = Math.max(targetNight, stormGlow);
    const enhancedLighting = rtxEnabled || highLighting;
    const targetSpill = enhancedLighting ? targetNight : 0;
    const targetDynLight = enhancedLighting ? targetNight : 0;

    if (dt <= 0) {
      // Snap immediately when adjusting time-of-day in frozen Photo Mode!
      this.smoothNightFactor = targetNight;
      this.smoothWindowGlow = targetWinGlow;
      this.smoothSpillFactor = targetSpill;
      this.smoothDynLightFactor = targetDynLight;
    } else {
      this.smoothNightFactor = THREE.MathUtils.damp(this.smoothNightFactor, targetNight, 3.8, lightDt);
      this.smoothWindowGlow = THREE.MathUtils.damp(this.smoothWindowGlow, targetWinGlow, 3.8, lightDt);
      this.smoothSpillFactor = THREE.MathUtils.damp(this.smoothSpillFactor, targetSpill, 4.2, lightDt);
      this.smoothDynLightFactor = THREE.MathUtils.damp(this.smoothDynLightFactor, targetDynLight, 4.2, lightDt);
    }

    const nightF = this.smoothNightFactor;
    const winGlow = this.smoothWindowGlow;
    const spillF = this.smoothSpillFactor;
    const rtxBoost = rtxEnabled ? 1.25 : 1.0;

    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      const phase = this.lightElapsed * (5.2 + ti * 1.1) + ti * 2.3;
      const fireFlicker = 0.88 + 0.12 * Math.sin(phase) * Math.cos(phase * 1.73);
      const speedEffort = tr.state === 'moving' && tr.departedElapsed < 12 ? 1.28 : 1.0;

      // Warm illuminated passenger coach & cab windows
      tr.coachWindowMat.emissiveIntensity = THREE.MathUtils.lerp(0.08, 2.35 * rtxBoost, winGlow);
      // Bright incandescent locomotive headlamp lens
      tr.headlampLensMat.emissiveIntensity = THREE.MathUtils.lerp(0.28, 4.2 * rtxBoost, Math.max(nightF, stormGlow * 0.7));
      // Glowing coal firebox inside locomotive cab
      tr.fireboxMat.emissiveIntensity = THREE.MathUtils.lerp(1.15, 3.35 * rtxBoost, nightF) * fireFlicker * speedEffort;
      // Smokebox classification marker lamps
      tr.markerLampMat.emissiveIntensity = THREE.MathUtils.lerp(0.18, 2.6 * rtxBoost, winGlow);
      // Caboose red/amber tail lanterns
      tr.tailLanternMat.emissiveIntensity = THREE.MathUtils.lerp(0.32, 3.5 * rtxBoost, Math.max(nightF, stormGlow * 0.75));

      // Volumetric forward headlamp cones + lens halo
      const volAlpha = enhancedLighting ? nightF : nightF * 0.42;
      const showHeadlampVol = volAlpha > 0.015;
      tr.headlampVolGroup.visible = showHeadlampVol;
      if (showHeadlampVol) {
        tr.headlampBeamOuterMat.opacity = volAlpha * (rtxEnabled ? 0.24 : 0.18);
        tr.headlampBeamInnerMat.opacity = volAlpha * (rtxEnabled ? 0.30 : 0.22);
        tr.headlampHaloMat.opacity = volAlpha * (rtxEnabled ? 0.65 : 0.48);
      }

      // Warm golden light-spill sheets projecting outward from passenger coach windows onto platforms/ground
      const showWindowSpill = spillF > 0.015;
      if (showWindowSpill) {
        tr.windowSpillMat.opacity = spillF * (rtxEnabled ? 0.36 : 0.25);
      }
      for (let wi = 0; wi < tr.windowSpillMeshes.length; wi++) {
        tr.windowSpillMeshes[wi].visible = showWindowSpill;
      }

      // Caboose rear red-amber tail halo
      const showTailHalo = nightF > 0.02;
      tr.tailHaloMesh.visible = showTailHalo;
      if (showTailHalo) {
        tr.tailHaloMat.opacity = nightF * (rtxEnabled ? 0.58 : 0.42);
      }
    }

    // Shared <= 3 lightweight dynamic lights positioned ONLY on the nearest express train when night + (RTX || High)
    const bestTr = this.trains[closestTrainIdx];
    const distFade = 1.0 - THREE.MathUtils.smoothstep(closestDist, 240, 390);
    const dynStrength = this.smoothDynLightFactor * distFade;
    if (bestTr && dynStrength > 0.005) {
      const lp = bestTr.worldPos;
      const fw = bestTr.forward;
      this.tmpLightPos.set(lp.x + fw.x * 6.2, lp.y + 4.82 + fw.y * 6.2, lp.z + fw.z * 6.2);
      this.tmpLightTarget.set(lp.x + fw.x * 42.0, lp.y + 0.35 + fw.y * 42.0, lp.z + fw.z * 42.0);
      this.locoSpotLight.position.copy(this.tmpLightPos);
      this.locoSpotTarget.position.copy(this.tmpLightTarget);
      this.locoSpotTarget.updateMatrixWorld();
      this.locoSpotLight.intensity = dynStrength * (rtxEnabled ? 42.0 : 30.0);

      const coachF = bestTr.cars[5].group.position;
      const coachR = bestTr.cars[7].group.position;
      this.cabinLightFront.position.set(coachF.x, coachF.y + 3.5, coachF.z);
      this.cabinLightRear.position.set(coachR.x, coachR.y + 3.5, coachR.z);
      const cabinInt = dynStrength * (rtxEnabled ? 10.0 : 7.2);
      this.cabinLightFront.intensity = cabinInt;
      this.cabinLightRear.intensity = cabinInt * 0.94;
    } else {
      this.locoSpotLight.intensity = 0;
      this.cabinLightFront.intensity = 0;
      this.cabinLightRear.intensity = 0;
    }

    this.syncPrimaryTrainState();

    // Animate Copper Wells Lumberyard sawmill circular sawblade, live overhead loading cranes (lowering logs INTO
    // the designated timber carriages), AND destination unloading decks at Drybone Gulch & Ironwood Rail Depot!
    if (this.lumberSawBlade && simActive) {
      this.lumberSawBlade.rotation.x += dt * 14.0;
    }

    let cwLoadingDirA = false;
    let cwLoadingDirB = false;
    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      if (tr.state === 'stopped' && tr.currentStationName && simActive) {
        const stName = tr.currentStationName;
        if (stName.includes('Copper Wells') && tr.timberLoadProgress < tr.timberLoadTarget) {
          // Fill designated timber carriages progressively from Copper Wells overhead cranes (0 -> 1 over ~14s)
          tr.timberLoadProgress = Math.min(tr.timberLoadTarget, tr.timberLoadProgress + dt * 0.072);
          if (tr.direction > 0) cwLoadingDirA = true;
          else cwLoadingDirB = true;
        } else if (
          (stName.includes('Drybone') || stName.includes('Ironwood')) &&
          tr.timberLoadProgress > tr.timberLoadTarget
        ) {
          // Unload timber out of designated carriages onto station receiving skids (Drybone: half, Ironwood: all!)
          const unloadDelta = Math.min(tr.timberLoadProgress - tr.timberLoadTarget, dt * 0.068);
          tr.timberLoadProgress -= unloadDelta;
          const stKey: 'Drybone' | 'Ironwood' = stName.includes('Ironwood') ? 'Ironwood' : 'Drybone';
          for (let di = 0; di < this.unloadingDecks.length; di++) {
            const deck = this.unloadingDecks[di];
            if (deck.stationKey === stKey && deck.direction === tr.direction) {
              deck.fill = Math.min(1.0, deck.fill + unloadDelta * 0.85);
            }
          }
        }
      }

      // Reveal/remove discrete whole pine timber logs neatly INSIDE both staked timber carriages!
      this.syncTimberLogVisuals(tr);
    }

    // Animate Copper Wells overhead gantry crane hoists lowering log bundles straight DOWN INTO Car 10!
    if (this.lumberHoists.length > 0 && simActive) {
      for (let hi = 0; hi < this.lumberHoists.length; hi++) {
        const h = this.lumberHoists[hi];
        const isActiveLoad = h.direction > 0 ? cwLoadingDirA : cwLoadingDirB;
        // Track A (+5.4) sits at station local X = -5.4; Track B (-5.4) sits at station local X = +5.4
        const trackLocalX = h.direction > 0 ? -TRACK_HALF_SEP : TRACK_HALF_SEP;
        const yardPickupX = -25.0;
        h.phase = (h.phase + dt * (isActiveLoad ? 1.05 : 0.25)) % (Math.PI * 2);
        const cycle = (Math.sin(h.phase - Math.PI * 0.5) + 1) * 0.5; // 0 = over yard, 1 = directly over timber carriage
        const goingToTrain = Math.cos(h.phase - Math.PI * 0.5) >= 0;

        const targetX = isActiveLoad
          ? THREE.MathUtils.lerp(yardPickupX, trackLocalX, cycle)
          : THREE.MathUtils.lerp(-26.0, -20.0, cycle);
        h.trolley.position.x = THREE.MathUtils.damp(h.trolley.position.x, targetX, 3.6, dt);

        // Lower directly INTO the open timber carriage bed (y = -12.1) when centered over the car, lift back clear!
        const overCar = isActiveLoad ? THREE.MathUtils.smoothstep(cycle, 0.78, 0.99) : 0;
        const overYard = isActiveLoad ? 1.0 - THREE.MathUtils.smoothstep(cycle, 0.01, 0.22) : 0;
        const targetDropY = THREE.MathUtils.lerp(-4.6, -12.1, Math.max(overCar, overYard * 0.65));
        h.bundle.position.y = THREE.MathUtils.damp(h.bundle.position.y, targetDropY, 4.4, dt);
        // Show strapped pine logs while carrying from yard into carriage; hide while returning empty for next bundle!
        h.carriedLogs.visible = !isActiveLoad || goingToTrain || cycle > 0.92;
      }
    }

    // Animate Drybone Gulch & Ironwood Rail Depot unloading derrick booms & receiving timber stacks!
    if (this.unloadingDecks.length > 0) {
      for (let di = 0; di < this.unloadingDecks.length; di++) {
        const deck = this.unloadingDecks[di];
        let activeUnload = false;
        for (let ti = 0; ti < this.trains.length; ti++) {
          const tr = this.trains[ti];
          if (
            tr.state === 'stopped' &&
            tr.direction === deck.direction &&
            tr.currentStationName?.includes(deck.stationKey) &&
            tr.timberLoadProgress > tr.timberLoadTarget + 0.01
          ) {
            activeUnload = true;
            break;
          }
        }
        if (simActive) {
          if (activeUnload) {
            deck.phase += dt * 1.15;
            const swing = Math.sin(deck.phase) * 0.55;
            deck.boom.rotation.y = THREE.MathUtils.damp(deck.boom.rotation.y, deck.direction * (0.35 + swing), 4.0, dt);
          } else {
            // Slowly consume stacked yard lumber over time so repeated deliveries keep visibly filling the deck!
            deck.fill = Math.max(0.24, deck.fill - dt * 0.0025);
            deck.boom.rotation.y = THREE.MathUtils.damp(deck.boom.rotation.y, 0, 2.0, dt);
          }
        }
        const visibleLogs = Math.round(THREE.MathUtils.clamp(deck.fill, 0, 1) * deck.logs.length);
        for (let li = 0; li < deck.logs.length; li++) {
          deck.logs[li].visible = li < visibleLogs;
        }
      }
    }

    const res = this.updateResult;
    res.smokePositions = outSmoke;
    res.wheelSteams = outWheel;
    res.smokePos = outSmoke.length > 0 ? outSmoke[0].pos : null;
    res.wheelSteamLeft = outWheel.length > 0 ? outWheel[0] : null;
    res.wheelSteamRight = outWheel.length > 1 ? outWheel[1] : null;
    res.speedRatio = closestSpeedRatio;
    res.chugBeat = chugBeat;
    res.whistleBlow = whistleBlow;
    res.hissTrigger = hissTrigger;
    res.bellRing = bellRing;
    res.distanceToPlayer = closestDist;
    return res;
  }

  /**
   * Fast O(1) twin-track & giant 128m wrap-around station clearance check so ZERO trees or rocks clip!
   */
  isNearTrack(x: number, z: number, clearanceMeters = 24.0): boolean {
    const cellSpan = Math.ceil(clearanceMeters / this.gridCellSize);
    const gx = Math.floor(x / this.gridCellSize);
    const gz = Math.floor(z / this.gridCellSize);
    const maxSq = clearanceMeters * clearanceMeters;

    for (let ox = -cellSpan; ox <= cellSpan; ox++) {
      for (let oz = -cellSpan; oz <= cellSpan; oz++) {
        const bucket = this.railGrid.get(this.railCellKey(gx + ox, gz + oz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const s = bucket[i];
          const sx = s.bx - s.ax;
          const sz = s.bz - s.az;
          const lenSq = sx * sx + sz * sz;
          let t = lenSq > 1e-6 ? ((x - s.ax) * sx + (z - s.az) * sz) / lenSq : 0;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const dx = x - (s.ax + sx * t);
          const dz = z - (s.az + sz * t);
          if (dx * dx + dz * dz < maxSq) return true;
        }
      }
    }
    for (const st of this.stations) {
      const stClear = st.name.includes('Copper Wells') ? 116 : 88;
      if (Math.hypot(x - st.x, z - st.z) < stClear) return true;
    }
    return false;
  }

  /**
   * Fast O(1) lookup of nearest railway centerline Y & perpendicular distance (for zero-overlap terrain benching!).
   */
  sampleTrackCenterY(x: number, z: number, maxDist = 15.0): { railY: number; dist: number; isRiver: boolean } | null {
    const gx = Math.floor(x / this.gridCellSize);
    const gz = Math.floor(z / this.gridCellSize);
    const cellSpan = Math.max(1, Math.ceil(maxDist / this.gridCellSize));
    let bestDistSq = maxDist * maxDist;
    let bestY = 0;
    let bestRiver = false;
    let found = false;
    for (let ox = -cellSpan; ox <= cellSpan; ox++) {
      for (let oz = -cellSpan; oz <= cellSpan; oz++) {
        const bucket = this.railGrid.get(this.railCellKey(gx + ox, gz + oz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const s = bucket[i];
          const sx = s.bx - s.ax;
          const sz = s.bz - s.az;
          const lenSq = sx * sx + sz * sz;
          let t = lenSq > 1e-6 ? ((x - s.ax) * sx + (z - s.az) * sz) / lenSq : 0;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const dx = x - (s.ax + sx * t);
          const dz = z - (s.az + sz * t);
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestY = s.ay + (s.by - s.ay) * t;
            bestRiver = s.isRiverBridge;
            found = true;
          }
        }
      }
    }
    if (!found) return null;
    return { railY: bestY, dist: Math.sqrt(bestDistSq), isRiver: bestRiver };
  }

  private sampleRailDeckHeight(x: number, z: number, currentY?: number): number | null {
    // 1. Check ALL Giant 128m Wrap-Around Station walkable surfaces (Platforms, 4 Ramps, Overhead Bridge & Stairs!)
    let stationH: number | null = null;
    for (let i = 0; i < this.stationWalkables.length; i++) {
      const s = this.stationWalkables[i];
      const dx = x - s.cx;
      const dz = z - s.cz;
      const lx = dx * s.cosR - dz * s.sinR;
      const lz = dx * s.sinR + dz * s.cosR;
      if (lx < s.minLx || lx > s.maxLx || lz < s.minLz || lz > s.maxLz) continue;

      let surfY: number;
      if (s.kind === 'flat') {
        surfY = s.yStart;
      } else {
        const t = Math.max(0, Math.min(1, (lz - s.minLz) / Math.max(0.01, s.maxLz - s.minLz)));
        if (s.kind === 'ramp_z') {
          const groundY = renderedTerrainHeightAt(x, z);
          const lowY = Math.min(groundY, Math.min(s.yStart, s.yEnd));
          const highY = Math.max(s.yStart, s.yEnd);
          const isAscending = s.yEnd > s.yStart;
          surfY = THREE.MathUtils.lerp(lowY, highY, isAscending ? t : 1 - t);
        } else {
          surfY = THREE.MathUtils.lerp(s.yStart, s.yEnd, t);
        }
      }

      if (currentY === undefined || currentY >= surfY - s.stepUpTolerance) {
        if (stationH === null || surfY > stationH) {
          stationH = surfY;
        }
      }
    }

    // 2. Check wide twin-track ballast, solid overland embankments & wide river railway bridges with outer pedestrian pavements!
    const gx = Math.floor(x / this.gridCellSize);
    const gz = Math.floor(z / this.gridCellSize);
    let bestDistSq = 256.0; // max 16.0m perpendicular radius (covers +/-11.2m river bridges & +/-14.8m embankment shoulders!)
    let bestY = 0;
    let bestIsRiverBridge = false;
    let found = false;

    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = this.railGrid.get(this.railCellKey(gx + ox, gz + oz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const s = bucket[i];
          const sx = s.bx - s.ax;
          const sz = s.bz - s.az;
          const lenSq = sx * sx + sz * sz;
          let t = lenSq > 1e-6 ? ((x - s.ax) * sx + (z - s.az) * sz) / lenSq : 0;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const px = s.ax + sx * t;
          const pz = s.az + sz * t;
          const dx = x - px;
          const dz = z - pz;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestY = s.ay + (s.by - s.ay) * t;
            bestIsRiverBridge = s.isRiverBridge;
            found = true;
          }
        }
      }
    }

    let railH: number | null = null;
    if (found) {
      const dist = Math.sqrt(bestDistSq);
      const deckTop = bestY + 0.22;
      const groundY = renderedTerrainHeightAt(x, z);

      if (bestIsRiverBridge) {
        // Wide Twin-Track River Railway Bridge + Outer Pedestrian Pavements (+/- 11.2m full walkable width!):
        // ONLY true river bridges allow swimmers cleanly underneath (currentY < deckTop - 2.4) while staying 100% solid on top!
        const elev = deckTop - groundY;
        if (dist <= 11.2 && (currentY === undefined || currentY >= deckTop - 2.4)) {
          railH = Math.max(groundY, deckTop);
        } else if (dist <= 14.8 && elev <= 2.4) {
          const t = (dist - 11.2) / 3.6;
          railH = THREE.MathUtils.lerp(Math.max(groundY, deckTop), groundY, t * t * (3 - 2 * t));
        }
      } else {
        // ALL overland tracks & raised forest/hillside embankments: 100% solid continuous ground/embankment
        // across +/- 9.4m crown AND smooth sloped shoulders (9.4..14.8m tapering cleanly down to groundY),
        // REGARDLESS of elev or currentY — approaching from below walks smoothly UP onto the track and NEVER clips underneath!
        const safeDeck = Math.max(groundY, deckTop);
        if (dist <= 9.4) {
          railH = safeDeck;
        } else if (dist <= 14.8) {
          const t = (dist - 9.4) / 5.4;
          railH = THREE.MathUtils.lerp(safeDeck, groundY, t * t * (3 - 2 * t));
        }
      }
    }

    let bestH: number | null = stationH;
    if (railH !== null && (bestH === null || railH > bestH)) bestH = railH;
    return bestH;
  }

  applyCameraCulling(
    isInView: (cx: number, cy: number, cz: number, radius: number, maxDist?: number) => boolean,
    enabled: boolean,
    keepVisible = false,
    maxDist = 860
  ) {
    const drawDist = Math.max(0, maxDist);

    // 1. Express Train Cars & Articulated Pin-to-Pin Connectors
    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      for (let i = 0; i < tr.cars.length; i++) {
        const car = tr.cars[i];
        if (!enabled || (keepVisible && ti === this.activeBoardedTrainIndex)) {
          car.group.visible = true;
        } else if (drawDist <= 0) {
          car.group.visible = false;
        } else {
          const p = car.group.position;
          car.group.visible = isInView(p.x, p.y + 3.0, p.z, car.halfLen + 4.0, drawDist);
        }
      }
      for (let i = 0; i < tr.connectors.length; i++) {
        const conn = tr.connectors[i];
        conn.group.visible = tr.cars[conn.frontIdx].group.visible || tr.cars[conn.rearIdx].group.visible;
      }
    }

    // 2. All 4 Grand Stations + Copper Wells Lumberyard (static structures + animated sawmill/cranes)
    for (let i = 0; i < this.stationBounds.length; i++) {
      const b = this.stationBounds[i];
      if (!enabled) {
        b.group.visible = true;
      } else if (drawDist <= 0) {
        b.group.visible = false;
      } else {
        b.group.visible = isInView(b.cx, b.cy, b.cz, b.radius, drawDist + b.extraDist);
      }
    }

    // 3. All River Railway Bridges & Overland Timber Trestles
    for (let i = 0; i < this.trestleBounds.length; i++) {
      const b = this.trestleBounds[i];
      if (!enabled) {
        b.group.visible = true;
      } else if (drawDist <= 0) {
        b.group.visible = false;
      } else {
        b.group.visible = isInView(b.cx, b.cy, b.cz, b.radius, drawDist + b.extraDist);
      }
    }
  }

  dispose(scene: THREE.Scene) {
    setRailHeightProvider(null);
    this.beamTex?.dispose();
    this.windowSpillTex?.dispose();
    this.haloTex?.dispose();
    this.shutterTex?.dispose();
    this.locoSpotLight?.dispose();
    this.cabinLightFront?.dispose();
    this.cabinLightRear?.dispose();
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      } else if (obj instanceof THREE.Light) {
        obj.dispose();
      }
    });
    scene.remove(this.group);
  }
}
