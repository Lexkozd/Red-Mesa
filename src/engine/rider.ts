import * as THREE from 'three';
import type { WeaponId } from './economy';
import {
  createFlowingCoatTail,
  createFlutedCylinder,
  createLatheProfile,
  createPinchedStetsonHat,
  createSculptedHumanHead,
  createSculptedTorso,
  createSculptedWesternBoot,
} from './highPolySculpt';
import { ColliderRegistry, WATER_LEVEL, groundHeightAt, waterDepthAt } from './terrain';
import type { MustangHorse } from './horse';
import type { ProceduralTextureSet } from './textures';
import type { BarberAppearance, EquippedSlot } from './types';

const RIDER_SWIM_DEPTH_THRESHOLD = 0.88;
const RIDER_SWIM_WATERLINE_OFFSET = 1.12;
const PUNCH_DURATION = 0.32;
const PUNCH_COOLDOWN = 0.34;
const COMBAT_GUARD_DURATION = 1.8;

export class RiderCharacter {
  group = new THREE.Group();
  private torsoGroup = new THREE.Group();
  private headGroup = new THREE.Group();
  private rightArm = new THREE.Group();
  private leftArm = new THREE.Group();
  private rightForearm = new THREE.Group();
  private leftForearm = new THREE.Group();
  private leftLeg = new THREE.Group();
  private rightLeg = new THREE.Group();
  private coatTailLeft!: THREE.Mesh;
  private coatTailRight!: THREE.Mesh;
  private blobShadow!: THREE.Mesh;
  private hatMat!: THREE.MeshStandardMaterial;
  private hatBandMat!: THREE.MeshStandardMaterial;
  private stubbleMesh!: THREE.Mesh;
  private fullBeardMesh!: THREE.Mesh;
  private mustacheGroup!: THREE.Group;
  private revolverGroup = new THREE.Group();
  private weaponMeshes!: Record<WeaponId, THREE.Group>;
  private muzzlePoint = new THREE.Object3D();
  muzzleFlashLight: THREE.PointLight;
  private muzzleAfterglowLight: THREE.PointLight;
  private muzzleFlashMesh: THREE.Group;

  position = new THREE.Vector3(-336.5, 0, 287.5);
  heading = -0.6;
  mounted = true;
  equippedSlot: EquippedSlot = 'fists';
  walkPhase = 0;
  jumpOffset = 0;
  jumpVel = 0;
  grounded = true;
  isSwimming = false;
  waterDepth = 0;

  private swimPhase = 0;
  private swimSpeed = 0;
  private swimPitch = 0;
  private moveVelX = 0;
  private moveVelZ = 0;
  private currentMoveSpeed = 0;
  private turnAngularVel = 0;
  private pivotPlantTimer = 0;
  private headTurnLead = 0;
  private bodyTurnLean = 0;
  private mountedBank = 0;
  private mountedPitch = 0;
  private readonly saddlePosTmp = new THREE.Vector3();

  // Dramatic 3D Ragdoll Physics when struck by moving Steam Train!
  ragdollTimer = 0;
  private ragdollVel = new THREE.Vector3();
  private ragdollSpin = new THREE.Vector3();
  private ragdollEuler = new THREE.Euler();

  private recoilKick = 0;
  private muzzleTimer = 0;
  private muzzleGlowTimer = 0;

  // Alternating Left Jab / Right Cross Western Punch & Boxing Guard state
  private punchTimer = 0;
  private punchCooldown = 0;
  private punchHand: 'left' | 'right' = 'left';
  private nextPunchHand: 'left' | 'right' = 'left';
  private combatGuardTimer = 0;
  private readonly punchResult: { hand: 'left' | 'right'; started: boolean } = {
    hand: 'left',
    started: false,
  };

  constructor(scene: THREE.Scene, textures?: ProceduralTextureSet) {
    this.position.y = groundHeightAt(this.position.x, this.position.z);

    const dusterMat = new THREE.MeshStandardMaterial({
      map: textures?.dusterCloth,
      color: textures ? '#ffffff' : '#4a3527',
      roughness: 0.86,
    });
    const vestMat = new THREE.MeshStandardMaterial({
      map: textures?.saddleLeather,
      normalMap: textures?.saddleLeatherNormal,
      color: '#34261e',
      roughness: 0.72,
    });
    const shirtMat = new THREE.MeshStandardMaterial({ color: '#cdc0aa', roughness: 0.88 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#2e2926', roughness: 0.88 });
    const bootMat = new THREE.MeshStandardMaterial({
      map: textures?.saddleLeather,
      color: '#281911',
      roughness: 0.56,
    });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#c48f6c', roughness: 0.68 });
    const stubbleMat = new THREE.MeshStandardMaterial({ color: '#453328', roughness: 0.92 });
    const hatMat = new THREE.MeshStandardMaterial({ color: '#1d1510', roughness: 0.82 });
    const bandanaMat = new THREE.MeshStandardMaterial({ color: '#8f291b', roughness: 0.88 });
    this.hatMat = hatMat;
    this.hatBandMat = new THREE.MeshStandardMaterial({ color: '#8f291b', roughness: 0.8 });
    const gunbeltMat = new THREE.MeshStandardMaterial({
      map: textures?.saddleLeather,
      color: '#3c2114',
      roughness: 0.6,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#d4a359',
      roughness: 0.3,
      metalness: 0.85,
    });
    const bluedSteelMat = new THREE.MeshStandardMaterial({
      color: '#3c3e42',
      roughness: 0.28,
      metalness: 0.88,
    });
    const walnutGripMat = new THREE.MeshStandardMaterial({ color: '#5b3119', roughness: 0.6 });

    // =========================================================================
    // ULTRA-HIGH-POLY ANATOMICAL TORSO, DUSTER COAT, CARTRIDGE GUNBELT & HOLSTER
    // =========================================================================
    this.torsoGroup.position.y = 0.94;
    this.group.add(this.torsoGroup);

    // Sculpted athletic torso core with pectoral fullness & waist taper
    const chest = new THREE.Mesh(createSculptedTorso(0.225, 0.168, 0.188, 0.6, 36), vestMat);
    chest.castShadow = true;
    chest.receiveShadow = true;
    this.torsoGroup.add(chest);

    // Broad sculpted shoulders + 36-segment duster coat shoulder capelet
    const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.116, 0.32, 16, 28), dusterMat);
    shoulders.rotation.z = Math.PI / 2;
    shoulders.position.set(0, 0.54, 0.01);
    shoulders.castShadow = true;
    this.torsoGroup.add(shoulders);

    const capelet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.21, 0.315, 0.225, 36, 6, true, -Math.PI * 0.74, Math.PI * 1.48),
      dusterMat
    );
    capelet.rotation.y = Math.PI;
    capelet.position.set(0, 0.48, 0.02);
    capelet.castShadow = true;
    this.torsoGroup.add(capelet);

    // Sculpted open duster coat lapels & upturned collar
    const lapelGeo = new THREE.CapsuleGeometry(0.065, 0.46, 12, 20);
    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(lapelGeo, dusterMat);
      lapel.scale.set(0.95, 1.0, 1.35);
      lapel.position.set(side * 0.185, 0.29, 0.035);
      lapel.rotation.y = side * 0.24;
      lapel.castShadow = true;
      this.torsoGroup.add(lapel);
    }

    const backCoat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.225, 0.285, 0.58, 32, 8, true, -Math.PI * 0.44, Math.PI * 0.88),
      dusterMat
    );
    backCoat.position.set(0, 0.29, 0.02);
    backCoat.castShadow = true;
    this.torsoGroup.add(backCoat);

    // Subdivided organic flowing split riding coat tails (12x18 cloth mesh)
    const tailGeo = createFlowingCoatTail(0.26, 0.58);
    const tailMat = new THREE.MeshStandardMaterial({
      map: textures?.dusterCloth,
      color: textures ? '#ffffff' : '#4a3527',
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    this.coatTailLeft = new THREE.Mesh(tailGeo, tailMat);
    this.coatTailLeft.position.set(-0.125, -0.19, 0.185);
    this.coatTailLeft.rotation.x = 0.24;
    this.coatTailRight = new THREE.Mesh(tailGeo, tailMat);
    this.coatTailRight.position.set(0.125, -0.19, 0.185);
    this.coatTailRight.rotation.x = 0.24;
    this.torsoGroup.add(this.coatTailLeft, this.coatTailRight);

    // Turned brass waistcoat buttons + brass pocket watch chain across vest
    const btnGeo = new THREE.SphereGeometry(0.014, 14, 12);
    for (let i = 0; i < 5; i++) {
      const btn = new THREE.Mesh(btnGeo, brassMat);
      btn.position.set(0, 0.12 + i * 0.088, -0.142);
      this.torsoGroup.add(btn);
    }
    const watchChainCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.01, 0.24, -0.145),
      new THREE.Vector3(0.075, 0.18, -0.148),
      new THREE.Vector3(0.135, 0.22, -0.12),
    ]);
    const watchChain = new THREE.Mesh(new THREE.TubeGeometry(watchChainCurve, 16, 0.0055, 8, false), brassMat);
    this.torsoGroup.add(watchChain);

    // Slung Leather Gunbelt with 14 individual Brass Cartridges, Engraved Buckle & Holster
    const gunbelt = new THREE.Mesh(new THREE.TorusGeometry(0.188, 0.028, 18, 48), gunbeltMat);
    gunbelt.rotation.x = Math.PI / 2 + 0.12;
    gunbelt.scale.set(1.12, 0.82, 1.0);
    gunbelt.position.set(0, 0.04, 0);
    this.torsoGroup.add(gunbelt);

    const bulletCaseGeo = new THREE.CylinderGeometry(0.0075, 0.008, 0.036, 12);
    const bulletTipGeo = new THREE.SphereGeometry(0.0075, 10, 8);
    for (let b = 0; b < 14; b++) {
      const ang = Math.PI * 0.2 + (b / 13) * Math.PI * 1.6;
      const bx = Math.sin(ang) * 0.228;
      const bz = Math.cos(ang) * 0.172;
      const casing = new THREE.Mesh(bulletCaseGeo, brassMat);
      casing.position.set(bx, 0.042 + bz * 0.12, bz);
      const tip = new THREE.Mesh(bulletTipGeo, bluedSteelMat);
      tip.position.set(bx, 0.062 + bz * 0.12, bz);
      this.torsoGroup.add(casing, tip);
    }

    const buckleFrame = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.009, 12, 24), brassMat);
    buckleFrame.scale.set(1.2, 0.85, 1.0);
    buckleFrame.position.set(0, 0.03, -0.17);
    this.torsoGroup.add(buckleFrame);

    const holsterGeo = createLatheProfile(
      [
        [0.022, -0.13],
        [0.032, -0.05],
        [0.046, 0.06],
        [0.052, 0.12],
      ],
      24
    );
    const holster = new THREE.Mesh(holsterGeo, gunbeltMat);
    holster.scale.set(0.85, 1.0, 1.25);
    holster.position.set(0.225, -0.065, -0.02);
    holster.rotation.z = -0.14;
    this.torsoGroup.add(holster);

    // Sculpted Knotted Crimson Trail Bandana
    const scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.042, 18, 36), bandanaMat);
    scarfRing.rotation.x = Math.PI / 2;
    scarfRing.position.set(0, 0.62, 0);
    const scarfTriangle = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.19, 20), bandanaMat);
    scarfTriangle.scale.set(1.0, 1.0, 0.45);
    scarfTriangle.rotation.x = Math.PI;
    scarfTriangle.position.set(0, 0.51, -0.115);
    this.torsoGroup.add(scarfRing, scarfTriangle);

    // =========================================================================
    // ULTRA-HIGH-POLY SCULPTED HEAD, EYES, EARS, BEARD STYLES & PINCHED STETSON HAT
    // =========================================================================
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.078, 0.145, 24), skinMat);
    neck.position.set(0, 0.66, 0);
    this.torsoGroup.add(neck);

    this.headGroup.position.set(0, 0.79, -0.01);
    this.torsoGroup.add(this.headGroup);

    const head = new THREE.Mesh(createSculptedHumanHead(0.138, 36), skinMat);
    head.castShadow = true;
    this.headGroup.add(head);

    // Sculpted human ears, expressive eyes & furrowed eyebrows
    const earGeo = new THREE.TorusGeometry(0.022, 0.0085, 10, 18, Math.PI * 1.4);
    const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: '#e6dfd4', roughness: 0.18 });
    const pupilMat = new THREE.MeshStandardMaterial({ color: '#1b1410', roughness: 0.08 });
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, skinMat);
      ear.rotation.y = side * (Math.PI / 2);
      ear.position.set(side * 0.118, 0.0, 0.01);
      this.headGroup.add(ear);

      const eyeWhite = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 12), eyeWhiteMat);
      eyeWhite.position.set(side * 0.044, 0.014, -0.116);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.009, 14, 12), pupilMat);
      pupil.position.set(side * 0.044, 0.014, -0.128);
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.006, 0.032, 6, 10), stubbleMat);
      brow.rotation.z = Math.PI / 2 - side * 0.12;
      brow.position.set(side * 0.045, 0.036, -0.124);
      this.headGroup.add(eyeWhite, pupil, brow);
    }

    // Barber Style 1: Rugged Sculpted Stubble
    this.stubbleMesh = new THREE.Mesh(new THREE.SphereGeometry(0.106, 26, 20), stubbleMat);
    this.stubbleMesh.scale.set(0.92, 0.85, 0.92);
    this.stubbleMesh.position.set(0, -0.07, -0.025);
    this.headGroup.add(this.stubbleMesh);

    // Barber Style 2: Full Layered Outlaw Beard
    this.fullBeardMesh = new THREE.Mesh(
      createLatheProfile(
        [
          [0.004, -0.12],
          [0.055, -0.09],
          [0.098, -0.02],
          [0.114, 0.06],
          [0.095, 0.1],
        ],
        28
      ),
      stubbleMat
    );
    this.fullBeardMesh.scale.set(0.94, 1.0, 0.92);
    this.fullBeardMesh.position.set(0, -0.125, -0.042);
    this.fullBeardMesh.visible = false;
    this.headGroup.add(this.fullBeardMesh);

    // Barber Style 3: Curved Frontier Handlebar Mustache
    this.mustacheGroup = new THREE.Group();
    this.mustacheGroup.position.set(0, -0.042, -0.126);
    for (const side of [-1, 1]) {
      const mCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.004, 0.002),
        new THREE.Vector3(side * 0.028, 0.002, -0.004),
        new THREE.Vector3(side * 0.058, -0.018, 0.006),
        new THREE.Vector3(side * 0.072, -0.005, 0.012),
      ]);
      const m = new THREE.Mesh(new THREE.TubeGeometry(mCurve, 16, 0.013, 12, false), stubbleMat);
      this.mustacheGroup.add(m);
    }
    this.mustacheGroup.visible = false;
    this.headGroup.add(this.mustacheGroup);

    const nose = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.036, 10, 16), skinMat);
    nose.rotation.x = -0.35;
    nose.position.set(0, -0.004, -0.132);
    this.headGroup.add(nose);

    // Ultra-High-Poly 48-Segment Pinched Cattleman Stetson Cowboy Hat!
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.1, 0);
    hatGroup.rotation.x = 0.06;
    this.headGroup.add(hatGroup);

    const { brimGeo, crownGeo, bandGeo } = createPinchedStetsonHat(0.365, 0.168, 0.195, 48);
    const brim = new THREE.Mesh(brimGeo, hatMat);
    brim.castShadow = true;
    const crown = new THREE.Mesh(crownGeo, hatMat);
    crown.castShadow = true;
    const hatBand = new THREE.Mesh(bandGeo, this.hatBandMat);
    hatGroup.add(brim, crown, hatBand);

    // =========================================================================
    // ULTRA-HIGH-POLY SCULPTED ARMS, LEATHER GLOVES & 4 MUSEUM-GRADE WEAPONS
    // =========================================================================
    const gloveMat = new THREE.MeshStandardMaterial({
      map: textures?.saddleLeather,
      color: '#342217',
      roughness: 0.65,
    });
    const buildSculptedArm = (armGroup: THREE.Group, forearmGroup: THREE.Group, sx: number) => {
      armGroup.position.set(sx, 0.53, 0);
      this.torsoGroup.add(armGroup);

      const upperSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.22, 14, 24), dusterMat);
      upperSleeve.position.y = -0.14;
      upperSleeve.castShadow = true;
      armGroup.add(upperSleeve);

      forearmGroup.position.set(0, -0.25, 0);
      armGroup.add(forearmGroup);

      const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.21, 14, 24), dusterMat);
      forearm.position.y = -0.11;
      forearm.castShadow = true;
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.053, 0.065, 22), shirtMat);
      cuff.position.y = -0.225;
      const palm = new THREE.Mesh(new THREE.SphereGeometry(0.044, 20, 16), gloveMat);
      palm.scale.set(0.85, 1.05, 1.12);
      palm.position.y = -0.28;
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.032, 8, 12), gloveMat);
      thumb.position.set(-Math.sign(sx) * 0.035, -0.285, -0.025);
      thumb.rotation.z = Math.sign(sx) * 0.45;
      forearmGroup.add(forearm, cuff, palm, thumb);
    };
    buildSculptedArm(this.leftArm, this.leftForearm, -0.27);
    buildSculptedArm(this.rightArm, this.rightForearm, 0.27);

    // 4 Distinct Ultra-High-Poly 3D Western Weapons (counter-rotated so barrel points dead-level along -Z!)
    this.revolverGroup.position.set(0, -0.28, -0.02);
    this.revolverGroup.rotation.x = -Math.PI * 0.48;
    this.revolverGroup.visible = false;
    this.rightForearm.add(this.revolverGroup);

    // 1. SCHOFIELD .45 TOP-BREAK REVOLVER (fluted 6-chamber cylinder, rib, hammer, trigger, grip)
    const schofieldGrp = new THREE.Group();
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.35, 28), bluedSteelMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.046, -0.175);
    const topRib = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.34), bluedSteelMat);
    topRib.position.set(0, 0.062, -0.17);
    const ejectorRod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.26, 20), bluedSteelMat);
    ejectorRod.rotation.x = Math.PI / 2;
    ejectorRod.position.set(0, 0.022, -0.145);
    const frontSight = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.026, 12), brassMat);
    frontSight.scale.set(0.45, 1.0, 1.8);
    frontSight.position.set(0, 0.074, -0.325);
    const cylinder = new THREE.Mesh(createFlutedCylinder(0.037, 0.098, 6), bluedSteelMat);
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0.036, -0.01);
    const frame = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.095, 10, 18), bluedSteelMat);
    frame.rotation.x = Math.PI / 2;
    frame.scale.set(0.88, 1.0, 1.65);
    frame.position.set(0, 0.032, 0.018);
    const hammer = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.032, 8, 12), brassMat);
    hammer.position.set(0, 0.068, 0.056);
    hammer.rotation.x = -0.65;
    const triggerGuard = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.0055, 14, 28), brassMat);
    triggerGuard.rotation.y = Math.PI / 2;
    triggerGuard.position.set(0, -0.018, 0.015);
    const trigger = new THREE.Mesh(new THREE.CapsuleGeometry(0.004, 0.022, 6, 10), bluedSteelMat);
    trigger.position.set(0, -0.014, 0.02);
    trigger.rotation.x = 0.28;
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.1, 14, 22), walnutGripMat);
    grip.scale.set(0.76, 1.0, 1.15);
    grip.position.set(0, -0.05, 0.076);
    grip.rotation.x = 0.42;
    const buttCap = new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 12), brassMat);
    buttCap.scale.set(0.76, 0.5, 1.15);
    buttCap.position.set(0, -0.105, 0.105);
    schofieldGrp.add(barrel, topRib, ejectorRod, frontSight, cylinder, frame, hammer, triggerGuard, trigger, grip, buttCap);

    // 2. VOLCANIC REPEATING PISTOL (octagonal barrel, tube mag, brass receiver, ring lever)
    const volcanicGrp = new THREE.Group();
    const vBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.44, 8), bluedSteelMat);
    vBarrel.rotation.x = Math.PI / 2;
    vBarrel.position.set(0, 0.054, -0.21);
    const vTubeMag = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.4, 22), bluedSteelMat);
    vTubeMag.rotation.x = Math.PI / 2;
    vTubeMag.position.set(0, 0.026, -0.19);
    const vFrame = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.13, 12, 20), brassMat);
    vFrame.rotation.x = Math.PI / 2;
    vFrame.scale.set(0.84, 1.0, 1.55);
    vFrame.position.set(0, 0.036, 0.01);
    const vLever = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 14, 28), brassMat);
    vLever.rotation.y = Math.PI / 2;
    vLever.scale.set(1.35, 0.85, 1.0);
    vLever.position.set(0, -0.02, 0.025);
    const vHammer = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.034, 8, 12), bluedSteelMat);
    vHammer.position.set(0, 0.072, 0.075);
    vHammer.rotation.x = -0.6;
    const vGrip = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.105, 14, 22), walnutGripMat);
    vGrip.scale.set(0.78, 1.0, 1.15);
    vGrip.position.set(0, -0.052, 0.092);
    vGrip.rotation.x = 0.4;
    volcanicGrp.add(vBarrel, vTubeMag, vFrame, vLever, vHammer, vGrip);
    volcanicGrp.visible = false;

    // 3. DOUBLE-BARREL COACH SHOTGUN (twin 28-seg barrels, bead sight, twin hammers, curved stock)
    const shotgunGrp = new THREE.Group();
    for (const bx of [-0.022, 0.022]) {
      const sb = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.7, 28), bluedSteelMat);
      sb.rotation.x = Math.PI / 2;
      sb.position.set(bx, 0.052, -0.31);
      const sHam = new THREE.Mesh(new THREE.CapsuleGeometry(0.007, 0.028, 8, 12), brassMat);
      sHam.position.set(bx * 0.9, 0.082, 0.055);
      sHam.rotation.x = -0.5;
      shotgunGrp.add(sb, sHam);
    }
    const sRib = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.012, 0.68), bluedSteelMat);
    sRib.position.set(0, 0.068, -0.3);
    const sBead = new THREE.Mesh(new THREE.SphereGeometry(0.007, 12, 10), brassMat);
    sBead.position.set(0, 0.078, -0.64);
    const sReceiver = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.09, 12, 20), brassMat);
    sReceiver.rotation.x = Math.PI / 2;
    sReceiver.scale.set(1.1, 1.0, 1.15);
    sReceiver.position.set(0, 0.042, 0.02);
    const sForend = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.24, 14, 22), walnutGripMat);
    sForend.rotation.x = Math.PI / 2;
    sForend.scale.set(1.05, 1.0, 0.72);
    sForend.position.set(0, 0.022, -0.18);
    const sGuard = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 12, 24), bluedSteelMat);
    sGuard.rotation.y = Math.PI / 2;
    sGuard.scale.set(1.4, 0.78, 1.0);
    sGuard.position.set(0, -0.016, 0.04);
    const sStock = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.3, 14, 22), walnutGripMat);
    sStock.rotation.x = Math.PI / 2 + 0.18;
    sStock.scale.set(0.66, 1.0, 1.32);
    sStock.position.set(0, -0.005, 0.19);
    shotgunGrp.add(sRib, sBead, sReceiver, sForend, sGuard, sStock);
    shotgunGrp.visible = false;

    // 4. WINCHESTER 1873 LEVER-ACTION REPEATER (octagonal barrel, full mag tube, brass bands, lever)
    const winchesterGrp = new THREE.Group();
    const wBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.94, 8), bluedSteelMat);
    wBarrel.rotation.x = Math.PI / 2;
    wBarrel.position.set(0, 0.058, -0.45);
    const wMag = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.84, 24), bluedSteelMat);
    wMag.rotation.x = Math.PI / 2;
    wMag.position.set(0, 0.032, -0.4);
    const wSight = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.022, 10), brassMat);
    wSight.position.set(0, 0.078, -0.89);
    for (const bz of [-0.34, -0.78]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 10, 22), brassMat);
      band.scale.set(0.88, 1.35, 1.0);
      band.position.set(0, 0.044, bz);
      winchesterGrp.add(band);
    }
    const wForend = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.28, 12, 20), walnutGripMat);
    wForend.rotation.x = Math.PI / 2;
    wForend.position.set(0, 0.034, -0.22);
    const wReceiver = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.16, 12, 20), brassMat);
    wReceiver.rotation.x = Math.PI / 2;
    wReceiver.scale.set(0.76, 1.0, 1.38);
    wReceiver.position.set(0, 0.044, 0.01);
    const wLever = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.0065, 14, 28), bluedSteelMat);
    wLever.rotation.y = Math.PI / 2;
    wLever.scale.set(1.65, 0.68, 1.0);
    wLever.position.set(0, -0.012, 0.055);
    const wStock = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.34, 14, 22), walnutGripMat);
    wStock.rotation.x = Math.PI / 2 + 0.14;
    wStock.scale.set(0.62, 1.0, 1.35);
    wStock.position.set(0, 0.0, 0.24);
    winchesterGrp.add(wBarrel, wMag, wSight, wForend, wReceiver, wLever, wStock);
    winchesterGrp.visible = false;

    this.weaponMeshes = {
      schofield: schofieldGrp,
      volcanic: volcanicGrp,
      coach_shotgun: shotgunGrp,
      winchester: winchesterGrp,
    };
    this.revolverGroup.add(schofieldGrp, volcanicGrp, shotgunGrp, winchesterGrp);
    // Start unarmed ('fists') with all firearm meshes cleanly holstered/hidden
    schofieldGrp.visible = false;

    this.muzzlePoint.position.set(0, 0.05, -0.38);
    this.revolverGroup.add(this.muzzlePoint);

    // Volumetric Multi-Petal Star Muzzle Flash + Dual Physically-Based Gunfire PointLights!
    this.muzzleFlashMesh = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({ color: '#fffbe6' });
    const petalMat = new THREE.MeshBasicMaterial({
      color: '#ff9d2e',
      transparent: true,
      opacity: 0.9,
    });
    const flashCore = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), coreMat);
    const forwardJet = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.52, 10), petalMat);
    forwardJet.rotation.x = -Math.PI / 2;
    forwardJet.position.z = -0.24;
    this.muzzleFlashMesh.add(flashCore, forwardJet);
    for (let p = 0; p < 4; p++) {
      const sideJet = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.28, 8), petalMat);
      const a = (p / 4) * Math.PI * 2 + Math.PI / 4;
      sideJet.rotation.z = a;
      sideJet.position.set(Math.cos(a) * 0.12, Math.sin(a) * 0.12, -0.05);
      this.muzzleFlashMesh.add(sideJet);
    }
    this.muzzleFlashMesh.position.copy(this.muzzlePoint.position);
    this.muzzleFlashMesh.visible = false;
    this.revolverGroup.add(this.muzzleFlashMesh);

    // High-intensity physically-based dynamic muzzle flash light illuminating walls, ground, horse & NPCs!
    this.muzzleFlashLight = new THREE.PointLight('#ffe09c', 0, 44, 1.45);
    this.muzzleFlashLight.position.copy(this.muzzlePoint.position);
    this.revolverGroup.add(this.muzzleFlashLight);

    // Warm lingering gunpowder ember afterglow light
    this.muzzleAfterglowLight = new THREE.PointLight('#ff6e24', 0, 26, 1.6);
    this.muzzleAfterglowLight.position.copy(this.muzzlePoint.position);
    this.revolverGroup.add(this.muzzleAfterglowLight);

    // =========================================================================
    // ULTRA-HIGH-POLY TROUSERS & SCULPTED WESTERN RIDING BOOTS WITH 8-SPOKE SPURS
    // =========================================================================
    const { shaftGeo, footGeo, heelGeo } = createSculptedWesternBoot(28);
    const spurBandGeo = new THREE.TorusGeometry(0.064, 0.008, 10, 24, Math.PI * 1.15);
    spurBandGeo.rotateX(Math.PI / 2);
    spurBandGeo.rotateY(Math.PI * 0.42);
    const rowelSpokeGeo = new THREE.CylinderGeometry(0.0028, 0.0028, 0.044, 6);

    const makeLeg = (x: number) => {
      const leg = new THREE.Group();
      leg.position.set(x, 0.92, 0);
      this.group.add(leg);

      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.089, 0.44, 16, 26), pantsMat);
      thigh.position.y = -0.28;
      thigh.castShadow = true;
      leg.add(thigh);

      const bootShaft = new THREE.Mesh(shaftGeo, bootMat);
      bootShaft.position.set(0, -0.88, 0);
      bootShaft.castShadow = true;
      leg.add(bootShaft);

      const bootFoot = new THREE.Mesh(footGeo, bootMat);
      bootFoot.position.set(0, -0.875, -0.02);
      bootFoot.castShadow = true;
      leg.add(bootFoot);

      const bootHeel = new THREE.Mesh(heelGeo, bootMat);
      bootHeel.position.set(0, -0.925, 0.026);
      leg.add(bootHeel);

      // Detailed brass heel band + 8-spoke spinning rowel spur!
      const spurBand = new THREE.Mesh(spurBandGeo, brassMat);
      spurBand.position.set(0, -0.86, 0.01);
      leg.add(spurBand);

      const rowelHub = new THREE.Group();
      rowelHub.position.set(0, -0.86, 0.095);
      for (let sp = 0; sp < 4; sp++) {
        const spoke = new THREE.Mesh(rowelSpokeGeo, brassMat);
        spoke.rotation.x = (sp * Math.PI) / 4;
        rowelHub.add(spoke);
      }
      leg.add(rowelHub);

      return leg;
    };
    this.leftLeg = makeLeg(-0.13);
    this.rightLeg = makeLeg(0.13);

    // Lightweight planar soft blob shadow (shown on-foot when real-time shadows are Off!)
    const blobCanvas = document.createElement('canvas');
    blobCanvas.width = 64;
    blobCanvas.height = 64;
    const bCtx = blobCanvas.getContext('2d')!;
    const grad = bCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(14, 10, 7, 0.54)');
    grad.addColorStop(0.65, 'rgba(14, 10, 7, 0.22)');
    grad.addColorStop(1, 'rgba(14, 10, 7, 0)');
    bCtx.fillStyle = grad;
    bCtx.fillRect(0, 0, 64, 64);
    const blobTex = new THREE.CanvasTexture(blobCanvas);
    const blobGeo = new THREE.PlaneGeometry(1.05, 1.05);
    blobGeo.rotateX(-Math.PI / 2);
    const blobMat = new THREE.MeshBasicMaterial({
      map: blobTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.blobShadow = new THREE.Mesh(blobGeo, blobMat);
    this.blobShadow.position.y = 0.04;
    this.blobShadow.visible = false;
    this.group.add(this.blobShadow);

    this.group.rotation.order = 'YXZ';
    scene.add(this.group);
  }

  setBlobShadowVisible(visible: boolean) {
    this.blobShadow.visible = visible && !this.mounted;
  }

  setAppearance(appearance: BarberAppearance) {
    this.stubbleMesh.visible = appearance.beard === 'stubble';
    this.fullBeardMesh.visible = appearance.beard === 'full_beard';
    this.mustacheGroup.visible = appearance.beard === 'mustache';
    if (appearance.hat === 'black_stetson') {
      this.hatMat.color.set('#1d1510');
      this.hatBandMat.color.set('#8f291b');
    } else if (appearance.hat === 'tan_rancher') {
      this.hatMat.color.set('#b8956a');
      this.hatBandMat.color.set('#3b2416');
    } else {
      // Cavalry Slouch Hat
      this.hatMat.color.set('#2c3547');
      this.hatBandMat.color.set('#d4a359');
    }
  }

  private resetArmRig() {
    this.leftArm.position.z = 0;
    this.rightArm.position.z = 0;
    this.leftForearm.rotation.set(0, 0, 0);
    this.rightForearm.rotation.set(0, 0, 0);
  }

  setWeaponVisual(slot: EquippedSlot) {
    this.equippedSlot = slot;
    if (slot === 'fists') {
      this.revolverGroup.visible = false;
      this.weaponMeshes.schofield.visible = false;
      this.weaponMeshes.volcanic.visible = false;
      this.weaponMeshes.winchester.visible = false;
      this.weaponMeshes.coach_shotgun.visible = false;
      this.muzzleFlashMesh.visible = false;
      this.muzzleFlashLight.intensity = 0;
      this.muzzleAfterglowLight.intensity = 0;
      this.muzzleTimer = 0;
      this.muzzleGlowTimer = 0;
      return;
    }

    this.punchTimer = 0;
    this.combatGuardTimer = 0;
    this.weaponMeshes.schofield.visible = slot === 'schofield';
    this.weaponMeshes.volcanic.visible = slot === 'volcanic';
    this.weaponMeshes.winchester.visible = slot === 'winchester';
    this.weaponMeshes.coach_shotgun.visible = slot === 'coach_shotgun';
    const muzzleZ =
      slot === 'winchester' ? -0.92 : slot === 'coach_shotgun' ? -0.68 : slot === 'volcanic' ? -0.44 : -0.38;
    this.muzzlePoint.position.set(0, 0.05, muzzleZ);
    this.muzzleFlashMesh.position.copy(this.muzzlePoint.position);
    this.muzzleFlashLight.position.copy(this.muzzlePoint.position);
    this.muzzleAfterglowLight.position.copy(this.muzzlePoint.position);
    this.revolverGroup.visible = !this.mounted && !this.isSwimming && this.ragdollTimer <= 0;
  }

  setEquippedWeapon(weaponId: WeaponId) {
    this.setWeaponVisual(weaponId);
  }

  triggerPunch(): { hand: 'left' | 'right'; started: boolean } {
    if (
      this.equippedSlot !== 'fists' ||
      this.mounted ||
      this.isSwimming ||
      this.ragdollTimer > 0 ||
      this.punchCooldown > 0
    ) {
      this.punchResult.hand = this.punchHand;
      this.punchResult.started = false;
      return this.punchResult;
    }
    const hand: 'left' | 'right' = this.combatGuardTimer > 0 ? this.nextPunchHand : 'left';
    this.punchHand = hand;
    this.nextPunchHand = hand === 'left' ? 'right' : 'left';
    this.punchTimer = PUNCH_DURATION;
    this.punchCooldown = PUNCH_COOLDOWN;
    this.combatGuardTimer = COMBAT_GUARD_DURATION;
    this.punchResult.hand = hand;
    this.punchResult.started = true;
    return this.punchResult;
  }

  triggerJump(): boolean {
    if (this.mounted || !this.grounded || this.isSwimming || this.ragdollTimer > 0) return false;
    this.grounded = false;
    this.jumpVel = 6.9;
    return true;
  }

  private resetTurningState() {
    this.moveVelX = 0;
    this.moveVelZ = 0;
    this.currentMoveSpeed = 0;
    this.turnAngularVel = 0;
    this.pivotPlantTimer = 0;
    this.headTurnLead = 0;
    this.bodyTurnLean = 0;
    this.mountedBank = 0;
    this.mountedPitch = 0;
    this.torsoGroup.rotation.z = 0;
  }

  triggerRagdoll(impulseX: number, impulseY: number, impulseZ: number) {
    this.mounted = false;
    this.resetTurningState();
    this.ragdollTimer = 2.4;
    this.ragdollVel.set(impulseX, impulseY, impulseZ);
    this.ragdollSpin.set(
      (Math.random() > 0.5 ? 1 : -1) * (6.5 + Math.random() * 4),
      (Math.random() - 0.5) * 9,
      (Math.random() > 0.5 ? 1 : -1) * (5.5 + Math.random() * 3.5)
    );
    this.ragdollEuler.set(0, this.heading, 0);
  }

  updateBoardingWalk(dt: number, pos: THREE.Vector3, heading: number, climbing = false) {
    this.mounted = false;
    this.isSwimming = false;
    this.waterDepth = 0;
    this.ragdollTimer = 0;
    this.resetTurningState();
    this.position.copy(pos);
    this.heading = heading;
    this.group.position.copy(pos);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(0, heading, 0);
    this.walkPhase += dt * (climbing ? 9.5 : 8.2);
    const swing = Math.sin(this.walkPhase) * (climbing ? 0.68 : 0.56);
    this.leftLeg.rotation.set(swing + (climbing ? -0.18 : 0), 0, 0);
    this.rightLeg.rotation.set(-swing + (climbing ? -0.18 : 0), 0, 0);
    this.leftArm.rotation.set(-swing * 0.72 + (climbing ? 0.35 : 0), 0, 0.08);
    this.rightArm.rotation.set(swing * 0.72 + (climbing ? 0.35 : 0), 0, -0.08);
    this.torsoGroup.position.y = 0.94 + Math.abs(Math.cos(this.walkPhase)) * 0.045;
    this.torsoGroup.rotation.x = climbing ? -0.14 : -0.06;
    this.torsoGroup.rotation.y = 0;
    this.headGroup.rotation.set(0, Math.sin(this.walkPhase * 0.5) * 0.08, 0);
    this.coatTailLeft.rotation.x = 0.24 + Math.abs(swing) * 0.36;
    this.coatTailRight.rotation.x = 0.24 + Math.abs(swing) * 0.36;
    this.punchTimer = 0;
    this.combatGuardTimer = 0;
    this.resetArmRig();
    this.revolverGroup.visible = false;
  }

  updateBoarded(pos: THREE.Vector3, heading: number, elapsed = 0, speedRatio = 0.5) {
    this.mounted = false;
    this.isSwimming = false;
    this.waterDepth = 0;
    this.ragdollTimer = 0;
    this.resetTurningState();
    this.position.copy(pos);
    this.heading = heading;
    this.group.position.copy(pos);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(0, heading, 0);
    this.leftLeg.rotation.set(0, 0, -0.05);
    this.rightLeg.rotation.set(0, 0, 0.05);
    // Natural rail-side stance with subtle frontier breeze & coat flutter
    this.leftArm.rotation.set(0.32, 0.08, 0.1);
    this.rightArm.rotation.set(0.32, -0.08, -0.1);
    this.torsoGroup.position.y = 0.94 + Math.sin(elapsed * 2.2) * 0.015;
    this.torsoGroup.rotation.x = -0.03;
    this.torsoGroup.rotation.y = Math.sin(elapsed * 0.45) * 0.14;
    this.headGroup.rotation.set(0, Math.sin(elapsed * 0.65) * 0.28, 0);
    const flutter = 0.18 + speedRatio * 0.46;
    this.coatTailLeft.rotation.x = flutter + Math.sin(elapsed * 10.5) * 0.08 * speedRatio;
    this.coatTailRight.rotation.x = flutter + Math.cos(elapsed * 11.2) * 0.08 * speedRatio;
    this.punchTimer = 0;
    this.combatGuardTimer = 0;
    this.resetArmRig();
    this.revolverGroup.visible = false;
  }

  triggerShotVisual() {
    if (this.equippedSlot === 'fists') return;
    this.recoilKick = 0.22;
    this.muzzleTimer = 0.095;
    this.muzzleGlowTimer = 0.22;
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashMesh.rotation.set(0, 0, Math.random() * Math.PI * 2);
    const s = 0.88 + Math.random() * 0.35;
    this.muzzleFlashMesh.scale.set(s, s, s * 1.15);
    this.muzzleFlashLight.intensity = 42.0;
    this.muzzleAfterglowLight.intensity = 15.0;
  }

  getMuzzleFlashNormalized(): number {
    return Math.max(this.muzzleTimer / 0.095, (this.muzzleGlowTimer / 0.22) * 0.48);
  }

  getMuzzleWorldPosition(target = new THREE.Vector3()): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return this.muzzlePoint.getWorldPosition(target);
  }

  update(
    dt: number,
    elapsed: number,
    horse: MustangHorse,
    cameraHeading: number,
    input: {
      forward: boolean;
      backward: boolean;
      left: boolean;
      right: boolean;
      sprintHeld: boolean;
      aiming: boolean;
      duelStance: boolean;
    },
    colliders: ColliderRegistry
  ) {
    this.recoilKick = THREE.MathUtils.damp(this.recoilKick, 0, 14, dt);
    if (this.punchCooldown > 0) {
      this.punchCooldown = Math.max(0, this.punchCooldown - dt);
    }
    if (this.muzzleTimer > 0) {
      this.muzzleTimer = Math.max(0, this.muzzleTimer - dt);
      const t = this.muzzleTimer / 0.095;
      this.muzzleFlashLight.intensity = 42.0 * t * t;
      this.muzzleFlashMesh.scale.setScalar(0.55 + 0.75 * t);
      if (this.muzzleTimer <= 0) {
        this.muzzleFlashMesh.visible = false;
        this.muzzleFlashLight.intensity = 0;
      }
    }
    if (this.muzzleGlowTimer > 0) {
      this.muzzleGlowTimer = Math.max(0, this.muzzleGlowTimer - dt);
      const gt = this.muzzleGlowTimer / 0.22;
      this.muzzleAfterglowLight.intensity = 15.0 * gt * gt;
    }

    // Dramatic 3D Train-Impact Ragdoll Tumble & Bounce Physics!
    if (this.ragdollTimer > 0) {
      this.ragdollTimer = Math.max(0, this.ragdollTimer - dt);
      this.ragdollVel.y -= 21 * dt;
      this.position.addScaledVector(this.ragdollVel, dt);
      const floorY = groundHeightAt(this.position.x, this.position.z, this.position.y);
      const ragDepth = waterDepthAt(this.position.x, this.position.z, this.position.y);
      const supportY = ragDepth > RIDER_SWIM_DEPTH_THRESHOLD
        ? Math.max(floorY + 0.32, WATER_LEVEL - RIDER_SWIM_WATERLINE_OFFSET)
        : floorY + 0.32;
      if (this.position.y <= supportY) {
        this.position.y = supportY;
        if (this.ragdollVel.y < -2.2 && ragDepth <= RIDER_SWIM_DEPTH_THRESHOLD) {
          this.ragdollVel.y = -this.ragdollVel.y * 0.38;
        } else {
          this.ragdollVel.y = 0;
        }
        this.ragdollVel.x *= Math.max(0, 1 - dt * 4.5);
        this.ragdollVel.z *= Math.max(0, 1 - dt * 4.5);
        this.ragdollSpin.multiplyScalar(Math.max(0, 1 - dt * 5.0));
      }
      this.ragdollEuler.x += this.ragdollSpin.x * dt;
      this.ragdollEuler.y += this.ragdollSpin.y * dt;
      this.ragdollEuler.z += this.ragdollSpin.z * dt;
      this.group.position.copy(this.position);
      this.group.rotation.copy(this.ragdollEuler);
      // Flailing limbs during ragdoll launch
      this.punchTimer = 0;
      this.combatGuardTimer = 0;
      this.resetArmRig();
      this.leftArm.rotation.set(-2.1, 0.3, -0.6);
      this.rightArm.rotation.set(-1.8, -0.3, 0.7);
      this.leftLeg.rotation.set(0.7, 0, -0.25);
      this.rightLeg.rotation.set(-0.65, 0, 0.25);
      this.revolverGroup.visible = false;
      this.waterDepth =
        this.position.y < WATER_LEVEL ? waterDepthAt(this.position.x, this.position.z, this.position.y) : 0;
      this.isSwimming = this.waterDepth > RIDER_SWIM_DEPTH_THRESHOLD;
      if (this.ragdollTimer === 0) {
        this.group.rotation.order = 'YXZ';
        this.group.rotation.set(0, this.heading, 0);
        const recFloor = groundHeightAt(this.position.x, this.position.z, this.position.y);
        const recDepth = waterDepthAt(this.position.x, this.position.z, this.position.y);
        this.isSwimming = recDepth > RIDER_SWIM_DEPTH_THRESHOLD;
        this.position.y = this.isSwimming
          ? Math.max(recFloor, WATER_LEVEL - RIDER_SWIM_WATERLINE_OFFSET)
          : recFloor;
        this.grounded = true;
        this.jumpOffset = 0;
        this.jumpVel = 0;
      }
      return;
    }

    if (this.mounted) {
      const saddlePos = horse.getSaddleWorldPosition(this.saddlePosTmp);
      this.position.copy(saddlePos);
      this.group.position.set(saddlePos.x, saddlePos.y - 0.74, saddlePos.z);
      this.heading = horse.heading;
      this.group.rotation.order = 'YXZ';
      this.mountedPitch = THREE.MathUtils.damp(this.mountedPitch, horse.pitch, 9.0, dt);
      this.mountedBank = THREE.MathUtils.damp(this.mountedBank, horse.bank, 8.5, dt);
      this.group.rotation.y = horse.heading;
      this.group.rotation.x = this.mountedPitch * 0.45;
      this.group.rotation.z = this.mountedBank * 0.55;
      this.isSwimming = horse.isSwimming;
      this.waterDepth = horse.waterDepth;
      this.swimSpeed = 0;
      this.swimPitch = 0;
      this.moveVelX = 0;
      this.moveVelZ = 0;
      this.currentMoveSpeed = 0;
      this.turnAngularVel = 0;
      this.pivotPlantTimer = 0;

      // Natural riding posture, straddle, subtle saddle banking & wind/water-fluttering duster coat tails
      const mountedAiming = input.aiming && this.equippedSlot !== 'fists';
      const targetSaddleLean = THREE.MathUtils.clamp(this.mountedBank * 0.34, -0.09, 0.09);
      this.bodyTurnLean = THREE.MathUtils.damp(this.bodyTurnLean, targetSaddleLean, 8.5, dt);
      const targetMountedHeadLead = mountedAiming
        ? 0
        : THREE.MathUtils.clamp(horse.angularVel * 0.18, -0.22, 0.22);
      this.headTurnLead = THREE.MathUtils.damp(this.headTurnLead, targetMountedHeadLead, 8.0, dt);

      this.torsoGroup.position.y = 0.94;
      this.torsoGroup.rotation.x = horse.isSwimming ? -0.06 : 0;
      this.torsoGroup.rotation.z = this.bodyTurnLean;
      this.headGroup.rotation.set(0, this.headTurnLead, -this.bodyTurnLean * 0.45);
      this.leftLeg.rotation.set(-0.36, 0, -0.46);
      this.rightLeg.rotation.set(-0.36, 0, 0.46);
      const speedFlutter = Math.min(1, Math.abs(horse.speed) / 20);
      const coatBase = horse.isSwimming ? 0.42 : 0.28;
      this.coatTailLeft.rotation.x = coatBase + speedFlutter * 0.48 + Math.sin(elapsed * 9) * 0.06 * speedFlutter;
      this.coatTailRight.rotation.x = coatBase + speedFlutter * 0.48 + Math.cos(elapsed * 9.3) * 0.06 * speedFlutter;

      this.leftArm.rotation.set(0.75, 0.2, 0.15);
      this.punchTimer = 0;
      this.combatGuardTimer = 0;
      this.resetArmRig();

      if (mountedAiming) {
        let relYaw = cameraHeading - horse.heading;
        while (relYaw > Math.PI) relYaw -= Math.PI * 2;
        while (relYaw < -Math.PI) relYaw += Math.PI * 2;
        this.torsoGroup.rotation.y = THREE.MathUtils.clamp(relYaw, -1.65, 1.65);
        this.rightArm.rotation.set(Math.PI * 0.48 + this.recoilKick, 0, -0.05);
        this.revolverGroup.rotation.x = -Math.PI * 0.48;
        this.revolverGroup.visible = true;
      } else {
        this.torsoGroup.rotation.y = THREE.MathUtils.damp(this.torsoGroup.rotation.y, 0, 8, dt);
        this.rightArm.rotation.set(0.62, -0.18, -0.12);
        this.revolverGroup.visible = false;
      }
      return;
    }

    // On-foot & river swimming movement (RDR2-style grounded turning kinematics)
    this.group.rotation.order = 'YXZ';
    this.group.rotation.x = 0;
    this.group.rotation.z = 0;
    this.mountedBank = 0;
    this.mountedPitch = 0;
    this.torsoGroup.rotation.y = THREE.MathUtils.damp(this.torsoGroup.rotation.y, 0, 10, dt);

    let mx = 0;
    let mz = 0;
    if (!input.duelStance) {
      if (input.forward) mz -= 1;
      if (input.backward) mz += 1;
      if (input.left) mx -= 1;
      if (input.right) mx += 1;
    }

    const moving = mx !== 0 || mz !== 0;
    const preDepth = waterDepthAt(this.position.x, this.position.z, this.position.y);
    const swimmingBeforeMove = this.grounded && preDepth > RIDER_SWIM_DEPTH_THRESHOLD;
    const crispCombatTurn = input.aiming || this.punchTimer > 0 || input.duelStance;
    this.pivotPlantTimer = Math.max(0, this.pivotPlantTimer - dt);

    let headingDiff = 0;
    let isPivoting = false;

    if (moving) {
      const len = Math.hypot(mx, mz);
      mx /= len;
      mz /= len;
      const cos = Math.cos(cameraHeading);
      const sin = Math.sin(cameraHeading);
      const wx = mx * cos + mz * sin;
      const wz = -mx * sin + mz * cos;

      const desiredHeading = crispCombatTurn ? cameraHeading : Math.atan2(-wx, -wz);
      headingDiff = desiredHeading - this.heading;
      while (headingDiff > Math.PI) headingDiff -= Math.PI * 2;
      while (headingDiff < -Math.PI) headingDiff += Math.PI * 2;

      if (swimmingBeforeMove) {
        const targetSwimSpd = input.aiming ? 2.4 : input.sprintHeld ? 4.8 : 3.6;
        this.swimSpeed = THREE.MathUtils.damp(this.swimSpeed, targetSwimSpd, 5.5, dt);
        this.moveVelX = wx * this.swimSpeed;
        this.moveVelZ = wz * this.swimSpeed;
        this.currentMoveSpeed = this.swimSpeed;
        this.pivotPlantTimer = 0;

        if (crispCombatTurn) {
          this.heading += headingDiff * Math.min(1, dt * 16);
          this.turnAngularVel = THREE.MathUtils.damp(this.turnAngularVel, 0, 12, dt);
        } else {
          const desiredSwimAng = THREE.MathUtils.clamp(headingDiff * 6.5, -5.2, 5.2);
          this.turnAngularVel = THREE.MathUtils.damp(this.turnAngularVel, desiredSwimAng, 8.0, dt);
          let step = this.turnAngularVel * dt;
          if (Math.abs(step) > Math.abs(headingDiff) && step * headingDiff > 0) {
            step = headingDiff;
            this.turnAngularVel *= 0.35;
          }
          this.heading += step;
        }

        const nextX = this.position.x + this.moveVelX * dt;
        const nextZ = this.position.z + this.moveVelZ * dt;
        const resolved = colliders.resolve(nextX, nextZ, 0.48, this.position.y);
        this.position.x = resolved.x;
        this.position.z = resolved.z;
      } else {
        const wadeFactor = preDepth > 0.35 ? 0.76 : preDepth > 0.1 ? 0.88 : 1.0;
        const targetSpeed = (input.aiming ? 2.5 : input.sprintHeld ? 6.1 : 3.6) * wadeFactor;

        // 180° Pivot Plant detection when reversing direction sharply while running/sprinting (dot < -0.25)
        if (!crispCombatTurn && this.grounded && this.currentMoveSpeed > 2.2) {
          const velDirX = this.moveVelX / this.currentMoveSpeed;
          const velDirZ = this.moveVelZ / this.currentMoveSpeed;
          const velDot = velDirX * wx + velDirZ * wz;
          const curFwdX = -Math.sin(this.heading);
          const curFwdZ = -Math.cos(this.heading);
          const fwdDot = curFwdX * wx + curFwdZ * wz;
          if ((velDot < -0.25 || fwdDot < -0.25) && this.pivotPlantTimer <= 0) {
            this.pivotPlantTimer = input.sprintHeld ? 0.24 : 0.18;
            this.moveVelX *= 0.25;
            this.moveVelZ *= 0.25;
            this.currentMoveSpeed = Math.hypot(this.moveVelX, this.moveVelZ);
          }
        }

        isPivoting = !crispCombatTurn && this.pivotPlantTimer > 0;

        if (crispCombatTurn) {
          // Crisp, responsive combat aiming & melee facing
          this.pivotPlantTimer = 0;
          this.heading += headingDiff * Math.min(1, dt * (this.punchTimer > 0 ? 22 : 18));
          this.turnAngularVel = THREE.MathUtils.damp(this.turnAngularVel, 0, 14, dt);
          this.moveVelX = THREE.MathUtils.damp(this.moveVelX, wx * targetSpeed, 15, dt);
          this.moveVelZ = THREE.MathUtils.damp(this.moveVelZ, wz * targetSpeed, 15, dt);
        } else {
          // Weighted angular inertia for grounded human walking/running turns
          const maxAngVel = isPivoting ? 10.6 : input.sprintHeld ? 6.5 : 8.4;
          const gain = isPivoting ? 12.5 : 8.8;
          const desiredAngVel = THREE.MathUtils.clamp(headingDiff * gain, -maxAngVel, maxAngVel);
          const angDamp = isPivoting ? 18.0 : input.sprintHeld ? 10.5 : 13.5;
          this.turnAngularVel = THREE.MathUtils.damp(this.turnAngularVel, desiredAngVel, angDamp, dt);

          let step = this.turnAngularVel * dt;
          if (Math.abs(step) > Math.abs(headingDiff) && step * headingDiff > 0) {
            step = headingDiff;
            this.turnAngularVel *= 0.35;
          }
          this.heading += step;

          // Bleed forward velocity into planted pivot instead of skating sideways!
          const remainingDiff = headingDiff - step;
          const alignFactor = Math.max(0.18, (Math.cos(remainingDiff) + 1) * 0.5);
          const pivotSpeedMult = isPivoting ? 0.32 : 1.0;
          const effectiveSpeed = targetSpeed * alignFactor * pivotSpeedMult;
          const newFwdX = -Math.sin(this.heading);
          const newFwdZ = -Math.cos(this.heading);
          const moveDirX = newFwdX * 0.78 + wx * 0.22;
          const moveDirZ = newFwdZ * 0.78 + wz * 0.22;
          const moveDirLen = Math.hypot(moveDirX, moveDirZ) || 1;
          const targetVx = (moveDirX / moveDirLen) * effectiveSpeed;
          const targetVz = (moveDirZ / moveDirLen) * effectiveSpeed;
          const velDamp = isPivoting ? 14.0 : 9.8;
          this.moveVelX = THREE.MathUtils.damp(this.moveVelX, targetVx, velDamp, dt);
          this.moveVelZ = THREE.MathUtils.damp(this.moveVelZ, targetVz, velDamp, dt);
        }

        this.currentMoveSpeed = Math.hypot(this.moveVelX, this.moveVelZ);
        this.swimSpeed = this.currentMoveSpeed;

        const nextX = this.position.x + this.moveVelX * dt;
        const nextZ = this.position.z + this.moveVelZ * dt;
        const resolved = colliders.resolve(nextX, nextZ, 0.48, this.position.y);
        this.position.x = resolved.x;
        this.position.z = resolved.z;
      }
    } else {
      this.swimSpeed = THREE.MathUtils.damp(this.swimSpeed, 0, 5.0, dt);
      this.moveVelX = THREE.MathUtils.damp(this.moveVelX, 0, 14.0, dt);
      this.moveVelZ = THREE.MathUtils.damp(this.moveVelZ, 0, 14.0, dt);
      this.currentMoveSpeed = Math.hypot(this.moveVelX, this.moveVelZ);
      if (this.currentMoveSpeed < 0.05) {
        this.moveVelX = 0;
        this.moveVelZ = 0;
        this.currentMoveSpeed = 0;
      }
      this.turnAngularVel = THREE.MathUtils.damp(this.turnAngularVel, 0, 12.0, dt);
      if (input.aiming || this.punchTimer > 0) {
        let diff = cameraHeading - this.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.heading += diff * Math.min(1, dt * (this.punchTimer > 0 ? 22 : 18));
      }
    }

    // Head leads the turn (up to ±0.35 rad) & subtle upper-torso banking into curved runs (up to ±0.12 rad)
    const speedNorm = THREE.MathUtils.clamp(this.currentMoveSpeed / 6.1, 0, 1);
    const targetHeadLead =
      moving && !swimmingBeforeMove && !crispCombatTurn
        ? THREE.MathUtils.clamp(headingDiff * 0.65 + this.turnAngularVel * 0.045, -0.35, 0.35)
        : 0;
    const targetBodyLean =
      moving && !swimmingBeforeMove && !crispCombatTurn && this.grounded
        ? THREE.MathUtils.clamp(this.turnAngularVel * speedNorm * 0.022, -0.12, 0.12)
        : 0;
    this.headTurnLead = THREE.MathUtils.damp(this.headTurnLead, targetHeadLead, 10.5, dt);
    this.bodyTurnLean = THREE.MathUtils.damp(this.bodyTurnLean, targetBodyLean, 9.2, dt);

    // Player On-Foot World-Space Vertical Physics & Buoyant River Swimming
    const floorY = groundHeightAt(this.position.x, this.position.z, this.position.y);
    const depthAtPos = waterDepthAt(this.position.x, this.position.z, this.position.y);

    if (this.grounded) {
      if (depthAtPos > RIDER_SWIM_DEPTH_THRESHOLD) {
        this.isSwimming = true;
        const bobFade = THREE.MathUtils.smoothstep(depthAtPos, RIDER_SWIM_DEPTH_THRESHOLD, 1.25);
        const bob =
          (Math.sin(elapsed * 2.6 + this.swimPhase * 0.45) * 0.045 + Math.cos(elapsed * 1.65) * 0.02) * bobFade;
        const targetY = Math.max(floorY, WATER_LEVEL - RIDER_SWIM_WATERLINE_OFFSET) + bob;
        const floatRate = this.position.y < targetY - 0.3 ? 8.5 : 6.0;
        this.position.y = THREE.MathUtils.damp(this.position.y, targetY, floatRate, dt);
        if (this.position.y < floorY) this.position.y = floorY;
        this.jumpOffset = 0;
      } else {
        this.isSwimming = false;
        if (floorY < this.position.y - 0.55) {
          // Stepped off an elevated railway, bridge, or ledge: fall smoothly under gravity instead of teleporting!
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
      const swimSurfaceY = Math.max(landY, WATER_LEVEL - RIDER_SWIM_WATERLINE_OFFSET);
      if (landDepth > RIDER_SWIM_DEPTH_THRESHOLD && this.position.y <= swimSurfaceY + 0.12) {
        this.position.y = swimSurfaceY;
        this.jumpOffset = 0;
        this.jumpVel = 0;
        this.grounded = true;
        this.isSwimming = true;
      } else if (this.position.y <= landY) {
        this.position.y = landY;
        this.jumpOffset = 0;
        this.jumpVel = 0;
        this.grounded = true;
        this.isSwimming = false;
      } else {
        this.isSwimming = false;
        this.jumpOffset = Math.max(0, this.position.y - landY);
      }
    }

    this.waterDepth =
      this.position.y < WATER_LEVEL ? waterDepthAt(this.position.x, this.position.z, this.position.y) : 0;

    // Character limb & torso animations (swimming breaststroke/treading vs walking/sprinting/jumping)
    if (this.isSwimming) {
      const strokeRate = moving ? (input.sprintHeld ? 6.4 : 4.8) : 2.9;
      this.swimPhase = (this.swimPhase + dt * strokeRate) % (Math.PI * 2);
      const sp = this.swimPhase;
      const targetSwimPitch = moving ? (input.sprintHeld ? -0.36 : -0.25) : -0.08;
      this.swimPitch = THREE.MathUtils.damp(this.swimPitch, targetSwimPitch, 6.5, dt);

      this.torsoGroup.position.y = 0.94 + Math.sin(sp) * (moving ? 0.028 : 0.016);
      this.torsoGroup.rotation.x = this.swimPitch;
      this.torsoGroup.rotation.z = 0;
      this.headGroup.rotation.set(-this.swimPitch * 0.72, Math.sin(sp * 0.5) * 0.06, 0);

      if (moving) {
        // Smooth breaststroke arm pull & rhythmic underwater kick
        const armPitch = 0.84 + Math.cos(sp) * 0.42 + (input.sprintHeld ? 0.1 : 0);
        const armSweep = 0.62 + Math.sin(sp) * 0.46;
        const armYaw = Math.sin(sp) * 0.24;
        this.leftArm.rotation.set(armPitch, -armYaw, -armSweep);
        const kick = Math.sin(sp * 2) * (input.sprintHeld ? 0.36 : 0.28);
        this.leftLeg.rotation.set(-0.46 + kick, 0, -0.12);
        this.rightLeg.rotation.set(-0.46 - kick, 0, 0.12);
      } else {
        // Gentle treading-water sculling & scissor kick
        this.leftArm.rotation.set(0.52 + Math.sin(sp) * 0.16, -0.14, -(0.58 + Math.cos(sp) * 0.24));
        const treadKick = Math.sin(sp) * 0.28;
        this.leftLeg.rotation.set(-0.18 + treadKick, 0, -0.08);
        this.rightLeg.rotation.set(-0.18 - treadKick, 0, 0.08);
      }

      this.coatTailLeft.rotation.x = 0.52 + Math.sin(sp) * 0.12;
      this.coatTailRight.rotation.x = 0.52 + Math.cos(sp) * 0.12;
    } else if (!this.grounded) {
      this.swimPitch = 0;
      this.headGroup.rotation.set(0, this.headTurnLead * 0.5, 0);
      this.torsoGroup.position.y = 0.94;
      this.torsoGroup.rotation.x = -0.06;
      this.torsoGroup.rotation.z = this.bodyTurnLean * 0.5;
      this.leftLeg.rotation.set(-0.52, 0, 0);
      this.rightLeg.rotation.set(0.32, 0, 0);
      this.leftArm.rotation.set(0.35, 0, -0.18);
      this.coatTailLeft.rotation.x = 0.42;
      this.coatTailRight.rotation.x = 0.42;
    } else if (moving) {
      this.swimPitch = 0;
      const strideSpeedScale = isPivoting ? 0.52 : Math.max(0.45, speedNorm);
      this.walkPhase += dt * (input.sprintHeld ? 10.5 : 6.8) * (isPivoting ? 0.78 : 1.0);
      const swing = Math.sin(this.walkPhase) * (input.sprintHeld ? 0.68 : 0.5) * strideSpeedScale;
      const pivotSpread = isPivoting ? 0.14 : 0;
      this.leftLeg.rotation.set(swing, 0, -pivotSpread);
      this.rightLeg.rotation.set(-swing, 0, pivotSpread);
      this.leftArm.rotation.set(-swing * 0.72, 0, 0.08 + pivotSpread * 0.4);
      const pivotDrop = isPivoting ? -0.036 : 0;
      this.torsoGroup.position.y =
        0.94 + pivotDrop + Math.abs(Math.cos(this.walkPhase)) * (input.sprintHeld ? 0.055 : 0.028) * strideSpeedScale;
      this.torsoGroup.rotation.x = (input.sprintHeld ? -0.1 : -0.04) + (isPivoting ? -0.06 : 0);
      this.torsoGroup.rotation.z = this.bodyTurnLean;
      this.headGroup.rotation.set(
        0,
        Math.sin(this.walkPhase * 0.5) * 0.04 + this.headTurnLead,
        -this.bodyTurnLean * 0.35
      );
      this.coatTailLeft.rotation.x = 0.22 + Math.abs(swing) * 0.42 + (isPivoting ? 0.14 : 0);
      this.coatTailRight.rotation.x = 0.22 + Math.abs(swing) * 0.42 + (isPivoting ? 0.14 : 0);
    } else {
      this.swimPitch = 0;
      this.leftLeg.rotation.set(0, 0, 0);
      this.rightLeg.rotation.set(0, 0, 0);
      this.torsoGroup.position.y = 0.94 + Math.sin(elapsed * 1.8) * 0.012;
      this.torsoGroup.rotation.x = 0;
      this.torsoGroup.rotation.z = this.bodyTurnLean;
      this.headGroup.rotation.set(0, Math.sin(elapsed * 0.55) * 0.14 + this.headTurnLead, 0);
      this.leftArm.rotation.set(Math.sin(elapsed * 1.6) * 0.04, 0, 0.05);
      this.coatTailLeft.rotation.x = 0.14;
      this.coatTailRight.rotation.x = 0.14;
    }

    this.group.position.copy(this.position);
    this.group.rotation.y = this.heading;

    const hasFirearm = this.equippedSlot !== 'fists';
    if (!this.isSwimming) {
      if (this.punchTimer > 0) {
        this.punchTimer = Math.max(0, this.punchTimer - dt);
      } else if (this.combatGuardTimer > 0) {
        if (hasFirearm) {
          this.combatGuardTimer = 0;
        } else {
          this.combatGuardTimer = Math.max(0, this.combatGuardTimer - dt);
        }
      }
    }

    if (this.isSwimming) {
      this.punchTimer = 0;
      this.combatGuardTimer = 0;
      this.resetArmRig();
      const sp = this.swimPhase;
      if (moving) {
        const armPitch = 0.84 + Math.cos(sp) * 0.42 + (input.sprintHeld ? 0.1 : 0);
        const armSweep = 0.62 + Math.sin(sp) * 0.46;
        const armYaw = Math.sin(sp) * 0.24;
        this.rightArm.rotation.set(armPitch, armYaw, armSweep);
      } else {
        this.rightArm.rotation.set(0.52 - Math.sin(sp) * 0.16, 0.14, 0.58 + Math.cos(sp) * 0.24);
      }
      this.revolverGroup.visible = false;
    } else if (this.punchTimer > 0 && !hasFirearm) {
      // Realistic 3-phase alternating Left Jab / Right Cross Western Punch animation!
      this.revolverGroup.visible = false;
      const p = THREE.MathUtils.clamp(1 - this.punchTimer / PUNCH_DURATION, 0, 1);
      const isRight = this.punchHand === 'right';
      const side = isRight ? 1 : -1;
      const punchArm = isRight ? this.rightArm : this.leftArm;
      const punchForearm = isRight ? this.rightForearm : this.leftForearm;
      const guardArm = isRight ? this.leftArm : this.rightArm;
      const guardForearm = isRight ? this.leftForearm : this.rightForearm;

      const guardPitch = isRight ? 0.68 : 0.58;
      const guardYaw = isRight ? 0.14 : -0.16;
      const guardRoll = isRight ? 0.24 : -0.24;
      const guardElbow = isRight ? 1.38 : 1.46;

      const punchBasePitch = isRight ? 0.58 : 0.68;
      const punchBaseYaw = isRight ? -0.16 : 0.14;
      const punchBaseRoll = isRight ? -0.24 : 0.24;
      const punchBaseElbow = isRight ? 1.46 : 1.38;

      const maxTorque = isRight ? 0.44 : 0.39;
      const maxLean = isRight ? -0.19 : -0.14;
      const maxShoulderThrust = isRight ? -0.14 : -0.11;

      let pPitch: number;
      let pYaw: number;
      let pRoll: number;
      let pElbow: number;
      let pThrustZ: number;
      let gPitch: number;
      let gYaw: number;
      let gRoll: number;
      let gElbow: number;
      let gOffsetZ: number;
      let torsoYaw: number;
      let torsoLeanX: number;
      let torsoDropY: number;

      if (p < 0.18) {
        // Phase 1 (0..0.18): Rapid chamber / wind-up & hip coil
        const u = p / 0.18;
        const s = u * u * (3 - 2 * u);
        pPitch = THREE.MathUtils.lerp(punchBasePitch, 0.36, s);
        pYaw = THREE.MathUtils.lerp(punchBaseYaw, -side * 0.22, s);
        pRoll = THREE.MathUtils.lerp(punchBaseRoll, -side * 0.26, s);
        pElbow = THREE.MathUtils.lerp(punchBaseElbow, 1.62, s);
        pThrustZ = THREE.MathUtils.lerp(0, 0.055, s);

        gPitch = THREE.MathUtils.lerp(guardPitch, 0.88, s);
        gYaw = THREE.MathUtils.lerp(guardYaw, side * 0.18, s);
        gRoll = THREE.MathUtils.lerp(guardRoll, side * 0.32, s);
        gElbow = THREE.MathUtils.lerp(guardElbow, 1.56, s);
        gOffsetZ = 0.015 * s;

        torsoYaw = THREE.MathUtils.lerp(-0.14, -side * 0.17, s);
        torsoLeanX = THREE.MathUtils.lerp(-0.06, -0.1, s);
        torsoDropY = -0.012 * s;
      } else if (p < 0.48) {
        // Phase 2 (0.18..0.48): Explosive full-arm snap extension with ±0.42 rad torso rotation & shoulder thrust
        const u = (p - 0.18) / 0.3;
        const inv = 1 - u;
        const snap = 1 - inv * inv * inv;
        pPitch = THREE.MathUtils.lerp(0.36, isRight ? 1.56 : 1.52, snap);
        pYaw = THREE.MathUtils.lerp(-side * 0.22, side * 0.22, snap);
        pRoll = THREE.MathUtils.lerp(-side * 0.26, -side * 0.19, snap);
        pElbow = THREE.MathUtils.lerp(1.62, 0.08, snap);
        pThrustZ = THREE.MathUtils.lerp(0.055, maxShoulderThrust, snap);

        gPitch = THREE.MathUtils.lerp(0.88, 0.98, snap);
        gYaw = THREE.MathUtils.lerp(side * 0.18, side * 0.24, snap);
        gRoll = THREE.MathUtils.lerp(side * 0.32, side * 0.38, snap);
        gElbow = THREE.MathUtils.lerp(1.56, 1.68, snap);
        gOffsetZ = THREE.MathUtils.lerp(0.015, 0.045, snap);

        torsoYaw = THREE.MathUtils.lerp(-side * 0.17, side * maxTorque, snap);
        torsoLeanX = THREE.MathUtils.lerp(-0.1, maxLean, snap);
        torsoDropY = THREE.MathUtils.lerp(-0.012, -0.035, snap);
      } else {
        // Phase 3 (0.48..1.0): Crisp recoil back to boxing guard
        const u = (p - 0.48) / 0.52;
        const rec = u * u * (3 - 2 * u);
        pPitch = THREE.MathUtils.lerp(isRight ? 1.56 : 1.52, punchBasePitch, rec);
        pYaw = THREE.MathUtils.lerp(side * 0.22, punchBaseYaw, rec);
        pRoll = THREE.MathUtils.lerp(-side * 0.19, punchBaseRoll, rec);
        pElbow = THREE.MathUtils.lerp(0.08, punchBaseElbow, rec);
        pThrustZ = THREE.MathUtils.lerp(maxShoulderThrust, 0, rec);

        gPitch = THREE.MathUtils.lerp(0.98, guardPitch, rec);
        gYaw = THREE.MathUtils.lerp(side * 0.24, guardYaw, rec);
        gRoll = THREE.MathUtils.lerp(side * 0.38, guardRoll, rec);
        gElbow = THREE.MathUtils.lerp(1.68, guardElbow, rec);
        gOffsetZ = THREE.MathUtils.lerp(0.045, 0, rec);

        torsoYaw = THREE.MathUtils.lerp(side * maxTorque, -0.14, rec);
        torsoLeanX = THREE.MathUtils.lerp(maxLean, -0.06, rec);
        torsoDropY = THREE.MathUtils.lerp(-0.035, 0, rec);
      }

      punchArm.position.z = pThrustZ;
      punchArm.rotation.set(pPitch, pYaw, pRoll);
      punchForearm.rotation.set(pElbow, 0, -side * 0.1 * (pElbow / 1.5));

      guardArm.position.z = gOffsetZ;
      guardArm.rotation.set(gPitch, gYaw, gRoll);
      guardForearm.rotation.set(gElbow, 0, side * 0.14);

      this.torsoGroup.rotation.y = torsoYaw;
      this.torsoGroup.rotation.x += torsoLeanX;
      this.torsoGroup.position.y += torsoDropY;
      this.headGroup.rotation.set(-torsoLeanX * 0.45, -torsoYaw * 0.72, 0);
    } else if (this.combatGuardTimer > 0 && !hasFirearm && !input.duelStance) {
      // Subtle ~1.8s post-punch boxing guard stance smoothly relaxing back to frontier idle
      this.revolverGroup.visible = false;
      const w = THREE.MathUtils.smoothstep(Math.min(1, this.combatGuardTimer / 0.45), 0, 1);
      const breath = Math.sin(elapsed * 4.4) * 0.035;
      const baseRightX = moving ? Math.sin(this.walkPhase) * 0.36 : 0;

      this.leftArm.position.z = THREE.MathUtils.lerp(0, -0.02, w);
      this.rightArm.position.z = 0;

      this.leftArm.rotation.set(
        THREE.MathUtils.lerp(this.leftArm.rotation.x, 0.68 + breath, w),
        THREE.MathUtils.lerp(this.leftArm.rotation.y, 0.14, w),
        THREE.MathUtils.lerp(this.leftArm.rotation.z, 0.24, w)
      );
      this.leftForearm.rotation.set(1.38 * w, 0, 0.12 * w);

      this.rightArm.rotation.set(
        THREE.MathUtils.lerp(baseRightX, 0.58 - breath, w),
        THREE.MathUtils.lerp(0, -0.16, w),
        THREE.MathUtils.lerp(0, -0.24, w)
      );
      this.rightForearm.rotation.set(1.46 * w, 0, -0.12 * w);

      this.torsoGroup.rotation.y = THREE.MathUtils.lerp(this.torsoGroup.rotation.y, -0.14, w);
      this.torsoGroup.rotation.x = THREE.MathUtils.lerp(this.torsoGroup.rotation.x, -0.06, w);
      this.headGroup.rotation.y = THREE.MathUtils.lerp(this.headGroup.rotation.y, 0.1, w);
    } else if (input.aiming && hasFirearm) {
      this.resetArmRig();
      this.rightArm.rotation.set(Math.PI * 0.48 + this.recoilKick, 0, -0.06);
      this.revolverGroup.rotation.x = -Math.PI * 0.48;
      this.revolverGroup.visible = true;
    } else if (input.duelStance && hasFirearm) {
      this.resetArmRig();
      this.rightArm.rotation.set(0.28, -0.15, -0.22);
      this.leftArm.rotation.set(-0.08, 0, 0.14);
      this.revolverGroup.rotation.x = -0.25;
      this.revolverGroup.visible = true;
    } else if (hasFirearm) {
      // Drawn firearm carried naturally at ready in right hand when on foot
      this.resetArmRig();
      const swing = moving ? Math.sin(this.walkPhase) * 0.28 : Math.sin(elapsed * 1.6) * 0.03;
      const isLongGun = this.equippedSlot === 'winchester' || this.equippedSlot === 'coach_shotgun';
      this.rightArm.rotation.set((isLongGun ? 0.34 : 0.22) + swing + this.recoilKick * 0.5, -0.06, -0.06);
      this.revolverGroup.rotation.x = isLongGun ? -0.58 : -0.34;
      this.revolverGroup.visible = true;
    } else {
      this.resetArmRig();
      const swing = moving ? Math.sin(this.walkPhase) * 0.55 : 0;
      this.rightArm.rotation.set(swing * 0.65, 0, 0);
      this.revolverGroup.visible = false;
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
