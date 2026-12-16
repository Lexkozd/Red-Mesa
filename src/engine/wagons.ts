import * as THREE from 'three';
import { buildHighPolySpokedWheel, createPinchedStetsonHat } from './highPolySculpt';
import {
  SOUTH_TRAIL_POINTS,
  SPUR_TRAIL_POINTS,
  TRAIL_POINTS,
  bridgeDeckHeightAt,
  groundHeightAt,
} from './terrain';
import type { ProceduralTextureSet } from './textures';
import type { WagonSaveSnapshot, WeatherType } from './types';

export interface WagonWorldContext {
  dayTimeHours: number;
  weather: WeatherType;
}

type WagonVariant = 'covered' | 'supply' | 'stagecoach';

interface WagonStopZone {
  dist: number;
  minDuration: number;
  maxDuration: number;
  label: string;
}

interface DraftHorseRig {
  root: THREE.Group;
  neckHead: THREE.Group;
  tail: THREE.Group;
  legs: THREE.Group[]; // [FL, FR, BL, BR]
}

interface RoamingWagon {
  id: string;
  variant: WagonVariant;
  curve: THREE.CatmullRomCurve3;
  curveLen: number;
  stops: WagonStopZone[];
  initialDist: number;
  initialDirection: 1 | -1;
  initialSpeed: number;
  initialLastStopIdx: number;
  initialStopCount: number;
  initialGaitPhase: number;
  initialIdlePhase: number;
  dist: number;
  direction: 1 | -1;
  maxSpeed: number;
  currentSpeed: number;
  prevSpeed: number;
  wheelAngleFront: number;
  wheelAngleRear: number;
  gaitPhase: number;
  idlePhase: number;
  stopTimer: number;
  lastStopIdx: number;
  stopCount: number;
  group: THREE.Group;
  frontWheels: THREE.Object3D[];
  rearWheels: THREE.Object3D[];
  horses: DraftHorseRig[];
  driverTorso: THREE.Group;
  driverHead: THREE.Group;
  driverArms: THREE.Group[];
  reins: THREE.Mesh[];
  worldPos: THREE.Vector3;
  smoothedY: number;
  heading: number;
  pitch: number;
  roll: number;
  smoothedTurnRate: number;
  laneOffset: number;
  driverHeadYaw: number;
  driverHeadPitch: number;
  driverTorsoPitch: number;
  driverTorsoRoll: number;
  fwdX: number;
  fwdZ: number;
  initialized: boolean;
  accumDt: number;
  simTier: 0 | 1 | 2;
  poseStale: boolean;
}

const WAGON_TIER0_DIST_SQ = 115 * 115;
const WAGON_TIER1_DIST_SQ = 290 * 290;
const WAGON_TIER2_INTERVAL = 1 / 3; // ~3 Hz virtual route schedule progression

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function deterministicUnit(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export class FrontierWagonSystem {
  group = new THREE.Group();
  private wagons: RoamingWagon[] = [];
  private readonly wagonPositions: { x: number; z: number }[] = [];
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpAhead = new THREE.Vector3();
  private readonly tmpTan = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly restoreSentinelPos = new THREE.Vector3(99999, 0, 99999);

  private readonly lanternGlassMat: THREE.MeshStandardMaterial;
  private readonly coachWindowMat: THREE.MeshStandardMaterial;
  private readonly lanternColorLit = new THREE.Color('#ffe6b0');
  private readonly lanternColorDim = new THREE.Color('#b89a6e');
  private readonly coachWinColorLit = new THREE.Color('#ffd996');
  private readonly coachWinColorDim = new THREE.Color('#35404a');
  private lanternGlowFactor = 0;
  private elapsedTime = 0;
  private simFrame = 0;

  constructor(scene: THREE.Scene, textures: ProceduralTextureSet) {
    const woodMat = new THREE.MeshStandardMaterial({
      map: textures.woodPlank,
      normalMap: textures.woodPlankNormal,
      color: '#7a5638',
      roughness: 0.86,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      map: textures.woodDark,
      normalMap: textures.woodPlankNormal,
      color: '#432f20',
      roughness: 0.9,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      map: textures.rustIron,
      color: '#2c2927',
      roughness: 0.48,
      metalness: 0.82,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#d4a359',
      roughness: 0.28,
      metalness: 0.88,
    });
    const canvasMat = new THREE.MeshStandardMaterial({
      map: textures.canvasTent,
      color: '#e5dac3',
      roughness: 0.92,
      side: THREE.DoubleSide,
    });
    const coachMat = new THREE.MeshStandardMaterial({
      map: textures.woodPlank,
      color: '#782b21',
      roughness: 0.68,
    });
    const crateMat = new THREE.MeshStandardMaterial({
      map: textures.woodPlank,
      color: '#b48a5c',
      roughness: 0.88,
    });
    const leatherMat = new THREE.MeshStandardMaterial({
      color: '#2b1c12',
      roughness: 0.68,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: '#c89572',
      roughness: 0.72,
    });
    this.lanternGlassMat = new THREE.MeshStandardMaterial({
      color: this.lanternColorDim.clone(),
      emissive: new THREE.Color('#ff9d3b'),
      emissiveIntensity: 0.06,
      roughness: 0.22,
    });
    this.coachWindowMat = new THREE.MeshStandardMaterial({
      color: this.coachWinColorDim.clone(),
      emissive: new THREE.Color('#ff9c3a'),
      emissiveIntensity: 0.04,
      roughness: 0.28,
      metalness: 0.15,
    });

    const horseCoats = [
      new THREE.MeshStandardMaterial({ color: '#6e4326', roughness: 0.74 }),
      new THREE.MeshStandardMaterial({ color: '#8f623c', roughness: 0.74 }),
      new THREE.MeshStandardMaterial({ color: '#382a22', roughness: 0.72 }),
      new THREE.MeshStandardMaterial({ color: '#c8bcab', roughness: 0.76 }),
    ];
    const driverCoats = [
      new THREE.MeshStandardMaterial({ color: '#4c3a2b', roughness: 0.86 }),
      new THREE.MeshStandardMaterial({ color: '#303945', roughness: 0.86 }),
      new THREE.MeshStandardMaterial({ color: '#6b3629', roughness: 0.86 }),
      new THREE.MeshStandardMaterial({ color: '#4b5542', roughness: 0.86 }),
    ];
    const hatMat = new THREE.MeshStandardMaterial({ color: '#241c17', roughness: 0.85 });

    // Shared horse, driver & coach lantern geometries (minimal draw/memory overhead across all 7 teams!)
    const horseBodyGeo = new THREE.CapsuleGeometry(0.36, 1.05, 8, 14);
    horseBodyGeo.rotateX(Math.PI / 2);
    const horseCollarGeo = new THREE.TorusGeometry(0.29, 0.055, 8, 16);
    const horseNeckGeo = new THREE.CylinderGeometry(0.14, 0.24, 0.78, 10);
    const horseHeadGeo = new THREE.BoxGeometry(0.22, 0.24, 0.56);
    const horseManeGeo = new THREE.BoxGeometry(0.07, 0.58, 0.12);
    const horseLegGeo = new THREE.CylinderGeometry(0.068, 0.048, 0.92, 8);
    const horseHoofGeo = new THREE.CylinderGeometry(0.055, 0.06, 0.1, 7);
    const horseTailGeo = new THREE.CylinderGeometry(0.04, 0.08, 0.78, 7);
    const { brimGeo, crownGeo } = createPinchedStetsonHat(0.32, 0.15, 0.16, 18);

    const driverTorsoGeo = new THREE.BoxGeometry(0.42, 0.58, 0.28);
    const driverHeadGeo = new THREE.SphereGeometry(0.14, 10, 8);
    const driverArmGeo = new THREE.CapsuleGeometry(0.055, 0.36, 6, 8);

    const lanternGlassGeo = new THREE.CylinderGeometry(0.085, 0.072, 0.19, 8);
    const lanternCapGeo = new THREE.ConeGeometry(0.115, 0.085, 8);
    const lanternBaseGeo = new THREE.CylinderGeometry(0.09, 0.075, 0.045, 8);
    const lanternBracketGeo = new THREE.BoxGeometry(0.18, 0.035, 0.035);

    const traceGeo = new THREE.BoxGeometry(0.035, 0.035, 2.15);
    const reinGeo = new THREE.BoxGeometry(0.025, 0.025, 2.65);

    const buildCoachLantern = (x: number, y: number, z: number, bracketDirX: number): THREE.Group => {
      const lantern = new THREE.Group();
      lantern.position.set(x, y, z);

      const glass = new THREE.Mesh(lanternGlassGeo, this.lanternGlassMat);
      const cap = new THREE.Mesh(lanternCapGeo, ironMat);
      cap.position.y = 0.135;
      const base = new THREE.Mesh(lanternBaseGeo, brassMat);
      base.position.y = -0.115;
      lantern.add(glass, cap, base);

      if (bracketDirX !== 0) {
        const bracket = new THREE.Mesh(lanternBracketGeo, ironMat);
        bracket.position.set(bracketDirX * 0.08, -0.02, 0);
        lantern.add(bracket);
      }
      return lantern;
    };

    const buildDraftHorse = (coatMat: THREE.Material, xOff: number): DraftHorseRig => {
      const root = new THREE.Group();
      root.position.set(xOff, 0, 3.85);

      const body = new THREE.Mesh(horseBodyGeo, coatMat);
      body.position.set(0, 1.32, 0);
      body.scale.set(0.95, 1.05, 1.0);
      body.castShadow = true;
      root.add(body);

      const collar = new THREE.Mesh(horseCollarGeo, leatherMat);
      collar.position.set(0, 1.34, 0.62);
      collar.rotation.x = 0.22;
      root.add(collar);

      const neckHead = new THREE.Group();
      neckHead.position.set(0, 1.48, 0.64);
      const neck = new THREE.Mesh(horseNeckGeo, coatMat);
      neck.position.set(0, 0.3, 0.18);
      neck.rotation.x = 0.55;
      const head = new THREE.Mesh(horseHeadGeo, coatMat);
      head.position.set(0, 0.52, 0.52);
      head.rotation.x = 0.45;
      const mane = new THREE.Mesh(horseManeGeo, leatherMat);
      mane.position.set(0, 0.38, 0.05);
      mane.rotation.x = 0.55;
      neckHead.add(neck, head, mane);
      root.add(neckHead);

      const tail = new THREE.Group();
      tail.position.set(0, 1.44, -0.7);
      const tailMesh = new THREE.Mesh(horseTailGeo, leatherMat);
      tailMesh.position.set(0, -0.36, -0.12);
      tailMesh.rotation.x = -0.3;
      tail.add(tailMesh);
      root.add(tail);

      const legCoords: [number, number][] = [
        [-0.19, 0.46],
        [0.19, 0.46],
        [-0.19, -0.46],
        [0.19, -0.46],
      ];
      const legs: THREE.Group[] = [];
      for (const [lx, lz] of legCoords) {
        const pivot = new THREE.Group();
        pivot.position.set(lx, 1.0, lz);
        const legMesh = new THREE.Mesh(horseLegGeo, coatMat);
        legMesh.position.y = -0.46;
        const hoof = new THREE.Mesh(horseHoofGeo, leatherMat);
        hoof.position.y = -0.94;
        pivot.add(legMesh, hoof);
        root.add(pivot);
        legs.push(pivot);
      }
      return { root, neckHead, tail, legs };
    };

    // Build smooth road curves from the 3 primary frontier road networks!
    const makeCurve = (pts: [number, number][]) =>
      new THREE.CatmullRomCurve3(
        pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
        false,
        'catmullrom',
        0.35
      );
    const mainCurve = makeCurve(TRAIL_POINTS);
    const spurCurve = makeCurve(SPUR_TRAIL_POINTS);
    const southCurve = makeCurve(SOUTH_TRAIL_POINTS);

    // Project frontier town, depot & lumberyard stop landmarks onto each curve (keeping clear of bridges!)
    const buildCurveStops = (
      curve: THREE.CatmullRomCurve3,
      curveLen: number,
      landmarks: { x: number; z: number; minDuration: number; maxDuration: number; label: string }[]
    ): WagonStopZone[] => {
      const result: WagonStopZone[] = [];
      const samples = 240;
      const samplePt = new THREE.Vector3();
      for (let li = 0; li < landmarks.length; li++) {
        const lm = landmarks[li];
        let bestDistSq = Infinity;
        let bestU = 0.5;
        for (let s = 0; s <= samples; s++) {
          const u = 0.02 + (s / samples) * 0.96;
          curve.getPointAt(u, samplePt);
          const dx = samplePt.x - lm.x;
          const dz = samplePt.z - lm.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestU = u;
          }
        }
        const dist = THREE.MathUtils.clamp(bestU * curveLen, 42, curveLen - 42);
        curve.getPointAt(dist / curveLen, samplePt);
        // Never park directly on top of a timber river bridge deck
        if (bridgeDeckHeightAt(samplePt.x, samplePt.z) !== null) continue;
        result.push({
          dist,
          minDuration: lm.minDuration,
          maxDuration: lm.maxDuration,
          label: lm.label,
        });
      }
      return result;
    };

    const mainLen = mainCurve.getLength();
    const spurLen = spurCurve.getLength();
    const southLen = southCurve.getLength();

    const mainStops = buildCurveStops(mainCurve, mainLen, [
      { x: -1325, z: 1060, minDuration: 6.5, maxDuration: 9.5, label: 'Cinder Ridge Camp' },
      { x: -550, z: 515, minDuration: 6.0, maxDuration: 8.5, label: 'Hollow Creek Approach' },
      { x: 115, z: -35, minDuration: 7.5, maxDuration: 11.5, label: 'Drybone Gulch Main Street' },
      { x: 980, z: -800, minDuration: 6.5, maxDuration: 9.5, label: 'Redrock Canyon Waystation' },
      { x: 1535, z: -1342, minDuration: 8.0, maxDuration: 12.0, label: 'Ironwood Rail Depot South Plaza' },
    ]);

    const spurStops = buildCurveStops(spurCurve, spurLen, [
      { x: -955, z: 665, minDuration: 6.0, maxDuration: 8.5, label: 'Timberwolf Trailhead' },
      { x: -1060, z: -750, minDuration: 8.5, maxDuration: 12.0, label: 'Copper Wells Lumberyard' },
      { x: 40, z: -165, minDuration: 7.0, maxDuration: 10.5, label: 'Drybone North Freight Yard' },
    ]);

    const southStops = buildCurveStops(southCurve, southLen, [
      { x: 175, z: 25, minDuration: 7.0, maxDuration: 10.5, label: 'Drybone South Market' },
      { x: 1100, z: 950, minDuration: 8.0, maxDuration: 12.0, label: 'Silver Spur Grand Mercado' },
      { x: -365, z: 575, minDuration: 6.0, maxDuration: 9.0, label: 'Hollow Creek South Bank' },
    ]);

    const routeSpecs: {
      curve: THREE.CatmullRomCurve3;
      curveLen: number;
      stops: WagonStopZone[];
      startFrac: number;
      dir: 1 | -1;
      variant: WagonVariant;
      speed: number;
    }[] = [
      { curve: mainCurve, curveLen: mainLen, stops: mainStops, startFrac: 0.24, dir: 1, variant: 'covered', speed: 5.4 },
      { curve: mainCurve, curveLen: mainLen, stops: mainStops, startFrac: 0.52, dir: -1, variant: 'stagecoach', speed: 6.4 },
      { curve: mainCurve, curveLen: mainLen, stops: mainStops, startFrac: 0.78, dir: 1, variant: 'supply', speed: 5.0 },
      { curve: spurCurve, curveLen: spurLen, stops: spurStops, startFrac: 0.22, dir: 1, variant: 'supply', speed: 5.1 },
      { curve: spurCurve, curveLen: spurLen, stops: spurStops, startFrac: 0.72, dir: -1, variant: 'covered', speed: 5.3 },
      { curve: southCurve, curveLen: southLen, stops: southStops, startFrac: 0.28, dir: 1, variant: 'stagecoach', speed: 6.2 },
      { curve: southCurve, curveLen: southLen, stops: southStops, startFrac: 0.74, dir: -1, variant: 'covered', speed: 5.2 },
    ];

    for (let wi = 0; wi < routeSpecs.length; wi++) {
      const spec = routeSpecs[wi];
      const grp = new THREE.Group();

      // Chassis, axles, tongue & traces
      const bedW = 1.92;
      const bedL = 3.85;
      const bed = new THREE.Mesh(new THREE.BoxGeometry(bedW, 0.24, bedL), darkWoodMat);
      bed.position.set(0, 1.05, 0);
      bed.castShadow = true;
      bed.receiveShadow = true;
      grp.add(bed);

      // Front & rear wooden axles
      for (const [az, ay] of [
        [1.32, 0.58],
        [-1.32, 0.74],
      ]) {
        const axle = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.14, 0.14), darkWoodMat);
        axle.position.set(0, ay, az);
        grp.add(axle);
      }

      // Wagon tongue & wooden singletree yoke linking the two draft horses!
      const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 3.6), darkWoodMat);
      tongue.position.set(0, 0.92, 3.45);
      const yoke = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.1, 0.12), darkWoodMat);
      yoke.position.set(0, 0.96, 2.25);
      grp.add(tongue, yoke);

      // Leather harness traces & animated reins from driver's hands to both horses
      const reins: THREE.Mesh[] = [];
      for (const side of [-0.78, 0.78]) {
        const traceL = new THREE.Mesh(traceGeo, leatherMat);
        traceL.position.set(side - 0.22, 1.15, 3.3);
        const traceR = new THREE.Mesh(traceGeo, leatherMat);
        traceR.position.set(side + 0.22, 1.15, 3.3);
        const rein = new THREE.Mesh(reinGeo, leatherMat);
        rein.position.set(side * 0.6, 1.98, 2.75);
        rein.rotation.x = 0.2;
        grp.add(traceL, traceR, rein);
        reins.push(rein);
      }

      // Variant superstructure (Covered Prairie Schooner / Timber Supply Wagon / Stagecoach!)
      if (spec.variant === 'stagecoach') {
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.88, 1.72, 2.55), coachMat);
        cabin.position.set(0, 2.02, -0.35);
        cabin.castShadow = true;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.16, 2.75), darkWoodMat);
        roof.position.set(0, 2.94, -0.35);
        const luggage = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.52, 0.95), crateMat);
        luggage.position.set(0, 3.26, -0.75);
        grp.add(cabin, roof, luggage);
        for (const side of [-1, 1]) {
          const win = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.68), this.coachWindowMat);
          win.rotation.y = side * (Math.PI / 2);
          win.position.set(side * 0.96, 2.2, -0.35);
          grp.add(win);
        }
      } else {
        // Wooden sideboards & tailgate
        for (const side of [-1, 1]) {
          const board = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.85, bedL), woodMat);
          board.position.set(side * (bedW * 0.5 - 0.06), 1.56, 0);
          board.castShadow = true;
          grp.add(board);
        }
        const tailBoard = new THREE.Mesh(new THREE.BoxGeometry(bedW, 0.85, 0.12), woodMat);
        tailBoard.position.set(0, 1.56, -bedL * 0.5 + 0.06);
        grp.add(tailBoard);

        if (spec.variant === 'covered') {
          // Iconic arched white canvas Prairie Schooner wagon canopy!
          const canopy = new THREE.Mesh(
            new THREE.CylinderGeometry(1.04, 1.04, 3.25, 14, 1, true, -Math.PI * 0.5, Math.PI),
            canvasMat
          );
          canopy.rotation.z = Math.PI / 2;
          canopy.rotation.y = Math.PI / 2;
          canopy.position.set(0, 1.98, -0.3);
          canopy.castShadow = true;
          grp.add(canopy);
        } else {
          // Timber & freight supply cargo (fresh cut pine logs + wooden supply crates!)
          const cargoLogGeo = new THREE.CylinderGeometry(0.2, 0.22, 2.8, 8);
          cargoLogGeo.rotateX(Math.PI / 2);
          for (let li = 0; li < 6; li++) {
            const r = li < 4 ? 0 : 1;
            const c = r === 0 ? li - 1.5 : li - 4.5;
            const m = new THREE.Mesh(cargoLogGeo, darkWoodMat);
            m.position.set(c * 0.42, 1.42 + r * 0.36, -0.45);
            grp.add(m);
          }
          const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.68, 0.72), crateMat);
          c1.position.set(-0.42, 1.52, -1.35);
          const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.58, 0.64), crateMat);
          c2.position.set(0.42, 1.48, -1.32);
          grp.add(c1, c2);
        }
      }

      // Driver's elevated front buckboard seat + twin front-side brass coach lanterns + rear marker lantern
      const seatBench = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.14, 0.56), darkWoodMat);
      seatBench.position.set(0, 1.72, 1.42);
      grp.add(seatBench);
      for (const side of [-1, 1]) {
        grp.add(buildCoachLantern(side * 1.04, 2.04, 1.56, -side));
      }
      // Subtle rear lantern mounted on tailgate/cabin back for night & storm visibility
      grp.add(buildCoachLantern(-0.76, 1.96, -1.98, 0));

      // Seated NPC Teamster Driver with articulated head & arms holding the reins!
      const driverCoat = driverCoats[wi % driverCoats.length];
      const driverTorso = new THREE.Group();
      driverTorso.position.set(-0.28, 2.08, 1.44);
      const torsoMesh = new THREE.Mesh(driverTorsoGeo, driverCoat);
      driverTorso.add(torsoMesh);

      const driverHead = new THREE.Group();
      driverHead.position.set(0, 0.38, 0);
      const headMesh = new THREE.Mesh(driverHeadGeo, skinMat);
      headMesh.position.set(0, 0.04, 0);
      const brim = new THREE.Mesh(brimGeo, hatMat);
      brim.position.set(0, 0.14, 0);
      const crown = new THREE.Mesh(crownGeo, hatMat);
      crown.position.set(0, 0.14, 0);
      driverHead.add(headMesh, brim, crown);
      driverTorso.add(driverHead);

      const driverArms: THREE.Group[] = [];
      for (const sx of [-0.25, 0.25]) {
        const armPivot = new THREE.Group();
        armPivot.position.set(sx, 0.16, 0.08);
        const arm = new THREE.Mesh(driverArmGeo, driverCoat);
        arm.position.set(0, -0.11, 0.16);
        arm.rotation.x = Math.PI * 0.36;
        armPivot.add(arm);
        driverTorso.add(armPivot);
        driverArms.push(armPivot);
      }
      grp.add(driverTorso);

      // Four Spinning Spoked Iron-Rimmed Wagon Wheels!
      const frontWheels: THREE.Object3D[] = [];
      const rearWheels: THREE.Object3D[] = [];
      for (const side of [-1, 1]) {
        const fw = buildHighPolySpokedWheel(0.58, 0.05, 10, darkWoodMat, ironMat, brassMat);
        fw.rotation.y = Math.PI / 2;
        fw.position.set(side * 1.06, 0.58, 1.32);
        grp.add(fw);
        frontWheels.push(fw);

        const rw = buildHighPolySpokedWheel(0.74, 0.055, 12, darkWoodMat, ironMat, brassMat);
        rw.rotation.y = Math.PI / 2;
        rw.position.set(side * 1.06, 0.74, -1.32);
        grp.add(rw);
        rearWheels.push(rw);
      }

      // Pair of Harnessed Draft Horses pulling the wagon!
      const coatA = horseCoats[wi % horseCoats.length];
      const coatB = horseCoats[(wi + 1) % horseCoats.length];
      const horseL = buildDraftHorse(coatA, -0.78);
      const horseR = buildDraftHorse(coatB, 0.78);
      grp.add(horseL.root, horseR.root);

      const startDist = spec.startFrac * spec.curveLen;
      // Avoid immediately triggering a stop if a wagon spawns right on top of one
      let initialLastStop = -1;
      for (let si = 0; si < spec.stops.length; si++) {
        if (Math.abs(spec.stops[si].dist - startDist) < 32) {
          initialLastStop = si;
          break;
        }
      }

      this.group.add(grp);
      this.wagonPositions.push({ x: 0, z: 0 });
      this.wagons.push({
        id: `wagon_${wi}`,
        variant: spec.variant,
        curve: spec.curve,
        curveLen: spec.curveLen,
        stops: spec.stops,
        initialDist: startDist,
        initialDirection: spec.dir,
        initialSpeed: spec.speed,
        initialLastStopIdx: initialLastStop,
        initialStopCount: wi,
        initialGaitPhase: wi * 1.3,
        initialIdlePhase: wi * 2.1,
        dist: startDist,
        direction: spec.dir,
        maxSpeed: spec.speed,
        currentSpeed: spec.speed,
        prevSpeed: spec.speed,
        wheelAngleFront: 0,
        wheelAngleRear: 0,
        gaitPhase: wi * 1.3,
        idlePhase: wi * 2.1,
        stopTimer: 0,
        lastStopIdx: initialLastStop,
        stopCount: wi,
        group: grp,
        frontWheels,
        rearWheels,
        horses: [horseL, horseR],
        driverTorso,
        driverHead,
        driverArms,
        reins,
        worldPos: new THREE.Vector3(),
        smoothedY: 0,
        heading: 0,
        pitch: 0,
        roll: 0,
        smoothedTurnRate: 0,
        laneOffset: 1.9,
        driverHeadYaw: 0,
        driverHeadPitch: 0,
        driverTorsoPitch: 0,
        driverTorsoRoll: 0,
        fwdX: 0,
        fwdZ: 1,
        initialized: false,
        accumDt: 0,
        simTier: 0,
        poseStale: false,
      });
    }

    scene.add(this.group);
    // Snap initial poses cleanly onto roads & bridges
    this.update(0.016, new THREE.Vector3(9999, 0, 9999));
  }

  /**
   * Zero-allocation live world XZ positions for all roaming wagons (updated in-place each frame).
   */
  getWagonPositions(): readonly { x: number; z: number }[] {
    return this.wagonPositions;
  }

  exportWagonState(): WagonSaveSnapshot[] {
    return this.wagons.map((w) => ({
      id: w.id,
      dist: w.dist,
      direction: w.direction,
      currentSpeed: w.currentSpeed,
      stopTimer: w.stopTimer,
    }));
  }

  restoreWagonState(snaps?: WagonSaveSnapshot[] | null): void {
    const hasSnaps = Array.isArray(snaps) && snaps.length > 0;
    const byId = hasSnaps ? new Map<string, WagonSaveSnapshot>() : null;
    if (byId && snaps) {
      for (let i = 0; i < snaps.length; i++) {
        const s = snaps[i];
        if (s && typeof s.id === 'string') {
          byId.set(s.id, s);
        }
      }
    }

    for (let i = 0; i < this.wagons.length; i++) {
      const w = this.wagons[i];
      const snap = byId ? byId.get(w.id) : undefined;
      if (snap) {
        const minDist = 25;
        const maxDist = Math.max(minDist, w.curveLen - 25);
        w.dist = Number.isFinite(snap.dist)
          ? THREE.MathUtils.clamp(snap.dist, minDist, maxDist)
          : w.initialDist;
        w.direction = snap.direction === -1 ? -1 : 1;
        w.currentSpeed = Number.isFinite(snap.currentSpeed)
          ? THREE.MathUtils.clamp(snap.currentSpeed, 0, w.maxSpeed)
          : w.initialSpeed;
        w.prevSpeed = w.currentSpeed;
        w.stopTimer =
          typeof snap.stopTimer === 'number' && Number.isFinite(snap.stopTimer)
            ? THREE.MathUtils.clamp(snap.stopTimer, 0, 30)
            : 0;
        // Avoid immediately re-triggering a delivery stop if restored right next to one after departing
        w.lastStopIdx = -1;
        for (let si = 0; si < w.stops.length; si++) {
          if (Math.abs(w.stops[si].dist - w.dist) < 32) {
            w.lastStopIdx = si;
            break;
          }
        }
      } else {
        w.dist = w.initialDist;
        w.direction = w.initialDirection;
        w.currentSpeed = w.initialSpeed;
        w.prevSpeed = w.initialSpeed;
        w.stopTimer = 0;
        w.lastStopIdx = w.initialLastStopIdx;
        w.stopCount = w.initialStopCount;
        w.wheelAngleFront = 0;
        w.wheelAngleRear = 0;
        w.gaitPhase = w.initialGaitPhase;
        w.idlePhase = w.initialIdlePhase;
      }

      w.smoothedTurnRate = 0;
      w.laneOffset = 1.9;
      w.driverHeadYaw = 0;
      w.driverHeadPitch = 0;
      w.driverTorsoPitch = 0;
      w.driverTorsoRoll = 0;
      w.initialized = false;
      w.accumDt = 0;
      w.simTier = 0;
      w.poseStale = false;
    }

    // Snap every wagon's 3D world position, heading, ground height & pose immediately on frame 0
    this.update(0, this.restoreSentinelPos);
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    trainPositions?: { x: number; z: number }[],
    worldCtx?: WagonWorldContext
  ) {
    const safeDt = dt > 0 ? (dt > 0.1 ? 0.1 : dt) : 0;
    const dayTimeHours = worldCtx ? worldCtx.dayTimeHours : 11;
    const weather: WeatherType = worldCtx ? worldCtx.weather : 'clear';
    const isStorm = weather === 'rain' || weather === 'dust';
    const isNightOrDusk = dayTimeHours < 6.5 || dayTimeHours > 18.2;
    const lanternsLit = isNightOrDusk || isStorm;

    this.elapsedTime += safeDt;
    if (safeDt > 0) {
      this.simFrame = (this.simFrame + 1) & 0x3fffffff;
    }

    // Update shared coach lanterns & stagecoach cabin windows (O(1), zero allocations!)
    const targetGlow = lanternsLit ? 1 : 0;
    this.lanternGlowFactor =
      safeDt > 0 ? THREE.MathUtils.damp(this.lanternGlowFactor, targetGlow, 3.2, safeDt) : targetGlow;
    const flicker =
      lanternsLit
        ? Math.sin(this.elapsedTime * 9.3) * 0.08 + Math.sin(this.elapsedTime * 15.7) * 0.04
        : 0;
    const peakLanternIntensity = isNightOrDusk ? 2.45 : 1.75;
    this.lanternGlassMat.color.lerpColors(
      this.lanternColorDim,
      this.lanternColorLit,
      this.lanternGlowFactor
    );
    this.lanternGlassMat.emissiveIntensity =
      0.05 + this.lanternGlowFactor * (peakLanternIntensity + flicker);

    this.coachWindowMat.color.lerpColors(
      this.coachWinColorDim,
      this.coachWinColorLit,
      this.lanternGlowFactor
    );
    this.coachWindowMat.emissiveIntensity =
      0.04 + this.lanternGlowFactor * (isNightOrDusk ? 1.35 : 0.85);

    // Storm caution: ~75% max speed and gentler acceleration during rain or dust storms
    const weatherSpeedMult = isStorm ? 0.75 : 1.0;
    const accelDamp = isStorm ? 1.45 : 2.35;
    const brakeDamp = isStorm ? 4.4 : 5.4;

    const wagonCount = this.wagons.length;

    for (let i = 0; i < wagonCount; i++) {
      const w = this.wagons[i];
      if (safeDt <= 0 && w.initialized) {
        continue;
      }

      const maxEffSpeed = w.maxSpeed * weatherSpeedMult;
      const dxP = playerPos.x - w.worldPos.x;
      const dzP = playerPos.z - w.worldPos.z;
      const distPSq = dxP * dxP + dzP * dzP;

      // RAGE-style 3-tier distance simulation:
      // Tier 0 (<= 115m): full 60 Hz articulated simulation & 4-point wheel-track terrain pitch/banking
      // Tier 1 (115..290m): staggered every-2nd-frame simulation accumulating dt, skipping micro-animations
      // Tier 2 (> 290m): ~3 Hz lightweight virtual route progression accumulating dt
      const forceFullSnap = !w.initialized || safeDt <= 0;
      const tier: 0 | 1 | 2 = forceFullSnap
        ? 0
        : distPSq <= WAGON_TIER0_DIST_SQ
        ? 0
        : distPSq <= WAGON_TIER1_DIST_SQ
        ? 1
        : 2;

      let stepDt = safeDt;
      if (!forceFullSnap) {
        w.accumDt += safeDt;
        if (tier === 2) {
          // Virtual Route Mode (~3 Hz): skip frames until interval elapses
          if (w.accumDt < WAGON_TIER2_INTERVAL) {
            continue;
          }
          stepDt = w.accumDt > 0.6 ? 0.6 : w.accumDt;
          w.accumDt = 0;
          w.simTier = 2;

          // Lightweight virtual schedule progression: stops, speed, dist, spline worldPos
          let vSpeedCap = maxEffSpeed;
          if (w.stopTimer > 0) {
            w.stopTimer -= stepDt;
            if (w.stopTimer <= 0) {
              w.stopTimer = 0;
            } else {
              vSpeedCap = 0;
            }
          } else {
            if (w.lastStopIdx >= 0 && w.lastStopIdx < w.stops.length) {
              if (Math.abs(w.dist - w.stops[w.lastStopIdx].dist) > 48) {
                w.lastStopIdx = -1;
              }
            }
            for (let si = 0; si < w.stops.length; si++) {
              if (si === w.lastStopIdx) continue;
              const stop = w.stops[si];
              const aheadDist = (stop.dist - w.dist) * w.direction;
              if (aheadDist > -1.5 && aheadDist < 26.0) {
                if (aheadDist <= 1.2 + w.currentSpeed * stepDt * 0.5) {
                  const r = deterministicUnit(i * 31.7 + si * 13.3 + w.stopCount * 7.1);
                  w.stopTimer = stop.minDuration + r * (stop.maxDuration - stop.minDuration);
                  w.lastStopIdx = si;
                  w.stopCount++;
                  vSpeedCap = 0;
                } else {
                  const approachFrac = THREE.MathUtils.clamp((aheadDist - 0.9) / 25.1, 0, 1);
                  const approachCap = maxEffSpeed * (0.14 + 0.86 * Math.sqrt(approachFrac));
                  if (approachCap < vSpeedCap) vSpeedCap = approachCap;
                }
                break;
              }
            }
          }

          w.prevSpeed = w.currentSpeed;
          const vDamp = vSpeedCap < w.currentSpeed ? 3.2 : accelDamp;
          w.currentSpeed = THREE.MathUtils.damp(w.currentSpeed, vSpeedCap, vDamp, stepDt);
          if (vSpeedCap === 0 && w.currentSpeed < 0.03) {
            w.currentSpeed = 0;
          }

          w.dist += w.direction * w.currentSpeed * stepDt;
          if (w.dist >= w.curveLen - 25) {
            w.dist = w.curveLen - 25;
            w.direction = -1;
            w.lastStopIdx = -1;
          } else if (w.dist <= 25) {
            w.dist = 25;
            w.direction = 1;
            w.lastStopIdx = -1;
          }

          const vu = THREE.MathUtils.clamp(w.dist / w.curveLen, 0.001, 0.999);
          const vuAhead = THREE.MathUtils.clamp(
            (w.dist + w.direction * 4.5) / w.curveLen,
            0.001,
            0.999
          );
          w.curve.getPointAt(vu, this.tmpPos);
          w.curve.getPointAt(vuAhead, this.tmpAhead);
          this.tmpTan.subVectors(this.tmpAhead, this.tmpPos);
          const vLen = Math.hypot(this.tmpTan.x, this.tmpTan.z) || 1;
          w.fwdX = this.tmpTan.x / vLen;
          w.fwdZ = this.tmpTan.z / vLen;
          this.tmpRight.set(-w.fwdZ, 0, w.fwdX);
          const vwx = this.tmpPos.x + this.tmpRight.x * 1.9;
          const vwz = this.tmpPos.z + this.tmpRight.z * 1.9;
          const vYaw = Math.atan2(w.fwdX, w.fwdZ);

          w.laneOffset = 1.9;
          w.heading = vYaw;
          w.smoothedTurnRate = 0;
          w.worldPos.x = vwx;
          w.worldPos.z = vwz;
          const vPosOut = this.wagonPositions[i];
          vPosOut.x = vwx;
          vPosOut.z = vwz;

          w.idlePhase += stepDt;
          if (w.currentSpeed > 0.06) {
            w.wheelAngleFront += (w.currentSpeed * stepDt) / 0.58;
            w.wheelAngleRear += (w.currentSpeed * stepDt) / 0.74;
            w.gaitPhase += stepDt * (2.4 + w.currentSpeed * 1.05);
          }

          // If visible at long range (e.g. Photo Mode / high draw distance), keep coarse mesh synced
          if (w.group.visible) {
            const vGroundY = groundHeightAt(vwx, vwz);
            w.smoothedY = vGroundY;
            w.worldPos.y = vGroundY;
            w.group.position.set(vwx, vGroundY, vwz);
            w.group.rotation.order = 'YXZ';
            w.group.rotation.set(0, vYaw, 0);
          }
          w.poseStale = true;
          continue;
        } else if (tier === 1) {
          // Mid-range Tier 1: update every 2nd frame (staggered), or immediately if waking from Tier 2
          if (!w.poseStale && ((this.simFrame + i) & 1) !== 0) {
            continue;
          }
          stepDt = w.accumDt > 0.25 ? 0.25 : w.accumDt;
          w.accumDt = 0;
        } else {
          // Near Tier 0: full 60 Hz update every frame
          stepDt = w.accumDt > 0.25 ? 0.25 : w.accumDt;
          w.accumDt = 0;
        }
      } else {
        w.accumDt = 0;
      }

      const snapPoseNow = forceFullSnap || w.poseStale;
      w.simTier = tier;
      w.poseStale = false;

      const curRightX = -w.fwdZ;
      const curRightZ = w.fwdX;

      // 1. Check player & train yielding
      let blocked = false;
      if (w.initialized && tier === 0 && distPSq < 14.0 * 14.0) {
        const aheadDot = dxP * w.fwdX + dzP * w.fwdZ;
        const latP = Math.abs(dxP * curRightX + dzP * curRightZ);
        if (
          (aheadDot > -1.2 && aheadDot < 13.0 && latP < 4.0) ||
          (aheadDot > 0.4 && aheadDot < 8.5 && latP < 5.2)
        ) {
          blocked = true;
        }
      }
      if (!blocked && w.initialized && trainPositions) {
        // Measure clearance from the lead draft horses (+3.5m forward) so teams halt well before rails
        const noseX = w.worldPos.x + w.fwdX * 3.5;
        const noseZ = w.worldPos.z + w.fwdZ * 3.5;
        for (let ti = 0; ti < trainPositions.length; ti++) {
          const tp = trainPositions[ti];
          const dtx = tp.x - noseX;
          const dtz = tp.z - noseZ;
          if (dtx * dtx + dtz * dtz < 34 * 34) {
            blocked = true;
            break;
          }
        }
      }

      // 2. Wagon-to-wagon spacing, intersection yielding & oncoming lane clearance
      let speedCap = blocked ? 0 : maxEffSpeed;
      let targetLaneOffset = 1.9;
      if (!blocked && w.initialized) {
        for (let j = 0; j < wagonCount; j++) {
          if (j === i) continue;
          const o = this.wagons[j];
          if (!o.initialized) continue;

          const dxO = o.worldPos.x - w.worldPos.x;
          const dzO = o.worldPos.z - w.worldPos.z;
          const distOSq = dxO * dxO + dzO * dzO;
          if (distOSq > 26 * 26) continue;

          const localFwd = dxO * w.fwdX + dzO * w.fwdZ;
          const localLat = dxO * curRightX + dzO * curRightZ;
          const absLat = Math.abs(localLat);
          const headingDot = w.fwdX * o.fwdX + w.fwdZ * o.fwdZ;

          if (headingDot > 0.55) {
            // Same direction: maintain clean following spacing behind slower/stopped wagons
            if (localFwd > 0.2 && localFwd < 24.0 && absLat < 3.5) {
              if (localFwd < 12.8) {
                speedCap = 0;
                blocked = true;
                break;
              } else {
                const gapFrac = (localFwd - 12.8) / 11.2;
                let followCap = maxEffSpeed * (0.15 + 0.85 * gapFrac);
                if (localFwd < 18.0 && o.currentSpeed < followCap) {
                  followCap = o.currentSpeed * 0.94;
                }
                if (followCap < speedCap) speedCap = followCap;
              }
            }
          } else if (headingDot < -0.55) {
            // Oncoming: gently nudge further right if laterally close on tight curves/turnarounds
            if (localFwd > -2.0 && localFwd < 15.0 && absLat < 3.2) {
              targetLaneOffset = 2.65;
              if (absLat < 2.2 && localFwd > 0.5 && localFwd < 10.5 && i > j) {
                speedCap = Math.min(speedCap, maxEffSpeed * 0.25);
              }
            }
          } else {
            // Crossing / merging intersection: yield safely with deterministic tie-breaker (no deadlock)
            if (localFwd > 0.0 && localFwd < 18.5 && absLat < 7.8) {
              const oSeesW = -dxO * o.fwdX - dzO * o.fwdZ;
              const oAlreadyCrossing = absLat < 4.2 && localFwd > 2.5;
              const mutual = oSeesW > 0.0 && oSeesW < 18.5;
              if (oAlreadyCrossing || !mutual || i > j) {
                if (localFwd < 11.5) {
                  speedCap = 0;
                  blocked = true;
                  break;
                } else {
                  const yieldCap = maxEffSpeed * ((localFwd - 11.5) / 7.0);
                  if (yieldCap < speedCap) speedCap = yieldCap;
                }
              }
            }
          }
        }
      }

      // 3. Periodic frontier town, depot & Copper Wells Lumberyard delivery stops (~6-12s)
      let atDeliveryStop = false;
      if (w.stopTimer > 0) {
        w.stopTimer -= stepDt;
        if (w.stopTimer <= 0) {
          w.stopTimer = 0;
        } else {
          atDeliveryStop = true;
          speedCap = 0;
        }
      } else {
        // Clear lastStopIdx once wagon has traveled well past the previous stop
        if (w.lastStopIdx >= 0 && w.lastStopIdx < w.stops.length) {
          if (Math.abs(w.dist - w.stops[w.lastStopIdx].dist) > 48) {
            w.lastStopIdx = -1;
          }
        }
        // Check upcoming stop along current travel direction
        for (let si = 0; si < w.stops.length; si++) {
          if (si === w.lastStopIdx) continue;
          const stop = w.stops[si];
          const aheadDist = (stop.dist - w.dist) * w.direction;
          if (aheadDist > -1.5 && aheadDist < 26.0) {
            if (stepDt > 0 && aheadDist <= 1.2) {
              const r = deterministicUnit(i * 31.7 + si * 13.3 + w.stopCount * 7.1);
              w.stopTimer = stop.minDuration + r * (stop.maxDuration - stop.minDuration);
              w.lastStopIdx = si;
              w.stopCount++;
              atDeliveryStop = true;
              speedCap = 0;
            } else {
              const approachFrac = THREE.MathUtils.clamp((aheadDist - 0.9) / 25.1, 0, 1);
              const approachCap = maxEffSpeed * (0.14 + 0.86 * Math.sqrt(approachFrac));
              if (approachCap < speedCap) speedCap = approachCap;
            }
            break;
          }
        }
      }

      // Smooth acceleration & braking (preserve exact restored speed during dt === 0 frame-0 snap)
      w.prevSpeed = w.currentSpeed;
      if (stepDt > 0) {
        const isBraking = speedCap < w.currentSpeed;
        const dampRate = isBraking ? (blocked ? brakeDamp : 3.2) : accelDamp;
        w.currentSpeed = THREE.MathUtils.damp(w.currentSpeed, speedCap, dampRate, stepDt);
        if (speedCap === 0 && w.currentSpeed < 0.03) {
          w.currentSpeed = 0;
        }
      }

      w.dist += w.direction * w.currentSpeed * stepDt;

      // Smoothly turn around near either end of the frontier road
      let flippedDir = false;
      if (w.dist >= w.curveLen - 25) {
        w.dist = w.curveLen - 25;
        w.direction = -1;
        w.lastStopIdx = -1;
        flippedDir = true;
      } else if (w.dist <= 25) {
        w.dist = 25;
        w.direction = 1;
        w.lastStopIdx = -1;
        flippedDir = true;
      }

      // Sample curve position & forward tangent
      const u = THREE.MathUtils.clamp(w.dist / w.curveLen, 0.001, 0.999);
      const uAhead = THREE.MathUtils.clamp(
        (w.dist + w.direction * 4.5) / w.curveLen,
        0.001,
        0.999
      );
      w.curve.getPointAt(u, this.tmpPos);
      w.curve.getPointAt(uAhead, this.tmpAhead);
      this.tmpTan.subVectors(this.tmpAhead, this.tmpPos);
      const len = Math.hypot(this.tmpTan.x, this.tmpTan.z) || 1;
      w.fwdX = this.tmpTan.x / len;
      w.fwdZ = this.tmpTan.z / len;

      // Smooth right-hand lane offset (+1.9m normal, up to +2.65m when giving oncoming space)
      w.laneOffset =
        !snapPoseNow && stepDt > 0
          ? THREE.MathUtils.damp(w.laneOffset, targetLaneOffset, 3.0, stepDt)
          : targetLaneOffset;
      this.tmpRight.set(-w.fwdZ, 0, w.fwdX);
      const wx = this.tmpPos.x + this.tmpRight.x * w.laneOffset;
      const wz = this.tmpPos.z + this.tmpRight.z * w.laneOffset;

      // Terrain sampling: full 5-point wheel-track pitch & cross-slope banking in Tier 0, fast 2-point pitch in Tier 1
      const refY = !snapPoseNow ? w.smoothedY + 1.2 : undefined;
      let targetY: number;
      let targetPitch: number;
      let terrainRoll = 0;

      if (tier === 0) {
        const centerY = groundHeightAt(wx, wz, refY);
        const frontY = groundHeightAt(wx + w.fwdX * 1.65, wz + w.fwdZ * 1.65, centerY + 1.2);
        const rearY = groundHeightAt(wx - w.fwdX * 1.65, wz - w.fwdZ * 1.65, centerY + 1.2);
        const axleMidY = (frontY + rearY) * 0.5;
        targetY = Math.max(axleMidY, centerY - 0.05);

        const rightTrackY = groundHeightAt(
          wx + this.tmpRight.x * 1.06,
          wz + this.tmpRight.z * 1.06,
          centerY + 1.2
        );
        const leftTrackY = groundHeightAt(
          wx - this.tmpRight.x * 1.06,
          wz - this.tmpRight.z * 1.06,
          centerY + 1.2
        );
        targetPitch = THREE.MathUtils.clamp(Math.atan2(frontY - rearY, 3.3), -0.36, 0.36);
        terrainRoll = THREE.MathUtils.clamp(Math.atan2(leftTrackY - rightTrackY, 2.12), -0.22, 0.22);
      } else {
        const frontY = groundHeightAt(wx + w.fwdX * 1.65, wz + w.fwdZ * 1.65, refY);
        const rearY = groundHeightAt(wx - w.fwdX * 1.65, wz - w.fwdZ * 1.65, frontY + 1.2);
        targetY = (frontY + rearY) * 0.5;
        targetPitch = THREE.MathUtils.clamp(Math.atan2(frontY - rearY, 3.3), -0.36, 0.36);
      }

      const yaw = Math.atan2(w.fwdX, w.fwdZ);

      // Compute smooth angular turn rate for corner banking & driver lean
      if (!snapPoseNow && stepDt > 1e-4 && !flippedDir) {
        const rawTurnRate = wrapAngle(yaw - w.heading) / stepDt;
        const clampedTurnRate = THREE.MathUtils.clamp(rawTurnRate, -1.6, 1.6);
        w.smoothedTurnRate = THREE.MathUtils.damp(w.smoothedTurnRate, clampedTurnRate, 5.0, stepDt);
      } else {
        w.smoothedTurnRate = 0;
      }

      const speedRatio = THREE.MathUtils.clamp(w.currentSpeed / 4.8, 0, 1);
      // Terrain cross-slope roll + subtle inward corner banking (positive Z lifts local +X / left)
      const cornerBank = THREE.MathUtils.clamp(-w.smoothedTurnRate * speedRatio * 0.055, -0.06, 0.06);
      const targetRoll = terrainRoll + cornerBank;

      if (snapPoseNow || stepDt <= 0) {
        w.smoothedY = targetY;
        w.pitch = targetPitch;
        w.roll = targetRoll;
        w.initialized = true;
      } else {
        w.smoothedY = THREE.MathUtils.damp(w.smoothedY, targetY, 12.0, stepDt);
        w.pitch = THREE.MathUtils.damp(w.pitch, targetPitch, 8.5, stepDt);
        w.roll = THREE.MathUtils.damp(w.roll, targetRoll, 7.5, stepDt);
      }

      w.worldPos.set(wx, w.smoothedY, wz);
      w.heading = yaw;
      w.group.position.set(wx, w.smoothedY, wz);
      w.group.rotation.order = 'YXZ';
      w.group.rotation.set(-w.pitch, yaw, w.roll);

      // Update pre-allocated position cache in-place for NPC awareness
      const posOut = this.wagonPositions[i];
      posOut.x = wx;
      posOut.z = wz;

      // 4. Animate wheels, draft horses, driver & reins (full detail in Tier 0; lightweight wheels + legs in Tier 1)
      const isMoving = w.currentSpeed > 0.06;
      w.idlePhase += stepDt;

      if (isMoving && stepDt > 0) {
        w.wheelAngleFront += (w.currentSpeed * stepDt) / 0.58;
        w.wheelAngleRear += (w.currentSpeed * stepDt) / 0.74;
        for (let f = 0; f < w.frontWheels.length; f++) {
          w.frontWheels[f].rotation.x = w.wheelAngleFront;
        }
        for (let r = 0; r < w.rearWheels.length; r++) {
          w.rearWheels[r].rotation.x = w.wheelAngleRear;
        }

        // Smooth speed-scaled draft horse trot
        w.gaitPhase += stepDt * (2.4 + w.currentSpeed * 1.05);
        const strideAmp = 0.14 + 0.3 * speedRatio;
        const horseTurnLook = tier === 0 ? THREE.MathUtils.clamp(w.smoothedTurnRate * 0.32, -0.26, 0.26) : 0;

        for (let hi = 0; hi < w.horses.length; hi++) {
          const h = w.horses[hi];
          const ph = w.gaitPhase + hi * 0.65;
          const s = Math.sin(ph) * strideAmp;
          h.legs[0].rotation.x = s;
          h.legs[1].rotation.x = -s;
          h.legs[2].rotation.x = -s * 0.92;
          h.legs[3].rotation.x = s * 0.92;

          if (tier === 0) {
            h.root.position.y = Math.abs(Math.sin(ph)) * 0.042 * speedRatio;
            h.neckHead.rotation.x = THREE.MathUtils.damp(
              h.neckHead.rotation.x,
              Math.sin(ph * 2) * (0.045 + 0.045 * speedRatio),
              10.0,
              stepDt
            );
            h.neckHead.rotation.y = THREE.MathUtils.damp(
              h.neckHead.rotation.y,
              horseTurnLook,
              6.0,
              stepDt
            );
            h.tail.rotation.z = Math.sin(ph * 0.85 + hi) * 0.12;
          }
        }
      } else {
        // Halted at delivery stop or yielding: settle legs (skip secondary head-bob/snort/tail micro-sway in Tier 1)
        for (let hi = 0; hi < w.horses.length; hi++) {
          const h = w.horses[hi];
          for (let li = 0; li < 4; li++) {
            h.legs[li].rotation.x =
              stepDt > 0 ? THREE.MathUtils.damp(h.legs[li].rotation.x, 0, 6.5, stepDt) : 0;
          }
          if (tier === 0) {
            h.root.position.y =
              stepDt > 0 ? THREE.MathUtils.damp(h.root.position.y, 0, 6.5, stepDt) : 0;

            const hp = w.idlePhase + hi * 2.3 + i * 1.1;
            let targetHeadX = Math.sin(hp * 1.05) * 0.075 + Math.sin(hp * 0.41) * 0.055;
            let targetHeadY = Math.sin(hp * 0.52) * 0.11;

            // Periodic brief snort / head shake every ~7 seconds
            const snortCycle = hp % 7.4;
            if (snortCycle < 0.72) {
              const snortEnv = Math.sin((snortCycle / 0.72) * Math.PI);
              targetHeadX += Math.sin(snortCycle * 22.0) * 0.13 * snortEnv;
              targetHeadY += Math.sin(snortCycle * 28.0) * 0.09 * snortEnv;
            }

            h.neckHead.rotation.x =
              stepDt > 0
                ? THREE.MathUtils.damp(h.neckHead.rotation.x, targetHeadX, 7.0, stepDt)
                : targetHeadX;
            h.neckHead.rotation.y =
              stepDt > 0
                ? THREE.MathUtils.damp(h.neckHead.rotation.y, targetHeadY, 6.0, stepDt)
                : targetHeadY;
            h.tail.rotation.z = Math.sin(hp * 1.7) * 0.16;
          }
        }
      }

      // Skip subtle cowboy driver head-look, torso sway & rein micro-bobbing in mid-range Tier 1
      if (tier !== 0) {
        continue;
      }

      // Seated cowboy driver: lean into turns, gentle inertia pitch, reins sway, and look toward Silas nearby
      const accel = stepDt > 1e-4 ? (w.currentSpeed - w.prevSpeed) / stepDt : 0;
      const trotSway = isMoving ? Math.sin(w.gaitPhase * 0.8) * (0.02 + 0.035 * speedRatio) : 0;
      // Local +X is left; negative rotation.z leans torso left into a positive-yaw left turn
      const turnLean = THREE.MathUtils.clamp(-w.smoothedTurnRate * speedRatio * 0.14, -0.14, 0.14);
      const targetTorsoRoll = trotSway + turnLean;
      const targetTorsoPitch = THREE.MathUtils.clamp(-accel * 0.03, -0.09, 0.09) + (isMoving ? 0.04 : 0);

      let targetHeadYaw = THREE.MathUtils.clamp(w.smoothedTurnRate * 0.42, -0.38, 0.38);
      let targetHeadPitch = 0;

      // Look toward Silas when the player rides nearby (< 24m)
      if (distPSq < 24 * 24) {
        const localPlayerFwd = dxP * w.fwdX + dzP * w.fwdZ;
        // Local +X is LEFT = (fwdZ, -fwdX); positive head Y rotation turns toward +X (left)
        const localPlayerLeft = dxP * w.fwdZ - dzP * w.fwdX;
        const playerAngle = Math.atan2(localPlayerLeft, localPlayerFwd);
        if (localPlayerFwd > -3.5 || distPSq < 13 * 13) {
          targetHeadYaw = THREE.MathUtils.clamp(playerAngle, -1.05, 1.05);
          // Subtle friendly tilt/nod toward Silas when passing close
          const heightDiff = playerPos.y - (w.smoothedY + 2.4);
          targetHeadPitch = THREE.MathUtils.clamp(-heightDiff * 0.06, -0.18, 0.18);
          if (distPSq < 11 * 11) {
            targetHeadPitch += 0.06;
          }
        }
      } else if (atDeliveryStop || !isMoving) {
        // Survey the frontier town, lumberyard, or passing road activity while halted
        targetHeadYaw =
          Math.sin(w.idlePhase * 0.55 + i) * 0.5 + Math.sin(w.idlePhase * 0.24 + i * 1.7) * 0.22;
        targetHeadPitch = Math.sin(w.idlePhase * 0.38 + i) * 0.05;
      }

      if (stepDt > 0) {
        w.driverTorsoRoll = THREE.MathUtils.damp(w.driverTorsoRoll, targetTorsoRoll, 6.0, stepDt);
        w.driverTorsoPitch = THREE.MathUtils.damp(w.driverTorsoPitch, targetTorsoPitch, 6.0, stepDt);
        w.driverHeadYaw = THREE.MathUtils.damp(w.driverHeadYaw, targetHeadYaw, 5.2, stepDt);
        w.driverHeadPitch = THREE.MathUtils.damp(w.driverHeadPitch, targetHeadPitch, 5.2, stepDt);
      } else {
        w.driverTorsoRoll = targetTorsoRoll;
        w.driverTorsoPitch = targetTorsoPitch;
        w.driverHeadYaw = targetHeadYaw;
        w.driverHeadPitch = targetHeadPitch;
      }

      w.driverTorso.rotation.z = w.driverTorsoRoll;
      w.driverTorso.rotation.x = w.driverTorsoPitch;
      w.driverHead.rotation.y = w.driverHeadYaw;
      w.driverHead.rotation.x = w.driverHeadPitch;

      // Gentle reins & driver-arm sway in sync with trotting stride
      const reinBob = isMoving ? Math.sin(w.gaitPhase * 1.6) * (0.03 + 0.055 * speedRatio) : 0;
      const reinSway = isMoving ? Math.sin(w.gaitPhase * 0.8) * 0.035 * speedRatio : 0;
      for (let ai = 0; ai < w.driverArms.length; ai++) {
        const arm = w.driverArms[ai];
        const phaseFlip = ai === 0 ? 1 : -1;
        arm.rotation.x = reinBob + phaseFlip * reinSway * 0.45;
      }
      for (let ri = 0; ri < w.reins.length; ri++) {
        const rein = w.reins[ri];
        const horseBob = w.horses[ri].neckHead.rotation.x * 0.35;
        rein.position.y = 1.98 + reinBob * 0.22 + horseBob * 0.14;
        rein.rotation.x = 0.2 + reinBob * 0.45 - horseBob * 0.35;
        rein.rotation.z = reinSway + turnLean * 0.35;
      }
    }
  }

  /**
   * Resolves soft physical push-out so player & horse never clip through roaming horse-drawn wagons!
   */
  resolveCollision(x: number, z: number, radius: number): { x: number; z: number; hit: boolean } {
    let outX = x;
    let outZ = z;
    let hit = false;
    for (let i = 0; i < this.wagons.length; i++) {
      const w = this.wagons[i];
      const dx = outX - w.worldPos.x;
      const dz = outZ - w.worldPos.z;
      if (dx * dx + dz * dz > 64) continue;
      // Transform into wagon local coordinates (fwd = +Z, right = +X)
      const rightX = -w.fwdZ;
      const rightZ = w.fwdX;
      const lx = dx * rightX + dz * rightZ;
      const lz = dx * w.fwdX + dz * w.fwdZ;
      // Covers wagon body (-2.1..+2.1) AND harnessed draft horses (+2.1..+5.1)!
      const minZ = -2.1 - radius;
      const maxZ = 5.0 + radius;
      const halfW = 1.28 + radius;
      if (Math.abs(lx) < halfW && lz > minZ && lz < maxZ) {
        const pushSide = lx >= 0 ? halfW - lx : -(halfW + lx);
        outX += rightX * pushSide;
        outZ += rightZ * pushSide;
        hit = true;
      }
    }
    return { x: outX, z: outZ, hit };
  }

  applyCameraCulling(
    isInView: (cx: number, cy: number, cz: number, radius: number, maxDist?: number) => boolean,
    enabled: boolean,
    maxDist = 420
  ) {
    for (let i = 0; i < this.wagons.length; i++) {
      const w = this.wagons[i];
      if (!enabled) {
        w.group.visible = true;
      } else {
        w.group.visible = isInView(w.worldPos.x, w.worldPos.y + 1.8, w.worldPos.z, 7.0, maxDist);
      }
    }
  }

  dispose(scene: THREE.Scene) {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    scene.remove(this.group);
  }
}
