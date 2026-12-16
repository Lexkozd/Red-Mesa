import * as THREE from 'three';
import { HORSE_BREEDS, type HorseBreedDef, type HorseBreedId } from './economy';
import {
  createLatheProfile,
  createSculptedEquineBarrel,
  createSculptedEquineCannon,
  createSculptedEquineEar,
  createSculptedEquineHead,
  createSculptedEquineHoof,
  createSculptedEquineNeck,
  createSculptedEquineUpperLeg,
  createTaperedHairStrand,
} from './highPolySculpt';
import {
  ColliderRegistry,
  WATER_LEVEL,
  groundHeightAt,
  groundSlopeAlongHeading,
  surfaceTypeAt,
  waterDepthAt,
  type SurfaceType,
} from './terrain';
import type { ProceduralTextureSet } from './textures';
import type { HorseGait } from './types';

export const BOND_THRESHOLDS = [0, 100, 250, 450, 999];

export interface HorseUpdateResult {
  hoofStrike: boolean;
  hoofSurface: SurfaceType;
  hoofIntensity: number;
  skidDust: boolean;
  landed: boolean;
}

interface LegRig {
  hip: THREE.Group;
  knee: THREE.Group;
  fetlock: THREE.Group;
}

const GAIT_ORDER: HorseGait[] = ['halt', 'walk', 'trot', 'canter', 'gallop'];

const GAIT_SPEEDS: Record<HorseGait, number> = {
  halt: 0,
  walk: 3.9,
  trot: 8.4,
  canter: 14.2,
  gallop: 21.8,
};

const GAIT_CADENCE: Record<HorseGait, number> = {
  halt: 0,
  walk: 0.95,
  trot: 1.55,
  canter: 2.05,
  gallop: 2.65,
};

const GAIT_OFFSETS_WALK: readonly [number, number, number, number] = [0, Math.PI, Math.PI * 0.5, Math.PI * 1.5];
const GAIT_OFFSETS_TROT: readonly [number, number, number, number] = [0, Math.PI, Math.PI, 0];
const GAIT_OFFSETS_CANTER: readonly [number, number, number, number] = [0, 0.75, Math.PI * 1.15, Math.PI * 1.65];
const GAIT_OFFSETS_GALLOP: readonly [number, number, number, number] = [0, 0.55, Math.PI, Math.PI + 0.55];
const SWIM_LEG_OFFSETS: readonly [number, number, number, number] = [0, Math.PI, Math.PI * 0.85, Math.PI * 1.85];

const HORSE_SWIM_DEPTH_THRESHOLD = 1.05;
const HORSE_WADE_DEPTH_THRESHOLD = 0.1;
const HORSE_SWIM_WATERLINE_OFFSET = 1.28;
const HORSE_SWIM_MAX_SPEED = 6.2;

export class MustangHorse {
  group = new THREE.Group();
  bodyPivot = new THREE.Group();
  saddleAnchor = new THREE.Object3D();

  private neckPivot = new THREE.Group();
  private headPivot = new THREE.Group();
  private tailUpper = new THREE.Group();
  private tailLower = new THREE.Group();
  private earLeft!: THREE.Mesh;
  private earRight!: THREE.Mesh;
  private legs: { fl: LegRig; fr: LegRig; bl: LegRig; br: LegRig };
  private legRigs: [LegRig, LegRig, LegRig, LegRig];
  private coatMat!: THREE.MeshStandardMaterial;
  private darkPointMat!: THREE.MeshStandardMaterial;
  private hairMat!: THREE.MeshStandardMaterial;
  private blobShadow!: THREE.Mesh;

  // Breed & stats
  breed: HorseBreedDef = HORSE_BREEDS.cinder_bay;

  // World kinematic state
  position = new THREE.Vector3(-334, 0, 285);
  heading = -0.78;
  speed = 0;
  angularVel = 0;
  turnVelocity = 0;
  pitch = 0;
  bankRoll = 0;
  bank = 0;
  jumpOffset = 0;
  jumpVel = 0;
  grounded = true;
  isSwimming = false;
  waterDepth = 0;

  // Gait & physical feel
  targetGait: HorseGait = 'halt';
  gait: HorseGait = 'halt';
  gaitPhase = 0;
  private swimPhase = 0;
  private pivotStepPhase = 0;
  private neckTurnYaw = 0;
  private lastBeatIndex = -1;
  private lastPivotBeatIndex = -1;
  private readonly updateResult: HorseUpdateResult = {
    hoofStrike: false,
    hoofSurface: 'dirt',
    hoofIntensity: 0,
    skidDust: false,
    landed: false,
  };

  // Stamina, Calmness & Bond
  stamina = 100;
  staminaCore = 100;
  calmness = 92;
  bondLevel = 1;
  bondXp = 15;
  spurSyncStreak = 0;
  private spurBoostTimer = 0;
  private spurCooldown = 0;

  // Special Bond moves & animations
  private rearTimer = 0;
  private skidTimer = 0;
  private careAnimTimer = 0;

  // Whistle auto-return pathing
  whistleTarget: THREE.Vector3 | null = null;

  constructor(scene: THREE.Scene, textures: ProceduralTextureSet) {
    this.position.y = groundHeightAt(this.position.x, this.position.z);

    // Rich PBR Mustang Materials (stored on instance for live Stable breed switching!)
    const coatMat = new THREE.MeshStandardMaterial({
      map: textures.horseCoat,
      normalMap: textures.horseCoatNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.42,
      metalness: 0.08,
    });
    const darkPointMat = new THREE.MeshStandardMaterial({
      color: '#23130b',
      normalMap: textures.horseCoatNormal,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughness: 0.5,
      metalness: 0.05,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: '#17110d',
      roughness: 0.72,
      metalness: 0.08,
    });
    this.coatMat = coatMat;
    this.darkPointMat = darkPointMat;
    this.hairMat = hairMat;
    const muzzleMat = new THREE.MeshStandardMaterial({
      color: '#261a14',
      normalMap: textures.horseCoatNormal,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughness: 0.52,
      metalness: 0.05,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: '#0a0604',
      roughness: 0.04,
      metalness: 0.22,
    });
    const innerEarMat = new THREE.MeshStandardMaterial({
      color: '#34241c',
      roughness: 0.88,
      metalness: 0.02,
    });
    const hoofMat = new THREE.MeshStandardMaterial({
      color: '#1b1715',
      roughness: 0.42,
      metalness: 0.14,
    });
    const leatherMat = new THREE.MeshStandardMaterial({
      map: textures.saddleLeather,
      normalMap: textures.saddleLeatherNormal,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.58,
      metalness: 0.09,
      side: THREE.DoubleSide,
    });
    const leatherDarkMat = new THREE.MeshStandardMaterial({
      color: '#2e1a0f',
      normalMap: textures.saddleLeatherNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.62,
      metalness: 0.08,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#d4a359',
      roughness: 0.24,
      metalness: 0.88,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#7c7874',
      roughness: 0.28,
      metalness: 0.9,
    });
    const blanketMat = new THREE.MeshStandardMaterial({
      map: textures.navajoBlanket,
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    const ropeMat = new THREE.MeshStandardMaterial({
      color: '#b89f76',
      roughness: 0.94,
    });
    const blazeMat = new THREE.MeshStandardMaterial({
      color: '#ece4d8',
      roughness: 0.64,
    });

    // Body pivot centered at equine barrel height
    this.bodyPivot.position.y = 1.44;
    this.group.add(this.bodyPivot);

    // =========================================================================
    // ULTRA-HIGH-POLY ANATOMICAL SCULPTED EQUINE BARREL, MUSCULATURE & CROUP
    // =========================================================================
    // Continuous 96x64 sculpted equine torso (~12,288 tris): integrated pectorals,
    // sloping shoulder blades, withers, ribcage, flank tuck, and rounded croup!
    const barrel = new THREE.Mesh(createSculptedEquineBarrel(), coatMat);
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    this.bodyPivot.add(barrel);

    // =========================================================================
    // ULTRA-HIGH-POLY WESTERN SADDLE, NAVAJO BLANKET, BREAST COLLAR & TACK
    // =========================================================================
    // Smooth 64-segment curved Navajo saddle blanket conforming over the barrel
    const blanket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.456, 0.456, 0.96, 64, 10, true, -Math.PI * 0.47, Math.PI * 0.94),
      blanketMat
    );
    blanket.rotation.z = Math.PI / 2;
    blanket.rotation.y = Math.PI / 2;
    blanket.position.set(0, 0.005, 0.02);
    this.bodyPivot.add(blanket);

    // Tooled leather saddle skirt hugging above the Navajo blanket
    const saddleSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.464, 0.464, 0.78, 56, 8, true, -Math.PI * 0.42, Math.PI * 0.84),
      leatherMat
    );
    saddleSkirt.rotation.z = Math.PI / 2;
    saddleSkirt.rotation.y = Math.PI / 2;
    saddleSkirt.position.set(0, 0.015, 0.03);
    this.bodyPivot.add(saddleSkirt);

    // Leather girth / cinch strap wrapping beneath barrel + brass rigging rings
    const cinch = new THREE.Mesh(new THREE.TorusGeometry(0.436, 0.033, 22, 64), leatherDarkMat);
    cinch.scale.set(0.93, 1.01, 1);
    cinch.position.set(0, -0.01, -0.18);
    this.bodyPivot.add(cinch);

    // Classic Western Leather Breast Collar (sweeping across chest with central brass ring & cinch tie-down)
    const chestRing = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.01, 16, 32), brassMat);
    chestRing.position.set(0, -0.09, -1.11);
    this.bodyPivot.add(chestRing);

    const breastTieCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.13, -1.1),
      new THREE.Vector3(0, -0.34, -0.94),
      new THREE.Vector3(0, -0.45, -0.58),
      new THREE.Vector3(0, -0.44, -0.2),
    ]);
    const breastTie = new THREE.Mesh(new THREE.TubeGeometry(breastTieCurve, 28, 0.014, 12, false), leatherDarkMat);
    this.bodyPivot.add(breastTie);

    for (const side of [-1, 1]) {
      const collarCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.035, -0.08, -1.11),
        new THREE.Vector3(side * 0.28, -0.04, -1.03),
        new THREE.Vector3(side * 0.42, 0.08, -0.72),
        new THREE.Vector3(side * 0.44, 0.14, -0.24),
      ]);
      const collarStrap = new THREE.Mesh(new THREE.TubeGeometry(collarCurve, 32, 0.022, 14, false), leatherMat);
      collarStrap.scale.set(1.0, 1.35, 1.0);
      collarStrap.castShadow = true;
      this.bodyPivot.add(collarStrap);

      // Decorative brass breast-collar studs
      const chestStud = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 12), brassMat);
      chestStud.position.set(side * 0.24, -0.03, -1.045);
      this.bodyPivot.add(chestStud);
    }

    // Sculpted saddle leather fenders, skirts, stirrup straps & western stirrups with tread bars
    const fenderGeo = new THREE.CapsuleGeometry(0.15, 0.36, 20, 32);
    const stirrupGeo = new THREE.TorusGeometry(0.078, 0.014, 18, 36);
    const conchoGeo = new THREE.CylinderGeometry(0.028, 0.033, 0.014, 28);
    conchoGeo.rotateZ(Math.PI / 2);
    for (const side of [-1, 1]) {
      const fender = new THREE.Mesh(fenderGeo, leatherMat);
      fender.position.set(side * 0.435, 0.05, 0.02);
      fender.scale.set(0.26, 1.0, 1.38);
      fender.rotation.z = side * 0.16;
      fender.castShadow = true;
      this.bodyPivot.add(fender);

      // Decorative brass saddle concho medallions + leather saddle strings
      for (const cz of [-0.18, 0.24]) {
        const concho = new THREE.Mesh(conchoGeo, brassMat);
        concho.position.set(side * 0.468, 0.22, cz);
        this.bodyPivot.add(concho);
      }

      // Cinch rigging ring
      const rigRing = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.008, 16, 32), brassMat);
      rigRing.rotation.y = Math.PI / 2;
      rigRing.position.set(side * 0.435, -0.04, -0.18);
      this.bodyPivot.add(rigRing);

      // Stirrup leather strap, metallic western stirrup hoop & leather tread bar
      const strap = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.52, 12, 20), leatherDarkMat);
      strap.scale.set(0.65, 1.0, 1.35);
      strap.position.set(side * 0.465, -0.22, -0.02);
      this.bodyPivot.add(strap);

      const stirrup = new THREE.Mesh(stirrupGeo, steelMat);
      stirrup.rotation.y = Math.PI / 2;
      stirrup.position.set(side * 0.465, -0.52, -0.02);
      this.bodyPivot.add(stirrup);

      const tread = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 20), leatherMat);
      tread.rotation.x = Math.PI / 2;
      tread.position.set(side * 0.465, -0.59, -0.02);
      this.bodyPivot.add(tread);
    }

    // Deep contoured leather saddle seat, sculpted swell/pommel & lathed horn
    const saddleSeat = new THREE.Mesh(new THREE.CapsuleGeometry(0.255, 0.35, 22, 40), leatherMat);
    saddleSeat.rotation.x = Math.PI / 2;
    saddleSeat.scale.set(1.22, 1.0, 0.42);
    saddleSeat.position.set(0, 0.42, 0.06);
    saddleSeat.castShadow = true;
    this.bodyPivot.add(saddleSeat);

    const swell = new THREE.Mesh(new THREE.SphereGeometry(0.225, 36, 28), leatherMat);
    swell.scale.set(1.28, 0.72, 0.62);
    swell.position.set(0, 0.5, -0.22);
    this.bodyPivot.add(swell);

    const hornGeo = createLatheProfile(
      [
        [0.058, 0.0],
        [0.048, 0.03],
        [0.04, 0.075],
        [0.035, 0.12],
        [0.046, 0.165],
        [0.072, 0.185],
        [0.07, 0.205],
        [0.048, 0.222],
        [0.018, 0.23],
        [0.002, 0.232],
      ],
      44
    );
    const horn = new THREE.Mesh(hornGeo, leatherDarkMat);
    horn.position.set(0, 0.54, -0.25);
    horn.rotation.x = 0.16;
    horn.castShadow = true;
    this.bodyPivot.add(horn);

    // Multi-turn coiled hemp lasso hung beside the saddle horn
    for (let c = 0; c < 4; c++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.135 + c * 0.009, 0.013, 18, 48), ropeMat);
      coil.position.set(0.39 + c * 0.014, 0.26 - c * 0.007, -0.24);
      coil.rotation.y = Math.PI / 2 - 0.18;
      coil.castShadow = true;
      this.bodyPivot.add(coil);
    }

    // Curved high cantle backrest with rolled rawhide lip
    const cantle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.28, 0.19, 48, 6, true, Math.PI * 0.65, Math.PI * 0.7),
      leatherMat
    );
    cantle.position.set(0, 0.54, 0.25);
    cantle.rotation.x = -0.25;
    const cantleRoll = new THREE.Mesh(
      new THREE.TorusGeometry(0.26, 0.022, 18, 40, Math.PI * 0.72),
      leatherDarkMat
    );
    cantleRoll.rotation.x = Math.PI / 2 - 0.25;
    cantleRoll.rotation.z = Math.PI * 0.14;
    cantleRoll.position.set(0, 0.625, 0.27);
    this.bodyPivot.add(cantle, cantleRoll);

    // Rolled canvas bedroll with leather cinch straps behind cantle
    const bedroll = new THREE.Mesh(
      new THREE.CylinderGeometry(0.106, 0.106, 0.66, 40, 6),
      new THREE.MeshStandardMaterial({ map: textures.canvasTent, roughness: 0.92 })
    );
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, 0.48, 0.52);
    bedroll.castShadow = true;
    this.bodyPivot.add(bedroll);
    for (const sx of [-0.2, 0.2]) {
      const bStrap = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.012, 16, 36), leatherDarkMat);
      bStrap.rotation.y = Math.PI / 2;
      bStrap.position.set(sx, 0.48, 0.52);
      this.bodyPivot.add(bStrap);
    }

    // Rounded leather saddlebags with flap & brass buckles
    const bagGeo = new THREE.CapsuleGeometry(0.145, 0.19, 20, 32);
    const buckleGeo = new THREE.TorusGeometry(0.028, 0.008, 16, 28);
    for (const side of [-0.415, 0.415]) {
      const bag = new THREE.Mesh(bagGeo, leatherMat);
      bag.scale.set(0.55, 1.1, 1.15);
      bag.position.set(side, 0.17, 0.52);
      bag.castShadow = true;
      this.bodyPivot.add(bag);

      const flap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.55), leatherDarkMat);
      flap.scale.set(0.6, 0.9, 1.18);
      flap.position.set(side, 0.25, 0.52);
      this.bodyPivot.add(flap);

      const buckle = new THREE.Mesh(buckleGeo, brassMat);
      buckle.rotation.y = Math.PI / 2;
      buckle.position.set(side * 1.18, 0.22, 0.52);
      this.bodyPivot.add(buckle);
    }

    // Rider saddle anchor
    this.saddleAnchor.position.set(0, 0.56, 0.04);
    this.bodyPivot.add(this.saddleAnchor);

    // =========================================================================
    // ULTRA-HIGH-POLY ARCHED NECK (-Z FORWARD), SCULPTED HEAD, FLOWING MANE & REINS
    // =========================================================================
    this.neckPivot.position.set(0, 0.16, -0.78);
    this.bodyPivot.add(this.neckPivot);

    // Continuous 56x48 spline-lofted anatomical neck arching smoothly FORWARD along -Z!
    const neckMesh = new THREE.Mesh(createSculptedEquineNeck(), coatMat);
    neckMesh.castShadow = true;
    neckMesh.receiveShadow = true;
    this.neckPivot.add(neckMesh);

    // Lush 36-strand layered, silky-tapered Mustang mane cascading down the arched crest
    // (full main cascade on right side + crest volume & windswept left-side strands so it reads richly from both sides!)
    for (let i = 0; i < 28; i++) {
      const t = i / 27;
      const isOuter = i % 2 === 0;
      const baseY = 0.05 + t * 0.76;
      const baseZ = 0.15 - t * 0.59;
      const wave = Math.sin(i * 1.45) * 0.025;
      const lockLen = (isOuter ? 0.27 : 0.19) + Math.sin(t * Math.PI) * 0.14;
      const sideBias = isOuter ? 1.0 : 0.72;
      const lockCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.01, baseY + 0.1, baseZ + 0.055),
        new THREE.Vector3(0.095 * sideBias + wave * 0.4, baseY + 0.03, baseZ + 0.095),
        new THREE.Vector3(0.158 * sideBias + wave, baseY - lockLen * 0.52, baseZ + 0.14 + wave * 0.5),
        new THREE.Vector3(0.14 * sideBias + wave * 0.6, baseY - lockLen, baseZ + 0.19),
      ]);
      const lockGeo = createTaperedHairStrand(
        lockCurve,
        16,
        10,
        (isOuter ? 0.03 : 0.024) - t * 0.006,
        0.0025,
        0.58
      );
      const lock = new THREE.Mesh(lockGeo, hairMat);
      lock.castShadow = true;
      this.neckPivot.add(lock);
    }
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const baseY = 0.09 + t * 0.7;
      const baseZ = 0.12 - t * 0.54;
      const wave = Math.cos(i * 1.6) * 0.022;
      const lockLen = 0.18 + Math.sin(t * Math.PI) * 0.1;
      const lockCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.005, baseY + 0.1, baseZ + 0.055),
        new THREE.Vector3(-0.085 + wave * 0.4, baseY + 0.03, baseZ + 0.09),
        new THREE.Vector3(-0.14 + wave, baseY - lockLen * 0.55, baseZ + 0.135),
        new THREE.Vector3(-0.125 + wave * 0.6, baseY - lockLen, baseZ + 0.175),
      ]);
      const lockGeo = createTaperedHairStrand(lockCurve, 14, 10, 0.024 - t * 0.005, 0.0025, 0.56);
      const lock = new THREE.Mesh(lockGeo, hairMat);
      lock.castShadow = true;
      this.neckPivot.add(lock);
    }

    // Curved braided leather reins sweeping smoothly from bit shanks back toward rider's hands
    for (const side of [-1, 1]) {
      const reinCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.125, 0.54, -0.92),
        new THREE.Vector3(side * 0.235, 0.41, -0.54),
        new THREE.Vector3(side * 0.275, 0.35, -0.06),
        new THREE.Vector3(side * 0.12, 0.48, 0.54),
      ]);
      const rein = new THREE.Mesh(new THREE.TubeGeometry(reinCurve, 36, 0.011, 14, false), leatherDarkMat);
      this.neckPivot.add(rein);
    }

    this.headPivot.position.set(0, 0.78, -0.48);
    this.neckPivot.add(this.headPivot);

    // Continuous 64x52 anatomically sculpted equine head (poll, forehead, eye sockets, jowls, bridge, flared muzzle)
    const sculptedHead = new THREE.Mesh(createSculptedEquineHead(), coatMat);
    sculptedHead.castShadow = true;
    sculptedHead.receiveShadow = true;
    this.headPivot.add(sculptedHead);

    // Soft velvety dark muzzle cap & deep teardrop sculpted nostrils
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.105, 36, 28), muzzleMat);
    muzzle.scale.set(0.95, 0.84, 1.12);
    muzzle.position.set(0, -0.205, -0.505);
    this.headPivot.add(muzzle);

    const nostrilMat = new THREE.MeshStandardMaterial({ color: '#0c0806', roughness: 0.7 });
    const nostrilGeo = new THREE.SphereGeometry(0.023, 22, 18);
    for (const side of [-1, 1]) {
      const nostril = new THREE.Mesh(nostrilGeo, nostrilMat);
      nostril.scale.set(0.62, 0.88, 1.45);
      nostril.rotation.y = side * -0.22;
      nostril.position.set(side * 0.072, -0.185, -0.535);
      this.headPivot.add(nostril);
    }

    // Smooth white forehead blaze conforming cleanly along nasal bridge
    const blaze = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.28, 16, 24), blazeMat);
    blaze.rotation.x = Math.PI / 2 - 0.4;
    blaze.scale.set(1.0, 1.0, 0.22);
    blaze.position.set(0, 0.01, -0.26);
    this.headPivot.add(blaze);

    // Glossy expressive dark equine eyes nestled inside sculpted sockets + upper & lower eyelids
    const eyeGeo = new THREE.SphereGeometry(0.032, 32, 26);
    const upperLidGeo = new THREE.TorusGeometry(0.035, 0.0085, 14, 28, Math.PI * 1.08);
    const lowerLidGeo = new THREE.TorusGeometry(0.034, 0.0065, 12, 24, Math.PI * 0.9);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(side * 0.128, 0.042, -0.155);
      this.headPivot.add(eye);

      const upperLid = new THREE.Mesh(upperLidGeo, coatMat);
      upperLid.position.set(side * 0.132, 0.048, -0.155);
      upperLid.rotation.y = side * (Math.PI / 2);
      upperLid.rotation.z = -0.08;
      this.headPivot.add(upperLid);

      const lowerLid = new THREE.Mesh(lowerLidGeo, coatMat);
      lowerLid.position.set(side * 0.13, 0.037, -0.155);
      lowerLid.rotation.y = side * (Math.PI / 2);
      lowerLid.rotation.x = Math.PI;
      this.headPivot.add(lowerLid);
    }

    // High-poly cupped sculpted mustang ears (28x28 concave pinna + dark inner ear hollow)
    const earGeo = createSculptedEquineEar();
    const innerEarGeo = createLatheProfile(
      [
        [0.024, 0.03],
        [0.026, 0.09],
        [0.018, 0.15],
        [0.004, 0.195],
      ],
      18
    );
    innerEarGeo.scale(0.85, 1.0, 0.35);

    this.earLeft = new THREE.Mesh(earGeo, coatMat);
    this.earLeft.position.set(-0.088, 0.132, 0.015);
    this.earLeft.rotation.set(-0.18, 0.24, 0.16);
    const innerEarL = new THREE.Mesh(innerEarGeo, innerEarMat);
    innerEarL.position.set(0, 0.005, -0.012);
    this.earLeft.add(innerEarL);

    this.earRight = new THREE.Mesh(earGeo, coatMat);
    this.earRight.position.set(0.088, 0.132, 0.015);
    this.earRight.rotation.set(-0.18, -0.24, -0.16);
    const innerEarR = new THREE.Mesh(innerEarGeo, innerEarMat);
    innerEarR.position.set(0, 0.005, -0.012);
    this.earRight.add(innerEarR);
    this.headPivot.add(this.earLeft, this.earRight);

    // 7-strand silky tapered flowing forelock cascading between the ears
    for (let i = 0; i < 7; i++) {
      const frac = i / 6 - 0.5;
      const fx = frac * 0.075;
      const lenBoost = 1.0 - Math.abs(frac) * 0.55;
      const flCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(fx * 0.4, 0.185, 0.0),
        new THREE.Vector3(fx * 0.9, 0.145, -0.13),
        new THREE.Vector3(fx * 1.25, 0.075 - lenBoost * 0.04, -0.24 - lenBoost * 0.04),
        new THREE.Vector3(fx * 1.15, 0.01 - lenBoost * 0.05, -0.3 - lenBoost * 0.05),
      ]);
      const fl = new THREE.Mesh(
        createTaperedHairStrand(flCurve, 14, 10, 0.018, 0.002, 0.55),
        hairMat
      );
      this.headPivot.add(fl);
    }

    // Detailed Western headstall bridle: crownpiece, browband with brass rosettes, throatlatch,
    // noseband, cheek straps, brass/steel curb bit shanks & cheek rings
    const noseband = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.013, 18, 44), leatherDarkMat);
    noseband.position.set(0, -0.155, -0.415);
    noseband.rotation.x = -0.42;

    const browband = new THREE.Mesh(new THREE.TorusGeometry(0.146, 0.012, 16, 40, Math.PI), leatherDarkMat);
    browband.position.set(0, 0.1, -0.065);
    browband.rotation.x = Math.PI / 2 + 0.32;

    const throatlatch = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.009, 14, 40), leatherDarkMat);
    throatlatch.position.set(0, -0.025, 0.02);
    throatlatch.rotation.x = 0.45;
    throatlatch.scale.set(0.92, 1.08, 1.0);
    this.headPivot.add(noseband, browband, throatlatch);

    for (const side of [-1, 1]) {
      // Brass browband rosette
      const rosette = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.01, 22), brassMat);
      rosette.rotation.z = Math.PI / 2;
      rosette.position.set(side * 0.145, 0.088, -0.068);
      this.headPivot.add(rosette);

      // Western curb bit ring + curved metal shank
      const bitRing = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.007, 16, 28), brassMat);
      bitRing.rotation.y = Math.PI / 2;
      bitRing.position.set(side * 0.118, -0.195, -0.445);
      this.headPivot.add(bitRing);

      const bitShank = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.095, 14), steelMat);
      bitShank.position.set(side * 0.118, -0.235, -0.44);
      bitShank.rotation.x = 0.25;
      this.headPivot.add(bitShank);

      const cheekStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.46, 18), leatherDarkMat);
      cheekStrap.rotation.x = Math.PI / 2 - 0.4;
      cheekStrap.position.set(side * 0.128, -0.035, -0.235);
      this.headPivot.add(cheekStrap);
    }

    // =========================================================================
    // MULTI-STRAND FLOWING SILKY-TAPERED ULTRA-HIGH-POLY HORSEHAIR TAIL
    // =========================================================================
    this.tailUpper.position.set(0, 0.16, 1.0);
    this.bodyPivot.add(this.tailUpper);

    const dockCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.01, -0.04),
      new THREE.Vector3(0, -0.06, 0.11),
      new THREE.Vector3(0, -0.22, 0.19),
      new THREE.Vector3(0, -0.37, 0.22),
    ]);
    const tailDock = new THREE.Mesh(
      createTaperedHairStrand(dockCurve, 20, 18, 0.072, 0.048, 0.92),
      hairMat
    );
    tailDock.castShadow = true;
    this.tailUpper.add(tailDock);

    // Upper dock cascading root locks for seamless transition from croup into flowing tail
    for (let u = 0; u < 6; u++) {
      const a = (u / 6) * Math.PI * 2;
      const ux = Math.cos(a) * 0.042;
      const uz = Math.sin(a) * 0.035;
      const rootCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ux * 0.5, -0.02, 0.04 + uz * 0.4),
        new THREE.Vector3(ux * 1.15, -0.18, 0.17 + uz),
        new THREE.Vector3(ux * 1.25, -0.38, 0.21 + uz),
        new THREE.Vector3(ux * 0.9, -0.56, 0.23 + uz * 0.8),
      ]);
      const rootStrand = new THREE.Mesh(
        createTaperedHairStrand(rootCurve, 14, 10, 0.026, 0.003, 0.65),
        hairMat
      );
      this.tailUpper.add(rootStrand);
    }

    this.tailLower.position.set(0, -0.35, 0.21);
    this.tailUpper.add(this.tailLower);

    // 22 layered sweeping, finely tapered horsehair plumes forming a lush, realistic mustang tail!
    for (let s = 0; s < 22; s++) {
      const ring = s < 6 ? 0 : s < 14 ? 1 : 2;
      const ringIdx = ring === 0 ? s : ring === 1 ? s - 6 : s - 14;
      const ringCount = ring === 0 ? 6 : 8;
      const ang = (ringIdx / ringCount) * Math.PI * 2 + ring * 0.42;
      const spread = ring === 0 ? 0.022 : ring === 1 ? 0.048 : 0.064;
      const ox = Math.cos(ang) * spread;
      const oz = Math.sin(ang) * spread * 0.85;
      const len = (ring === 0 ? 0.86 : ring === 1 ? 0.78 : 0.66) + (s % 3) * 0.075;
      const swayX = Math.sin(s * 1.7) * 0.022;
      const strandCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ox * 0.45, 0.04, oz * 0.45),
        new THREE.Vector3(ox * 1.35 + swayX * 0.5, -len * 0.3, oz + 0.055),
        new THREE.Vector3(ox * 1.2 - swayX * 0.6, -len * 0.68, oz + 0.025),
        new THREE.Vector3(ox * 0.65 + swayX, -len, oz + 0.075),
      ]);
      const strandGeo = createTaperedHairStrand(
        strandCurve,
        20,
        10,
        ring === 0 ? 0.036 : ring === 1 ? 0.028 : 0.022,
        0.002,
        0.62
      );
      const strand = new THREE.Mesh(strandGeo, hairMat);
      strand.castShadow = true;
      this.tailLower.add(strand);
    }

    // =========================================================================
    // FOUR ULTRA-HIGH-POLY ANATOMICAL 3-SEGMENT EQUINE LEGS
    // (SCULPTED FOREARM / HIND GASKIN + HOCK + ACHILLES TENDON, CANNON TENDONS, HOOVES & SHOES)
    // =========================================================================
    const frontUpperGeo = createSculptedEquineUpperLeg(false);
    const hindUpperGeo = createSculptedEquineUpperLeg(true);
    const cannonGeo = createSculptedEquineCannon();
    const hoofGeo = createSculptedEquineHoof();
    const pasternGeo = createLatheProfile(
      [
        [0.056, -0.074],
        [0.048, -0.025],
        [0.044, 0.02],
        [0.052, 0.072],
      ],
      32
    );
    const shoeGeo = new THREE.TorusGeometry(0.076, 0.011, 16, 36, Math.PI * 1.58);
    shoeGeo.rotateX(Math.PI / 2);
    shoeGeo.rotateY(-Math.PI * 0.29);

    const jointCollarGeo = new THREE.SphereGeometry(0.068, 28, 22);
    const fetlockBallGeo = new THREE.SphereGeometry(0.056, 26, 20);

    // Layered feathered fetlock hair tuft (3 fine tapered mini-locks)
    const fetTuftCurves = [
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.01, 0.035),
        new THREE.Vector3(0, -0.04, 0.062),
        new THREE.Vector3(0, -0.095, 0.068),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.022, 0.005, 0.03),
        new THREE.Vector3(-0.032, -0.042, 0.055),
        new THREE.Vector3(-0.028, -0.088, 0.06),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.022, 0.005, 0.03),
        new THREE.Vector3(0.032, -0.042, 0.055),
        new THREE.Vector3(0.028, -0.088, 0.06),
      ]),
    ];
    const fetTuftGeos = fetTuftCurves.map((c) => createTaperedHairStrand(c, 10, 8, 0.018, 0.002, 0.65));

    const makeLeg = (x: number, z: number, isBack: boolean): LegRig => {
      const hip = new THREE.Group();
      hip.position.set(x, -0.14, z);
      this.bodyPivot.add(hip);

      // Ultra-high-poly anatomical upper leg (40x36 = 2,880 tris each!)
      const upper = new THREE.Mesh(isBack ? hindUpperGeo : frontUpperGeo, coatMat);
      upper.castShadow = true;
      upper.receiveShadow = true;
      hip.add(upper);

      // Sculpted Knee (carpus) / Hock joint pivot
      const knee = new THREE.Group();
      knee.position.set(0, -0.58, 0);
      hip.add(knee);

      const jointBall = new THREE.Mesh(jointCollarGeo, darkPointMat);
      jointBall.scale.set(0.92, 1.05, isBack ? 1.15 : 1.06);
      knee.add(jointBall);

      // Ultra-high-poly cannon bone with sculpted posterior flexor tendon groove (32x32 = 2,048 tris!)
      const cannon = new THREE.Mesh(cannonGeo, darkPointMat);
      cannon.castShadow = true;
      cannon.receiveShadow = true;
      knee.add(cannon);

      // Fetlock + 3-lock feathered tuft + contoured sloped pastern + asymmetric 52-deg hoof + horseshoe
      const fetlock = new THREE.Group();
      fetlock.position.set(0, -0.52, 0);
      knee.add(fetlock);

      const fetBall = new THREE.Mesh(fetlockBallGeo, darkPointMat);
      fetBall.scale.set(0.94, 1.04, 1.08);
      fetlock.add(fetBall);

      for (const tGeo of fetTuftGeos) {
        const tuft = new THREE.Mesh(tGeo, hairMat);
        fetlock.add(tuft);
      }

      const pastern = new THREE.Mesh(pasternGeo, darkPointMat);
      pastern.position.set(0, -0.072, -0.028);
      pastern.rotation.x = 0.34;
      pastern.castShadow = true;
      fetlock.add(pastern);

      const hoof = new THREE.Mesh(hoofGeo, hoofMat);
      hoof.position.set(0, -0.155, -0.052);
      hoof.castShadow = true;
      hoof.receiveShadow = true;
      fetlock.add(hoof);

      const horseshoe = new THREE.Mesh(shoeGeo, steelMat);
      horseshoe.position.set(0, -0.21, -0.06);
      fetlock.add(horseshoe);

      return { hip, knee, fetlock };
    };

    this.legs = {
      fl: makeLeg(-0.23, -0.74, false),
      fr: makeLeg(0.23, -0.74, false),
      bl: makeLeg(-0.22, 0.72, true),
      br: makeLeg(0.22, 0.72, true),
    };
    this.legRigs = [this.legs.fl, this.legs.fr, this.legs.bl, this.legs.br];

    // Lightweight planar soft blob shadow (shown when real-time shadow maps are Off for max 60 FPS!)
    const blobCanvas = document.createElement('canvas');
    blobCanvas.width = 64;
    blobCanvas.height = 64;
    const bCtx = blobCanvas.getContext('2d')!;
    const grad = bCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(14, 10, 7, 0.56)');
    grad.addColorStop(0.65, 'rgba(14, 10, 7, 0.24)');
    grad.addColorStop(1, 'rgba(14, 10, 7, 0)');
    bCtx.fillStyle = grad;
    bCtx.fillRect(0, 0, 64, 64);
    const blobTex = new THREE.CanvasTexture(blobCanvas);
    const blobGeo = new THREE.PlaneGeometry(1.55, 2.55);
    blobGeo.rotateX(-Math.PI / 2);
    const blobMat = new THREE.MeshBasicMaterial({
      map: blobTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.blobShadow = new THREE.Mesh(blobGeo, blobMat);
    this.blobShadow.position.y = 0.045;
    this.blobShadow.visible = false;
    this.group.add(this.blobShadow);

    this.syncTransform();
    scene.add(this.group);
  }

  setBlobShadowVisible(visible: boolean) {
    this.blobShadow.visible = visible;
  }

  get bondNextXp(): number {
    return BOND_THRESHOLDS[Math.min(this.bondLevel, 4)];
  }

  get spurPulseWindow(): boolean {
    if (this.gait !== 'canter' && this.gait !== 'gallop') return false;
    return this.gaitPhase < 0.24 || this.gaitPhase > 0.9;
  }

  get speedKmh(): number {
    return this.speed * 3.6;
  }

  addBondXp(amount: number): boolean {
    if (this.bondLevel >= 4) {
      this.bondXp = BOND_THRESHOLDS[3];
      return false;
    }
    this.bondXp += amount;
    let leveledUp = false;
    while (this.bondLevel < 4 && this.bondXp >= BOND_THRESHOLDS[this.bondLevel]) {
      this.bondLevel += 1;
      leveledUp = true;
    }
    return leveledUp;
  }

  stepGaitUp() {
    const idx = GAIT_ORDER.indexOf(this.targetGait);
    if (idx < GAIT_ORDER.length - 1) {
      this.targetGait = GAIT_ORDER[idx + 1];
    }
  }

  stepGaitDown() {
    const idx = GAIT_ORDER.indexOf(this.targetGait);
    if (idx > 0) {
      this.targetGait = GAIT_ORDER[idx - 1];
    }
  }

  triggerSpur(): { inRhythm: boolean; boosted: boolean } {
    if (this.spurCooldown > 0) return { inRhythm: false, boosted: false };
    this.spurCooldown = 0.22;

    if (this.targetGait === 'halt') this.targetGait = 'walk';
    else if (this.targetGait === 'walk') this.targetGait = 'trot';
    else if (this.targetGait === 'trot') this.targetGait = 'canter';
    else if (this.targetGait === 'canter') this.targetGait = 'gallop';

    const inRhythm = this.spurPulseWindow || this.gait === 'trot';
    if (inRhythm) {
      this.spurSyncStreak = Math.min(8, this.spurSyncStreak + 1);
      this.spurBoostTimer = 0.95;
      const drain = Math.max(1.2, 3.2 - this.bondLevel * 0.45);
      this.stamina = Math.max(0, this.stamina - drain);
      return { inRhythm: true, boosted: true };
    } else {
      this.spurSyncStreak = 0;
      this.spurBoostTimer = 0.45;
      this.stamina = Math.max(0, this.stamina - 7.5);
      this.calmness = Math.max(20, this.calmness - 3.5);
      return { inRhythm: false, boosted: true };
    }
  }

  setBreed(breedId: HorseBreedId) {
    const b = HORSE_BREEDS[breedId] ?? HORSE_BREEDS.cinder_bay;
    this.breed = b;
    // Tint coat cleanly for each stable breed (white Arabian, black war horse, golden palomino, bay mustang)
    if (breedId === 'cinder_bay') {
      this.coatMat.color.set('#ffffff');
    } else {
      this.coatMat.color.set(b.coatHex);
    }
    this.darkPointMat.color.set(b.pointHex);
    this.hairMat.color.set(b.maneHex);
    this.coatMat.needsUpdate = true;
  }

  setWetness(wet: number) {
    const w = THREE.MathUtils.clamp(wet, 0, 1);
    this.coatMat.roughness = THREE.MathUtils.lerp(0.68, 0.18, w);
    this.coatMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 2.1, w);
    this.darkPointMat.roughness = THREE.MathUtils.lerp(0.72, 0.2, w);
    this.darkPointMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 2.0, w);
  }

  triggerJump(): boolean {
    if (!this.grounded || this.isSwimming || this.stamina < 6) return false;
    this.grounded = false;
    this.jumpVel = 7.6 + Math.min(1.6, Math.abs(this.speed) * 0.08);
    this.stamina = Math.max(0, this.stamina - 6 * this.breed.staminaEff);
    return true;
  }

  triggerRearOrSkid(): 'rear' | 'skid' | null {
    if (this.isSwimming) {
      this.targetGait = 'halt';
      return null;
    }
    if (this.speed < 1.2) {
      if (this.bondLevel >= 2 && this.rearTimer <= 0) {
        this.rearTimer = 1.25;
        return 'rear';
      }
      return null;
    }
    if (this.speed > 10.5 && this.bondLevel >= 3 && this.skidTimer <= 0) {
      this.skidTimer = 0.72;
      this.targetGait = 'halt';
      return 'skid';
    }
    this.targetGait = 'halt';
    return null;
  }

  performCareAction(kind: 'brush' | 'feed' | 'calm'): { leveledUp: boolean } {
    this.careAnimTimer = 1.2;
    if (kind === 'brush') {
      this.calmness = Math.min(100, this.calmness + 18);
      this.staminaCore = Math.min(100, this.staminaCore + 12);
      return { leveledUp: this.addBondXp(22) };
    }
    if (kind === 'feed') {
      this.stamina = Math.min(100, this.stamina + 38);
      this.staminaCore = Math.min(100, this.staminaCore + 28);
      this.calmness = Math.min(100, this.calmness + 10);
      return { leveledUp: this.addBondXp(26) };
    }
    this.calmness = Math.min(100, this.calmness + 26);
    this.stamina = Math.min(100, this.stamina + 14);
    return { leveledUp: this.addBondXp(16) };
  }

  callTo(target: THREE.Vector3) {
    this.whistleTarget = target.clone();
  }

  cancelWhistle() {
    this.whistleTarget = null;
  }

  placeAt(x: number, z: number, heading: number) {
    const gy = groundHeightAt(x, z);
    const depth = waterDepthAt(x, z, gy);
    this.isSwimming = depth > HORSE_SWIM_DEPTH_THRESHOLD;
    this.waterDepth = depth;
    this.position.set(x, this.isSwimming ? Math.max(gy, WATER_LEVEL - HORSE_SWIM_WATERLINE_OFFSET) : gy, z);
    this.heading = heading;
    this.speed = 0;
    this.angularVel = 0;
    this.turnVelocity = 0;
    this.bankRoll = 0;
    this.bank = 0;
    this.neckTurnYaw = 0;
    this.neckPivot.rotation.y = 0;
    this.headPivot.rotation.y = 0;
    this.headPivot.rotation.z = 0;
    this.pivotStepPhase = 0;
    this.lastPivotBeatIndex = -1;
    this.jumpOffset = 0;
    this.jumpVel = 0;
    this.grounded = true;
    this.targetGait = 'halt';
    this.gait = 'halt';
    this.whistleTarget = null;
    this.syncTransform();
  }

  update(
    dt: number,
    elapsed: number,
    mounted: boolean,
    input: {
      forward: boolean;
      backward: boolean;
      left: boolean;
      right: boolean;
      sprintHeld: boolean;
      aiming: boolean;
    },
    colliders: ColliderRegistry
  ): HorseUpdateResult {
    this.spurCooldown = Math.max(0, this.spurCooldown - dt);
    this.spurBoostTimer = Math.max(0, this.spurBoostTimer - dt);
    this.rearTimer = Math.max(0, this.rearTimer - dt);
    this.skidTimer = Math.max(0, this.skidTimer - dt);
    this.careAnimTimer = Math.max(0, this.careAnimTimer - dt);

    let steerInput = 0;
    let desiredSpeed = 0;

    if (mounted) {
      this.whistleTarget = null;
      if (input.left) steerInput += 1;
      if (input.right) steerInput -= 1;

      if (this.rearTimer > 0 || this.skidTimer > 0) {
        desiredSpeed = 0;
      } else {
        // Classic RDR2-style gait cruise: build speed smoothly with W / Shift and cruise effortlessly without holding W!
        if (input.forward && this.targetGait === 'halt') {
          this.targetGait = 'walk';
        }
        if (input.backward && this.targetGait === 'halt' && this.speed <= 0.6) {
          desiredSpeed = -2.4;
        } else {
          desiredSpeed = GAIT_SPEEDS[this.targetGait];
          if (input.forward && this.targetGait === 'walk' && this.speed > GAIT_SPEEDS.walk * 0.88) {
            // Holding W smoothly builds speed up into a brisk trot!
            desiredSpeed = Math.max(desiredSpeed, GAIT_SPEEDS.trot);
          }
          if (input.sprintHeld && this.stamina > 10 && this.targetGait !== 'halt') {
            desiredSpeed = Math.max(
              desiredSpeed,
              this.spurBoostTimer > 0 ? GAIT_SPEEDS.gallop : GAIT_SPEEDS.canter
            );
          }
          if (input.aiming && desiredSpeed > GAIT_SPEEDS.trot) {
            desiredSpeed = GAIT_SPEEDS.trot;
          }
          if (this.spurBoostTimer > 0 && this.stamina > 8 && !input.aiming) {
            desiredSpeed = Math.max(desiredSpeed, GAIT_SPEEDS.gallop);
          }
        }
      }
    } else if (this.whistleTarget) {
      const dx = this.whistleTarget.x - this.position.x;
      const dz = this.whistleTarget.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 3.6) {
        this.whistleTarget = null;
        this.targetGait = 'halt';
        desiredSpeed = 0;
      } else {
        const desiredHeading = Math.atan2(-dx, -dz);
        let diff = desiredHeading - this.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        steerInput = THREE.MathUtils.clamp(diff * 2.2, -1, 1);
        desiredSpeed = dist > 22 ? GAIT_SPEEDS.canter : dist > 10 ? GAIT_SPEEDS.trot : GAIT_SPEEDS.walk;
      }
    } else {
      this.targetGait = 'halt';
      desiredSpeed = 0;
    }

    const slope = groundSlopeAlongHeading(this.position.x, this.position.z, this.heading);
    const curDepth = waterDepthAt(this.position.x, this.position.z, this.position.y);
    const swimmingNow = this.grounded && curDepth > HORSE_SWIM_DEPTH_THRESHOLD;
    const wadingNow = !swimmingNow && this.grounded && curDepth > HORSE_WADE_DEPTH_THRESHOLD;

    if (swimmingNow) {
      const swimBreedCap = HORSE_SWIM_MAX_SPEED * Math.min(1.08, this.breed.speedMult);
      if (desiredSpeed > 0) {
        const swimNorm = Math.min(1, desiredSpeed / GAIT_SPEEDS.gallop);
        desiredSpeed = THREE.MathUtils.lerp(2.6, swimBreedCap, Math.sqrt(swimNorm));
      } else if (desiredSpeed < 0) {
        desiredSpeed = Math.max(desiredSpeed, -1.8);
      }
    } else if (desiredSpeed > 0) {
      desiredSpeed *= this.breed.speedMult;
      const slopeFactor = THREE.MathUtils.clamp(1 - slope * 0.85, 0.58, 1.15);
      desiredSpeed *= slopeFactor;
      if (wadingNow) desiredSpeed *= 0.78;
    }

    if (this.stamina < 6 && desiredSpeed > GAIT_SPEEDS.trot) {
      desiredSpeed = GAIT_SPEEDS.trot;
      this.targetGait = 'trot';
    }

    const preAbsSpd = Math.abs(this.speed);
    const maxBreedGallop = GAIT_SPEEDS.gallop * this.breed.speedMult;
    const preSpeedRatio = Math.min(1, preAbsSpd / Math.max(1, maxBreedGallop));

    // Subtle natural cornering speed scrub when carving hard at canter/gallop
    if (!swimmingNow && desiredSpeed > GAIT_SPEEDS.trot && Math.abs(this.angularVel) > 0.25) {
      const turnScrub = THREE.MathUtils.clamp(Math.abs(this.angularVel) * preSpeedRatio * 0.1, 0, 0.09);
      desiredSpeed *= 1 - turnScrub;
    }

    const accelRate = swimmingNow
      ? desiredSpeed > this.speed
        ? 3.1
        : 3.8
      : this.skidTimer > 0
      ? 18.0
      : desiredSpeed > this.speed
      ? 6.2
      : 9.2;
    this.speed = THREE.MathUtils.damp(this.speed, desiredSpeed, accelRate * 0.55, dt);
    if (Math.abs(this.speed) < 0.04 && desiredSpeed === 0) {
      this.speed = 0;
    }

    // RDR2-Style Equestrian Turning Physics:
    // Smooth angular inertia & speed-dependent turn radius (agile pivot at halt/walk, weighty sweeping arc at gallop)
    const speedRatio = Math.min(1, Math.abs(this.speed) / Math.max(1, maxBreedGallop));
    let maxTurnRate: number;
    if (swimmingNow) {
      maxTurnRate = 0.96 * this.breed.turnMult;
    } else {
      const walkAgilityBoost = Math.sin(Math.min(1, speedRatio / 0.22) * Math.PI) * 0.16;
      const highSpeedCurve = THREE.MathUtils.smoothstep(speedRatio, 0.12, 1.0);
      maxTurnRate = (THREE.MathUtils.lerp(1.68, 0.78, highSpeedCurve) + walkAgilityBoost) * this.breed.turnMult;
    }
    if (this.rearTimer > 0 || this.skidTimer > 0) {
      maxTurnRate *= 0.32;
    }

    const targetAngularVel = steerInput * maxTurnRate;
    const isSteering = Math.abs(steerInput) > 0.01;
    let turnInertiaRate: number;
    if (isSteering) {
      const reversingRein = steerInput * this.angularVel < -0.05;
      const baseAccel = swimmingNow ? 2.8 : THREE.MathUtils.lerp(4.9, 2.85, speedRatio);
      turnInertiaRate = reversingRein ? baseAccel * 1.25 : baseAccel;
    } else {
      turnInertiaRate = swimmingNow ? 3.2 : THREE.MathUtils.lerp(6.0, 3.8, speedRatio);
    }
    this.angularVel = THREE.MathUtils.damp(this.angularVel, targetAngularVel, turnInertiaRate, dt);
    if (!isSteering && Math.abs(this.angularVel) < 0.002) {
      this.angularVel = 0;
    }
    this.turnVelocity = this.angularVel;
    this.heading += this.angularVel * dt;

    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const nextX = this.position.x + fx * this.speed * dt;
    const nextZ = this.position.z + fz * this.speed * dt;
    const resolved = colliders.resolve(nextX, nextZ, 1.05, this.position.y);
    this.position.x = resolved.x;
    this.position.z = resolved.z;
    if (resolved.hit && this.speed > 4) {
      this.speed *= 0.72;
    }

    // Horse World-Space Jump, Gravity Fall & Buoyant River Swimming Physics
    let landed = false;
    const floorY = groundHeightAt(this.position.x, this.position.z, this.position.y);
    const depthAtPos = waterDepthAt(this.position.x, this.position.z, this.position.y);

    if (this.grounded) {
      if (depthAtPos > HORSE_SWIM_DEPTH_THRESHOLD) {
        this.isSwimming = true;
        this.rearTimer = 0;
        this.skidTimer = 0;
        const bobFade = THREE.MathUtils.smoothstep(depthAtPos, HORSE_SWIM_DEPTH_THRESHOLD, 1.45);
        const bob =
          (Math.sin(elapsed * 2.35 + this.swimPhase * 0.6) * 0.055 + Math.cos(elapsed * 1.5) * 0.024) * bobFade;
        const targetY = Math.max(floorY, WATER_LEVEL - HORSE_SWIM_WATERLINE_OFFSET) + bob;
        const floatRate = this.position.y < targetY - 0.35 ? 8.2 : 5.4;
        this.position.y = THREE.MathUtils.damp(this.position.y, targetY, floatRate, dt);
        if (this.position.y < floorY) this.position.y = floorY;
        this.jumpOffset = 0;
      } else {
        this.isSwimming = false;
        if (floorY < this.position.y - 0.65) {
          this.grounded = false;
          this.jumpVel = 0;
          this.jumpOffset = this.position.y - floorY;
        } else {
          this.position.y = floorY;
          this.jumpOffset = 0;
        }
      }
    }

    if (!this.grounded) {
      this.jumpVel -= 19.5 * dt;
      this.position.y += this.jumpVel * dt;
      const landY = groundHeightAt(this.position.x, this.position.z, this.position.y);
      const landDepth = waterDepthAt(this.position.x, this.position.z, this.position.y);
      const swimSurfaceY = Math.max(landY, WATER_LEVEL - HORSE_SWIM_WATERLINE_OFFSET);
      if (landDepth > HORSE_SWIM_DEPTH_THRESHOLD && this.position.y <= swimSurfaceY + 0.14) {
        this.position.y = swimSurfaceY;
        this.jumpOffset = 0;
        this.jumpVel = 0;
        this.grounded = true;
        this.isSwimming = true;
        landed = true;
      } else if (this.position.y <= landY) {
        this.position.y = landY;
        this.jumpOffset = 0;
        this.jumpVel = 0;
        this.grounded = true;
        this.isSwimming = false;
        landed = true;
      } else {
        this.isSwimming = false;
        this.jumpOffset = Math.max(0, this.position.y - landY);
      }
    }

    this.waterDepth =
      this.position.y < WATER_LEVEL ? waterDepthAt(this.position.x, this.position.z, this.position.y) : 0;

    const absSpd = Math.abs(this.speed);
    if (this.isSwimming) {
      this.gait = absSpd < 0.45 ? 'halt' : absSpd < 4.2 ? 'walk' : 'trot';
    } else if (absSpd < 0.45) {
      this.gait = 'halt';
    } else if (absSpd < 5.8) {
      this.gait = 'walk';
    } else if (absSpd < 11.2) {
      this.gait = 'trot';
    } else if (absSpd < 17.5) {
      this.gait = 'canter';
    } else {
      this.gait = 'gallop';
    }

    const bondEfficiency = (1 - (this.bondLevel - 1) * 0.14) * this.breed.staminaEff;
    if (this.isSwimming) {
      if (absSpd > 4.6) {
        this.stamina = Math.max(0, this.stamina - 2.2 * bondEfficiency * dt);
      } else {
        const coreBoost = 0.55 + (this.staminaCore / 100) * 0.65;
        this.stamina = Math.min(100, this.stamina + 3.4 * coreBoost * dt);
      }
    } else if (this.gait === 'gallop') {
      const rhythmFactor = this.spurSyncStreak >= 2 ? 0.48 : 1.0;
      const uphillExtra = slope > 0.08 ? 1.45 : 1.0;
      this.stamina = Math.max(0, this.stamina - 6.8 * rhythmFactor * bondEfficiency * uphillExtra * dt);
    } else if (this.gait === 'canter') {
      this.stamina = Math.max(0, this.stamina - 1.4 * bondEfficiency * dt);
    } else {
      const recov = this.gait === 'halt' ? 11.5 : this.gait === 'walk' ? 7.5 : 3.2;
      const coreBoost = 0.55 + (this.staminaCore / 100) * 0.65;
      this.stamina = Math.min(100, this.stamina + recov * coreBoost * dt);
    }

    this.calmness = Math.min(100, this.calmness + (this.gait === 'halt' ? 3.5 : 1.5) * dt);
    if (mounted && absSpd > 2.5) {
      this.addBondXp(0.55 * dt);
    }

    let hoofStrike = false;
    let hoofIntensity = 0.5;
    const hoofSurface: SurfaceType = this.isSwimming
      ? 'water'
      : surfaceTypeAt(this.position.x, this.position.z, this.position.y);

    if (this.isSwimming) {
      const swimSpdRatio = Math.min(1, absSpd / HORSE_SWIM_MAX_SPEED);
      const paddleCadence = 1.1 + swimSpdRatio * 1.15;
      this.swimPhase = (this.swimPhase + paddleCadence * dt) % 1;
      if (absSpd > 0.55) {
        const beatIndex = Math.floor(this.swimPhase * 2);
        if (beatIndex !== this.lastBeatIndex) {
          this.lastBeatIndex = beatIndex;
          hoofStrike = true;
          hoofIntensity = 0.36 + swimSpdRatio * 0.36;
        }
      } else {
        this.lastBeatIndex = -1;
      }
    } else if (this.grounded && this.gait !== 'halt' && this.skidTimer <= 0 && this.rearTimer <= 0) {
      const cadence = GAIT_CADENCE[this.gait] * (0.75 + 0.25 * (absSpd / Math.max(1, GAIT_SPEEDS[this.gait])));
      this.gaitPhase = (this.gaitPhase + cadence * dt) % 1;
      this.lastPivotBeatIndex = -1;

      const beats = this.gait === 'trot' ? 2 : this.gait === 'canter' ? 3 : 4;
      const beatIndex = Math.floor(this.gaitPhase * beats);
      if (beatIndex !== this.lastBeatIndex) {
        this.lastBeatIndex = beatIndex;
        hoofStrike = true;
        hoofIntensity =
          this.gait === 'walk' ? 0.45 : this.gait === 'trot' ? 0.72 : this.gait === 'canter' ? 0.95 : 1.25;
      }
    } else if (
      this.grounded &&
      !this.isSwimming &&
      this.skidTimer <= 0 &&
      this.rearTimer <= 0 &&
      Math.abs(this.angularVel) > 0.14
    ) {
      // Natural standstill pivot weight-shift hoof stepping
      this.lastBeatIndex = -1;
      const pivotCadence = 1.05 + Math.abs(this.angularVel) * 0.55;
      this.pivotStepPhase = (this.pivotStepPhase + pivotCadence * dt) % 1;
      const pivotBeat = Math.floor(this.pivotStepPhase * 4);
      if (pivotBeat !== this.lastPivotBeatIndex) {
        this.lastPivotBeatIndex = pivotBeat;
        hoofStrike = true;
        hoofIntensity = 0.26 + Math.min(0.16, Math.abs(this.angularVel) * 0.09);
      }
    } else {
      this.lastBeatIndex = -1;
      this.lastPivotBeatIndex = -1;
    }

    const swimRatio = Math.min(1, absSpd / HORSE_SWIM_MAX_SPEED);
    const targetPitch = !this.grounded
      ? THREE.MathUtils.clamp(this.jumpVel * 0.055, -0.35, 0.42)
      : this.isSwimming
      ? 0.06 + swimRatio * 0.06 + Math.sin(elapsed * 2.1) * 0.025
      : this.rearTimer > 0
      ? Math.sin((this.rearTimer / 1.25) * Math.PI) * 0.68
      : this.skidTimer > 0
      ? -0.22
      : THREE.MathUtils.clamp(slope * 0.65, -0.35, 0.35);
    this.pitch = THREE.MathUtils.damp(this.pitch, targetPitch, this.isSwimming ? 4.5 : 8, dt);

    // Inward Equestrian Body Banking: positive angularVel (left turn) -> positive rotation.z leans top inward (-X left),
    // proportional to angularVel * speed, clamped to ±0.20 rad, smoothly damped back to 0 on straightaways.
    const targetBankRoll = this.isSwimming
      ? THREE.MathUtils.clamp(this.angularVel * 0.11, -0.14, 0.14)
      : this.rearTimer > 0 || this.skidTimer > 0
      ? 0
      : THREE.MathUtils.clamp(this.angularVel * absSpd * 0.0125, -0.2, 0.2);
    const bankDamp = this.isSwimming ? 4.2 : Math.abs(targetBankRoll) < 0.005 ? 6.5 : 5.2;
    this.bankRoll = THREE.MathUtils.damp(this.bankRoll, targetBankRoll, bankDamp, dt);
    if (Math.abs(this.bankRoll) < 0.0005 && targetBankRoll === 0) {
      this.bankRoll = 0;
    }
    this.bank = this.bankRoll;

    // Head & Neck Flexion Leading the Turn: bends neckPivot.rotation.y smoothly into the corner ahead of the body (±0.26 rad)
    const normalizedAngVel = maxTurnRate > 0.05 ? this.angularVel / maxTurnRate : 0;
    const rawNeckLead =
      this.rearTimer > 0 || this.skidTimer > 0
        ? 0
        : (steerInput * 0.55 + normalizedAngVel * 0.65) * 0.26;
    const targetNeckYaw = THREE.MathUtils.clamp(rawNeckLead, -0.26, 0.26);
    this.neckTurnYaw = THREE.MathUtils.damp(this.neckTurnYaw, targetNeckYaw, 7.5, dt);

    this.animateRig(elapsed, absSpd);
    this.syncTransform();

    this.updateResult.hoofStrike = hoofStrike || landed;
    this.updateResult.hoofSurface = hoofSurface;
    this.updateResult.hoofIntensity = landed ? 1.35 : hoofIntensity;
    this.updateResult.skidDust = !this.isSwimming && this.skidTimer > 0.1;
    this.updateResult.landed = landed;
    return this.updateResult;
  }

  private animateRig(elapsed: number, absSpd: number) {
    const p = this.gaitPhase * Math.PI * 2;
    const moving = absSpd > 0.45 && this.rearTimer <= 0 && this.skidTimer <= 0;

    // Alert living ear twitches + smooth head & neck turn flexion leading the corner
    this.earLeft.rotation.x = -0.14 + Math.sin(elapsed * 2.1) * 0.08;
    this.earRight.rotation.x = -0.14 + Math.cos(elapsed * 1.7) * 0.08;
    this.neckPivot.rotation.y = this.neckTurnYaw;
    this.headPivot.rotation.y = this.neckTurnYaw * 0.42;
    this.headPivot.rotation.z = this.neckTurnYaw * 0.14;

    if (!this.grounded) {
      // Mid-air stallion leap pose: forelegs tucked high, hind legs extended!
      this.bodyPivot.position.y = 1.44;
      this.legs.fl.hip.rotation.x = -0.85;
      this.legs.fl.knee.rotation.x = 1.35;
      this.legs.fr.hip.rotation.x = -0.78;
      this.legs.fr.knee.rotation.x = 1.28;
      this.legs.bl.hip.rotation.x = 0.72;
      this.legs.bl.knee.rotation.x = -0.35;
      this.legs.br.hip.rotation.x = 0.66;
      this.legs.br.knee.rotation.x = -0.3;
      this.neckPivot.rotation.x = 0.18;
      return;
    }

    if (this.isSwimming) {
      const sp = this.swimPhase * Math.PI * 2;
      const swimRatio = Math.min(1, absSpd / HORSE_SWIM_MAX_SPEED);
      const swimAmp = 0.42 + swimRatio * 0.34;
      this.bodyPivot.position.y = 1.44 + Math.sin(sp) * 0.032;

      for (let i = 0; i < 4; i++) {
        const s = Math.sin(sp + SWIM_LEG_OFFSETS[i]);
        const c = Math.cos(sp + SWIM_LEG_OFFSETS[i]);
        const rig = this.legRigs[i];
        rig.hip.rotation.x = s * swimAmp + (i < 2 ? 0.18 : -0.14);
        rig.knee.rotation.x =
          i < 2 ? Math.max(0, c) * swimAmp * 1.05 + 0.18 : -Math.max(0, -c) * swimAmp * 0.85 - 0.12;
        rig.fetlock.rotation.x = -s * swimAmp * 0.42;
      }

      // Hold neck and head proudly raised clear above the river waterline
      this.neckPivot.rotation.x = 0.24 + Math.sin(sp + 0.4) * 0.055;
      this.headPivot.rotation.x = 0.16 + Math.cos(sp) * 0.045;
      this.tailUpper.rotation.x = 0.56 + swimRatio * 0.32 + Math.sin(elapsed * 2.8) * 0.08;
      this.tailLower.rotation.x = 0.36 + swimRatio * 0.24 + Math.cos(elapsed * 2.6) * 0.1;
      this.tailUpper.rotation.z = Math.sin(elapsed * 2.3) * 0.16;
      this.tailLower.rotation.z = Math.sin(elapsed * 2.3 - 0.5) * 0.14;
      return;
    }

    if (this.rearTimer > 0) {
      const r = Math.sin((this.rearTimer / 1.25) * Math.PI);
      this.bodyPivot.position.y = 1.44 + r * 0.38;
      this.legs.fl.hip.rotation.x = -r * 1.15;
      this.legs.fl.knee.rotation.x = r * 1.35;
      this.legs.fr.hip.rotation.x = -r * 0.95;
      this.legs.fr.knee.rotation.x = r * 1.15;
      this.legs.bl.hip.rotation.x = r * 0.42;
      this.legs.br.hip.rotation.x = r * 0.42;
      this.neckPivot.rotation.x = -r * 0.28;
    } else if (this.skidTimer > 0) {
      this.bodyPivot.position.y = 1.28;
      this.legs.fl.hip.rotation.x = -0.58;
      this.legs.fr.hip.rotation.x = -0.52;
      this.legs.bl.hip.rotation.x = -0.68;
      this.legs.br.hip.rotation.x = -0.64;
      this.legs.fl.knee.rotation.x = 0.15;
      this.legs.fr.knee.rotation.x = 0.15;
      this.legs.bl.knee.rotation.x = 0.55;
      this.legs.br.knee.rotation.x = 0.55;
      this.neckPivot.rotation.x = -0.2;
    } else if (moving) {
      const amp =
        this.gait === 'walk' ? 0.38 : this.gait === 'trot' ? 0.62 : this.gait === 'canter' ? 0.82 : 1.02;
      const bounce =
        this.gait === 'walk' ? 0.04 : this.gait === 'trot' ? 0.09 : this.gait === 'canter' ? 0.13 : 0.16;

      this.bodyPivot.position.y = 1.44 + Math.abs(Math.sin(p)) * bounce;

      const offsets =
        this.gait === 'trot'
          ? GAIT_OFFSETS_TROT
          : this.gait === 'canter'
          ? GAIT_OFFSETS_CANTER
          : this.gait === 'gallop'
          ? GAIT_OFFSETS_GALLOP
          : GAIT_OFFSETS_WALK;

      for (let i = 0; i < 4; i++) {
        const s = Math.sin(p + offsets[i]);
        const c = Math.cos(p + offsets[i]);
        const rig = this.legRigs[i];
        rig.hip.rotation.x = s * amp;
        rig.knee.rotation.x = i < 2 ? Math.max(0, c) * amp * 0.88 : -Math.max(0, -c) * amp * 0.68;
        rig.fetlock.rotation.x = -s * amp * 0.35;
      }

      this.neckPivot.rotation.x = Math.sin(p + 0.4) * (amp * 0.18);
      this.headPivot.rotation.x = Math.cos(p) * (amp * 0.12);
      this.tailUpper.rotation.x = 0.35 + amp * 0.32 + Math.sin(p * 2) * 0.1;
      this.tailLower.rotation.x = 0.25 + amp * 0.22 + Math.cos(p * 2) * 0.12;
      this.tailUpper.rotation.z = Math.sin(elapsed * 4.5) * 0.14 - this.bankRoll * 0.85;
    } else {
      const pivotBlend = THREE.MathUtils.clamp((Math.abs(this.angularVel) - 0.06) / 0.45, 0, 1);
      const breathe = Math.sin(elapsed * 1.7) * 0.015;
      if (pivotBlend > 0.01) {
        const pp = this.pivotStepPhase * Math.PI * 2;
        const weightShiftBob = Math.abs(Math.sin(pp)) * 0.028 * pivotBlend;
        this.bodyPivot.position.y = 1.44 + breathe * (1 - pivotBlend) + weightShiftBob;
        for (let i = 0; i < 4; i++) {
          const s = Math.sin(pp + GAIT_OFFSETS_WALK[i]);
          const c = Math.cos(pp + GAIT_OFFSETS_WALK[i]);
          const rig = this.legRigs[i];
          const stepAmp = (i < 2 ? 0.26 : 0.16) * pivotBlend;
          const targetHip = s * stepAmp;
          const targetKnee =
            i < 2 ? Math.max(0, c) * stepAmp * 1.15 : -Math.max(0, -c) * stepAmp * 0.8;
          const targetFetlock = -s * stepAmp * 0.32;
          rig.hip.rotation.x = THREE.MathUtils.lerp(rig.hip.rotation.x * 0.85, targetHip, pivotBlend);
          rig.knee.rotation.x = THREE.MathUtils.lerp(rig.knee.rotation.x * 0.85, targetKnee, pivotBlend);
          rig.fetlock.rotation.x = THREE.MathUtils.lerp(rig.fetlock.rotation.x * 0.85, targetFetlock, pivotBlend);
        }
      } else {
        this.bodyPivot.position.y = 1.44 + breathe;
        for (let i = 0; i < 4; i++) {
          const leg = this.legRigs[i];
          leg.hip.rotation.x *= 0.85;
          leg.knee.rotation.x *= 0.85;
          leg.fetlock.rotation.x *= 0.85;
        }
      }
      const careNod = this.careAnimTimer > 0 ? Math.sin(elapsed * 7.5) * 0.22 : 0;
      this.neckPivot.rotation.x = Math.sin(elapsed * 0.7) * 0.06 + careNod;
      this.headPivot.rotation.x = Math.sin(elapsed * 1.1) * 0.05 + careNod * 0.6;
      this.tailUpper.rotation.x = 0.15;
      this.tailLower.rotation.x = 0.08;
      this.tailUpper.rotation.z = Math.sin(elapsed * 2.1) * 0.22 - this.neckTurnYaw * 0.35;
      this.tailLower.rotation.z = Math.sin(elapsed * 2.1 - 0.6) * 0.18;
    }
  }

  syncTransform() {
    this.group.position.copy(this.position);
    this.group.rotation.y = this.heading;
    this.bodyPivot.rotation.x = this.pitch;
    this.bodyPivot.rotation.z = this.bankRoll;
  }

  getSaddleWorldPosition(target = new THREE.Vector3()): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return this.saddleAnchor.getWorldPosition(target);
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
