import * as THREE from 'three';
import { WEAPONS, type WeaponDef, type WeaponId } from './economy';
import {
  createFlutedCylinder,
  createPinchedStetsonHat,
  createSculptedEquineBarrel,
  createSculptedEquineHead,
  createSculptedEquineNeck,
  createSculptedHumanHead,
  createSculptedTorso,
  createSculptedWesternBoot,
} from './highPolySculpt';
import { ColliderRegistry, groundHeightAt } from './terrain';
import type { DeadEyeMarkView, DuelStateView, EnemyRadarDot } from './types';

export interface EnemySpawnConfig {
  id: string;
  name: string;
  x: number;
  z: number;
  maxHp: number;
  boss?: boolean;
  coatColor?: string;
  hatColor?: string;
  bandanaColor?: string;
  mountedVisual?: boolean;
  duelist?: boolean;
}

export interface EnemyEntity {
  id: string;
  name: string;
  boss: boolean;
  duelist: boolean;
  group: THREE.Group;
  bodyHitbox: THREE.Mesh;
  headHitbox: THREE.Mesh;
  muzzleFlash: THREE.Mesh;
  position: THREE.Vector3;
  homePos: THREE.Vector3;
  heading: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  fallProgress: number;
  fireCooldown: number;
  strafeDir: number;
  strafeTimer: number;
  hitFlashTimer: number;
  muzzleTimer: number;
  corpseTwitchTimer: number;
  knockbackVelX: number;
  knockbackVelZ: number;
}

export interface DeadEyeMark {
  id: string;
  enemyId: string;
  zone: 'head' | 'body';
  localOffset: THREE.Vector3;
}

interface BulletTracerSlot {
  line: THREE.Line;
  posAttr: THREE.BufferAttribute;
  mat: THREE.LineBasicMaterial;
  active: boolean;
  age: number;
  maxAge: number;
}

export class CombatSystem {
  private scene: THREE.Scene;
  enemies: EnemyEntity[] = [];
  // Pre-allocated 48-slot Bullet Tracer Object Pool (zero runtime BufferGeometry/Material allocation or GC!)
  private tracerPool: BulletTracerSlot[] = [];
  private tracerCursor = 0;
  private radarDotsCache: EnemyRadarDot[] = [];
  private raycaster = new THREE.Raycaster();
  private enemyMuzzleLight: THREE.PointLight;
  private enemyMuzzleLightTimer = 0;
  // Pre-allocated scratch vectors for zero-allocation melee punch checks
  private readonly tmpDiff = new THREE.Vector3();
  private readonly tmpForwardHoriz = new THREE.Vector3();
  private readonly tmpMeleeHitPos = new THREE.Vector3();

  // Player combat state (driven by active equipped weapon!)
  weapon: WeaponDef = WEAPONS.schofield;
  health = 100;
  healthCore = 100;
  deadEye = 100;
  deadEyeCore = 100;
  ammo = 6;
  maxAmmo = 6;
  reloading = false;
  reloadTimer = 0;
  reloadDuration = 1.3;
  shotCooldown = 0;

  // Dead Eye state
  deadEyeActive = false;
  deadEyeFiring = false;
  deadEyeMarks: DeadEyeMark[] = [];
  private volleyTimer = 0;
  private sweepMarkCooldown = 0;
  private markCounter = 0;

  // Feedback state
  hitMarkerAlpha = 0;
  damageFlashAlpha = 0;

  // High-Noon Duel state
  duel: DuelStateView = {
    active: false,
    opponentName: '',
    phase: 'tension',
    tension: 0,
    drawTimer: 1,
    prompt: '',
  };
  private duelOpponentId: string | null = null;
  private duelOnWin: (() => void) | null = null;
  private duelOnLose: (() => void) | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.enemyMuzzleLight = new THREE.PointLight('#ffbf66', 0, 32, 1.5);
    this.scene.add(this.enemyMuzzleLight);

    // Pre-instantiate 48 pooled bullet tracers at load time to eliminate combat GC/GPU allocation stalls
    for (let i = 0; i < 48; i++) {
      const geo = new THREE.BufferGeometry();
      const posArr = new Float32Array(6);
      const posAttr = new THREE.BufferAttribute(posArr, 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', posAttr);
      const mat = new THREE.LineBasicMaterial({
        color: '#ffd27f',
        transparent: true,
        opacity: 0.92,
      });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      this.scene.add(line);
      this.tracerPool.push({ line, posAttr, mat, active: false, age: 0, maxAge: 0.14 });
    }
  }

  setWeapon(weaponId: WeaponId) {
    const def = WEAPONS[weaponId] ?? WEAPONS.schofield;
    this.weapon = def;
    this.maxAmmo = def.maxAmmo;
    this.ammo = def.maxAmmo;
    this.reloadDuration = def.reloadSec;
    this.reloading = false;
    this.reloadTimer = 0;
  }

  resetPlayerCombat() {
    this.health = 100;
    this.healthCore = 100;
    this.deadEye = 100;
    this.deadEyeCore = 100;
    this.ammo = this.maxAmmo;
    this.reloading = false;
    this.reloadTimer = 0;
    this.deadEyeActive = false;
    this.deadEyeFiring = false;
    this.deadEyeMarks = [];
    this.duel.active = false;
    this.hitMarkerAlpha = 0;
    this.damageFlashAlpha = 0;
  }

  clearEnemies() {
    for (const e of this.enemies) {
      e.group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
      this.scene.remove(e.group);
    }
    this.enemies = [];
    this.deadEyeMarks = [];
  }

  spawnEnemies(configs: EnemySpawnConfig[]) {
    this.clearEnemies();
    for (const cfg of configs) {
      const group = new THREE.Group();
      const y = groundHeightAt(cfg.x, cfg.z);
      group.position.set(cfg.x, y, cfg.z);

      const coatMat = new THREE.MeshStandardMaterial({
        color: cfg.coatColor ?? (cfg.boss ? '#261f1d' : '#523b2c'),
        roughness: 0.88,
      });
      const pantsMat = new THREE.MeshStandardMaterial({ color: '#2b2522', roughness: 0.9 });
      const skinMat = new THREE.MeshStandardMaterial({ color: '#c4906c', roughness: 0.8 });
      const hatMat = new THREE.MeshStandardMaterial({
        color: cfg.hatColor ?? (cfg.boss ? '#181412' : '#3a2b21'),
        roughness: 0.86,
      });
      const scarfMat = new THREE.MeshStandardMaterial({
        color: cfg.bandanaColor ?? '#a63424',
        roughness: 0.85,
      });

      const yOff = cfg.mountedVisual ? 0.72 : 0;

      // Ultra-high-poly sculpted dark outlaw mustang beneath mounted raiders
      if (cfg.mountedVisual) {
        const darkHorseMat = new THREE.MeshStandardMaterial({ color: '#241a14', roughness: 0.48 });
        const darkManeMat = new THREE.MeshStandardMaterial({ color: '#110d0a', roughness: 0.88 });
        const tackMat = new THREE.MeshStandardMaterial({ color: '#382114', roughness: 0.65 });

        const horsePivot = new THREE.Group();
        horsePivot.position.set(0, 1.4, 0);
        group.add(horsePivot);

        const horseBody = new THREE.Mesh(createSculptedEquineBarrel(), darkHorseMat);
        horseBody.castShadow = true;
        horseBody.receiveShadow = true;
        horsePivot.add(horseBody);

        const hNeckPivot = new THREE.Group();
        hNeckPivot.position.set(0, 0.16, -0.78);
        const hNeck = new THREE.Mesh(createSculptedEquineNeck(), darkHorseMat);
        hNeck.castShadow = true;
        hNeckPivot.add(hNeck);

        const hHead = new THREE.Mesh(createSculptedEquineHead(), darkHorseMat);
        hHead.position.set(0, 0.78, -0.48);
        hHead.castShadow = true;
        hNeckPivot.add(hHead);
        horsePivot.add(hNeckPivot);

        const hSaddle = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.34, 12, 22), tackMat);
        hSaddle.rotation.x = Math.PI / 2;
        hSaddle.scale.set(1.2, 1.0, 0.42);
        hSaddle.position.set(0, 0.43, 0.04);
        horsePivot.add(hSaddle);

        const hTailCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.18, 1.12),
          new THREE.Vector3(0, -0.05, 1.28),
          new THREE.Vector3(0, -0.58, 1.32),
          new THREE.Vector3(0, -1.02, 1.26),
        ]);
        const hTail = new THREE.Mesh(new THREE.TubeGeometry(hTailCurve, 18, 0.068, 14, false), darkManeMat);
        hTail.castShadow = true;
        horsePivot.add(hTail);

        const legUpperGeo = new THREE.CapsuleGeometry(0.115, 0.46, 12, 18);
        const legLowerGeo = new THREE.CylinderGeometry(0.052, 0.066, 0.62, 18);
        const hoofGeo = new THREE.CylinderGeometry(0.06, 0.082, 0.11, 20);
        for (const [lx, lz] of [
          [-0.25, -0.72],
          [0.25, -0.72],
          [-0.26, 0.74],
          [0.26, 0.74],
        ]) {
          const upper = new THREE.Mesh(legUpperGeo, darkHorseMat);
          upper.position.set(lx, -0.4, lz);
          upper.castShadow = true;
          const lower = new THREE.Mesh(legLowerGeo, darkManeMat);
          lower.position.set(lx, -0.98, lz);
          lower.castShadow = true;
          const hoof = new THREE.Mesh(hoofGeo, darkManeMat);
          hoof.position.set(lx, -1.33, lz - 0.02);
          horsePivot.add(upper, lower, hoof);
        }
      }

      // Ultra-high-poly sculpted trousers & Western riding boots
      if (!cfg.mountedVisual) {
        const bootMat = new THREE.MeshStandardMaterial({ color: '#1b130e', roughness: 0.58 });
        const { shaftGeo, footGeo, heelGeo } = createSculptedWesternBoot(22);
        const thighGeo = new THREE.CapsuleGeometry(0.088, 0.44, 12, 22);
        for (const lx of [-0.13, 0.13]) {
          const thigh = new THREE.Mesh(thighGeo, pantsMat);
          thigh.position.set(lx, 0.64, 0);
          thigh.castShadow = true;
          const bootShaft = new THREE.Mesh(shaftGeo, bootMat);
          bootShaft.position.set(lx, 0.04, 0);
          bootShaft.castShadow = true;
          const bootFoot = new THREE.Mesh(footGeo, bootMat);
          bootFoot.position.set(lx, 0.045, -0.02);
          const bootHeel = new THREE.Mesh(heelGeo, bootMat);
          bootHeel.position.set(lx, 0.0, 0.025);
          group.add(thigh, bootShaft, bootFoot, bootHeel);
        }
      }

      // Ultra-high-poly sculpted torso, shoulders, gunbelt & duster coat (body hitbox)
      const bodyHitbox = new THREE.Mesh(createSculptedTorso(0.24, 0.185, 0.205, 0.7, 30), coatMat);
      bodyHitbox.position.set(0, 0.94 + yOff, 0);
      bodyHitbox.castShadow = true;
      bodyHitbox.userData = { enemyId: cfg.id, zone: 'body' };
      group.add(bodyHitbox);

      const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.112, 0.33, 14, 24), coatMat);
      shoulders.rotation.z = Math.PI / 2;
      shoulders.position.set(0, 1.55 + yOff, 0);
      shoulders.castShadow = true;
      group.add(shoulders);

      const beltMat = new THREE.MeshStandardMaterial({ color: '#331d12', roughness: 0.65 });
      const gunbelt = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.026, 14, 34), beltMat);
      gunbelt.rotation.x = Math.PI / 2 + 0.1;
      gunbelt.scale.set(1.12, 0.82, 1.0);
      gunbelt.position.set(0, 0.98 + yOff, 0);
      group.add(gunbelt);

      // Outlaw trail bandana
      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.042, 14, 28), scarfMat);
      scarf.rotation.x = Math.PI / 2;
      scarf.position.set(0, 1.64 + yOff, 0);
      const scarfDrop = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.17, 16), scarfMat);
      scarfDrop.scale.set(1.0, 1.0, 0.45);
      scarfDrop.rotation.x = Math.PI;
      scarfDrop.position.set(0, 1.54 + yOff, -0.11);
      group.add(scarf, scarfDrop);

      // Sculpted anatomical head (head hitbox)
      const headHitbox = new THREE.Mesh(createSculptedHumanHead(0.165, 28), skinMat);
      headHitbox.position.set(0, 1.82 + yOff, 0);
      headHitbox.castShadow = true;
      headHitbox.userData = { enemyId: cfg.id, zone: 'head' };
      group.add(headHitbox);

      // Ultra-high-poly 36-segment Pinched Cattleman Stetson Hat
      const { brimGeo, crownGeo, bandGeo } = createPinchedStetsonHat(0.36, 0.168, 0.19, 36);
      const hatWrap = new THREE.Group();
      hatWrap.position.set(0, 1.94 + yOff, 0);
      const brim = new THREE.Mesh(brimGeo, hatMat);
      brim.castShadow = true;
      const crown = new THREE.Mesh(crownGeo, hatMat);
      crown.castShadow = true;
      const band = new THREE.Mesh(bandGeo, scarfMat);
      hatWrap.add(brim, crown, band);
      group.add(hatWrap);

      // High-poly arms, gloved hands & fluted-cylinder outlaw revolver
      const steelMat = new THREE.MeshStandardMaterial({ color: '#383a3e', roughness: 0.28, metalness: 0.88 });
      const gripMat = new THREE.MeshStandardMaterial({ color: '#58301a', roughness: 0.62 });
      const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.42, 12, 20), coatMat);
      leftArm.position.set(-0.27, 1.32 + yOff, 0);
      const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.44, 12, 20), coatMat);
      rightArm.rotation.x = Math.PI / 2;
      rightArm.position.set(0.28, 1.44 + yOff, -0.24);
      const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.044, 16, 12), skinMat);
      rHand.position.set(0.28, 1.44 + yOff, -0.49);
      const gunBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.42, 22), steelMat);
      gunBarrel.rotation.x = Math.PI / 2;
      gunBarrel.position.set(0.28, 1.47 + yOff, -0.66);
      const gunCyl = new THREE.Mesh(createFlutedCylinder(0.036, 0.092, 6), steelMat);
      gunCyl.rotation.x = Math.PI / 2;
      gunCyl.position.set(0.28, 1.46 + yOff, -0.5);
      const gunGrip = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.085, 10, 14), gripMat);
      gunGrip.position.set(0.28, 1.39 + yOff, -0.44);
      gunGrip.rotation.x = 0.4;
      group.add(leftArm, rightArm, rHand, gunBarrel, gunCyl, gunGrip);

      const muzzleFlash = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.16, 1),
        new THREE.MeshBasicMaterial({ color: '#ffcb6b' })
      );
      muzzleFlash.position.set(0.28, 1.47 + yOff, -0.88);
      muzzleFlash.visible = false;
      group.add(muzzleFlash);

      this.scene.add(group);

      this.enemies.push({
        id: cfg.id,
        name: cfg.name,
        boss: !!cfg.boss,
        duelist: !!cfg.duelist,
        group,
        bodyHitbox,
        headHitbox,
        muzzleFlash,
        position: new THREE.Vector3(cfg.x, y, cfg.z),
        homePos: new THREE.Vector3(cfg.x, y, cfg.z),
        heading: 0,
        hp: cfg.maxHp,
        maxHp: cfg.maxHp,
        alive: true,
        fallProgress: 0,
        fireCooldown: 1.6 + Math.random() * 1.6,
        strafeDir: Math.random() > 0.5 ? 1 : -1,
        strafeTimer: 1.5 + Math.random() * 2.0,
        hitFlashTimer: 0,
        muzzleTimer: 0,
        corpseTwitchTimer: 0,
        knockbackVelX: 0,
        knockbackVelZ: 0,
      });
    }
  }

  get aliveCount(): number {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  getEnemyById(id: string): EnemyEntity | undefined {
    return this.enemies.find((e) => e.id === id);
  }

  getRadarDots(): EnemyRadarDot[] {
    let count = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;
      let dot = this.radarDotsCache[count];
      if (!dot) {
        dot = { id: e.id, x: e.position.x, z: e.position.z, boss: e.boss, alive: true };
        this.radarDotsCache[count] = dot;
      } else {
        dot.id = e.id;
        dot.x = e.position.x;
        dot.z = e.position.z;
        dot.boss = e.boss;
        dot.alive = true;
      }
      count++;
    }
    this.radarDotsCache.length = count;
    return this.radarDotsCache;
  }

  startReload(): boolean {
    if (this.reloading || this.ammo >= this.maxAmmo || this.deadEyeFiring) return false;
    this.reloading = true;
    this.reloadTimer = 0;
    return true;
  }

  toggleDeadEye(): 'activated' | 'firing' | 'deactivated' | 'empty' {
    if (this.deadEyeFiring) return 'firing';
    if (this.deadEyeActive) {
      if (this.deadEyeMarks.length > 0) {
        this.deadEyeFiring = true;
        this.volleyTimer = 0;
        return 'firing';
      }
      this.deadEyeActive = false;
      return 'deactivated';
    }
    if (this.deadEye < 14) return 'empty';
    // Auto-top-off revolver on Dead Eye entry (classic RDR2 feel!)
    this.ammo = this.maxAmmo;
    this.reloading = false;
    this.deadEyeActive = true;
    this.deadEyeFiring = false;
    this.deadEyeMarks = [];
    return 'activated';
  }

  startDuel(opponentId: string, opponentName: string, onWin: () => void, onLose: () => void) {
    this.duelOpponentId = opponentId;
    this.duelOnWin = onWin;
    this.duelOnLose = onLose;
    this.ammo = this.maxAmmo;
    this.deadEye = 100;
    this.deadEyeActive = false;
    this.deadEyeFiring = false;
    this.deadEyeMarks = [];
    this.duel = {
      active: true,
      opponentName,
      phase: 'tension',
      tension: 0,
      drawTimer: 1,
      prompt: 'HOLD [SPACE] OR STEADY YOUR HAND — WAIT FOR THE DRAW',
    };
  }

  cancelDuel() {
    this.duel.active = false;
    this.duelOpponentId = null;
  }

  /**
   * Paint a Dead Eye target under the center crosshair (from click or brief sweep).
   */
  tryMarkTargetUnderCrosshair(camera: THREE.Camera): boolean {
    if (!this.deadEyeActive || this.deadEyeFiring) return false;
    if (this.deadEyeMarks.length >= this.ammo) return false;

    const hit = this.raycastEnemies(camera);
    if (!hit) return false;

    const localOffset = hit.point.clone().sub(hit.enemy.position);
    this.deadEyeMarks.push({
      id: `m_${++this.markCounter}`,
      enemyId: hit.enemy.id,
      zone: hit.zone,
      localOffset,
    });

    if (this.deadEyeMarks.length >= this.ammo) {
      this.deadEyeFiring = true;
      this.volleyTimer = 0.08;
    }
    return true;
  }

  /**
   * Standard manual revolver shot (or triggers Dead Eye mark/volley if Dead Eye is active).
   */
  fireManualShot(
    camera: THREE.Camera,
    muzzleWorldPos: THREE.Vector3,
    raycastOcclusion?: (from: THREE.Vector3, to: THREE.Vector3) => THREE.Vector3 | null
  ): {
    fired: boolean;
    marked: boolean;
    hitPoint: THREE.Vector3 | null;
    hitEnemy: boolean;
    killedEnemy: EnemyEntity | null;
    emptyClick: boolean;
  } {
    if (this.deadEyeActive) {
      if (this.deadEyeFiring) {
        return { fired: false, marked: false, hitPoint: null, hitEnemy: false, killedEnemy: null, emptyClick: false };
      }
      const marked = this.tryMarkTargetUnderCrosshair(camera);
      if (marked) {
        return { fired: false, marked: true, hitPoint: null, hitEnemy: false, killedEnemy: null, emptyClick: false };
      }
      // If clicked with marks already painted, unleash volley!
      if (this.deadEyeMarks.length > 0) {
        this.deadEyeFiring = true;
        this.volleyTimer = 0;
        return { fired: false, marked: false, hitPoint: null, hitEnemy: false, killedEnemy: null, emptyClick: false };
      }
      return { fired: false, marked: false, hitPoint: null, hitEnemy: false, killedEnemy: null, emptyClick: false };
    }

    if (this.reloading || this.shotCooldown > 0) {
      return { fired: false, marked: false, hitPoint: null, hitEnemy: false, killedEnemy: null, emptyClick: false };
    }
    if (this.ammo <= 0) {
      this.startReload();
      return { fired: false, marked: false, hitPoint: null, hitEnemy: false, killedEnemy: null, emptyClick: true };
    }

    this.ammo -= 1;
    this.shotCooldown = this.weapon.fireRateSec;

    let hit = this.raycastEnemies(camera);
    let endPoint: THREE.Vector3;
    if (hit && hit.point.distanceTo(muzzleWorldPos) <= this.weapon.range) {
      const blockedPt = raycastOcclusion?.(muzzleWorldPos, hit.point) ?? null;
      if (blockedPt) {
        hit = null;
        endPoint = blockedPt;
      } else {
        endPoint = hit.point;
      }
    } else {
      this.raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      const origin = this.raycaster.ray.origin;
      const rayDir = this.raycaster.ray.direction;
      let hitT = Math.min(95, this.weapon.range);
      for (let t = 4; t <= hitT; t += 2.0) {
        const px = origin.x + rayDir.x * t;
        const py = origin.y + rayDir.y * t;
        const pz = origin.z + rayDir.z * t;
        if (py <= groundHeightAt(px, pz) + 0.08) {
          hitT = t;
          break;
        }
      }
      endPoint = origin.clone().addScaledVector(rayDir, hitT);
      const blockedPt = raycastOcclusion?.(muzzleWorldPos, endPoint) ?? null;
      if (blockedPt) {
        endPoint = blockedPt;
      }
    }

    // Multiple buckshot tracers for Double-Barrel Coach Shotgun!
    if (this.weapon.pellets > 1) {
      for (let p = 0; p < this.weapon.pellets; p++) {
        const spreadPt = endPoint.clone().add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 1.4,
            (Math.random() - 0.5) * 1.1,
            (Math.random() - 0.5) * 1.4
          )
        );
        this.spawnTracer(muzzleWorldPos, spreadPt, '#ffba66');
      }
    } else {
      this.spawnTracer(muzzleWorldPos, endPoint, '#ffd27f');
    }

    let killedEnemy: EnemyEntity | null = null;
    if (hit && hit.point.distanceTo(muzzleWorldPos) <= this.weapon.range) {
      const dmg = hit.zone === 'head' ? this.weapon.damageHead : this.weapon.damageBody;
      killedEnemy = this.applyDamageToEnemy(hit.enemy, dmg);
      this.hitMarkerAlpha = 1;
    }

    if (this.ammo === 0) {
      this.startReload();
    }

    return {
      fired: true,
      marked: false,
      hitPoint: endPoint,
      hitEnemy: !!hit,
      killedEnemy,
      emptyClick: false,
    };
  }

  private raycastEnemies(camera: THREE.Camera): {
    enemy: EnemyEntity;
    zone: 'head' | 'body';
    point: THREE.Vector3;
  } | null {
    const meshes: THREE.Object3D[] = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      meshes.push(e.headHitbox, e.bodyHitbox);
    }
    if (meshes.length === 0) return null;

    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (hits.length > 0 && hits[0].distance < 150) {
      const data = hits[0].object.userData as { enemyId: string; zone: 'head' | 'body' };
      const enemy = this.getEnemyById(data.enemyId);
      if (enemy && enemy.alive) {
        return { enemy, zone: data.zone, point: hits[0].point.clone() };
      }
    }

    // Generous magnetic aim-assist cone for smooth horseback & Dead Eye shooting!
    const ray = this.raycaster.ray;
    let best: { enemy: EnemyEntity; zone: 'head' | 'body'; point: THREE.Vector3; score: number } | null = null;
    const tmpPos = new THREE.Vector3();
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.bodyHitbox.getWorldPosition(tmpPos);
      const dist = ray.origin.distanceTo(tmpPos);
      if (dist > 135) continue;
      const closest = ray.distanceToPoint(tmpPos);
      const assistRadius = this.deadEyeActive ? 1.45 : 0.92;
      if (closest < assistRadius) {
        const score = closest + dist * 0.004;
        if (!best || score < best.score) {
          best = { enemy: e, zone: 'body', point: tmpPos.clone(), score };
        }
      }
    }
    return best ? { enemy: best.enemy, zone: best.zone, point: best.point } : null;
  }

  private applyDamageToEnemy(enemy: EnemyEntity, damage: number): EnemyEntity | null {
    if (!enemy.alive) return null;
    enemy.hp -= damage;
    enemy.hitFlashTimer = 0.16;
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      enemy.alive = false;
      this.deadEye = Math.min(100, this.deadEye + 18);
      return enemy;
    }
    return null;
  }

  /**
   * Close-range unarmed melee punch hit detection against living outlaw enemies.
   * Zero per-frame heap allocations (uses pre-allocated scratch vectors).
   */
  performMeleePunch(
    origin: THREE.Vector3,
    forward: THREE.Vector3,
    onHit: (hitPos: THREE.Vector3, killed: boolean, name: string, boss: boolean) => void
  ): boolean {
    const MELEE_RANGE = 2.75;
    const MELEE_MAX_DY = 1.8;
    const MELEE_MIN_DOT = 0.35;
    const MELEE_DAMAGE = 32;

    this.tmpForwardHoriz.set(forward.x, 0, forward.z);
    const fwdLenSq = this.tmpForwardHoriz.lengthSq();
    if (fwdLenSq > 1e-6) {
      this.tmpForwardHoriz.multiplyScalar(1 / Math.sqrt(fwdLenSq));
    } else {
      this.tmpForwardHoriz.set(0, 0, -1);
    }

    let bestEnemy: EnemyEntity | null = null;
    let bestHorizDist = MELEE_RANGE + 1;
    let bestDirX = this.tmpForwardHoriz.x;
    let bestDirZ = this.tmpForwardHoriz.z;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;

      this.tmpDiff.set(
        e.position.x - origin.x,
        e.position.y - origin.y,
        e.position.z - origin.z
      );

      if (Math.abs(this.tmpDiff.y) >= MELEE_MAX_DY) continue;

      const horizDist = Math.hypot(this.tmpDiff.x, this.tmpDiff.z);
      if (horizDist > MELEE_RANGE) continue;

      if (horizDist > 0.001) {
        const invDist = 1 / horizDist;
        const nx = this.tmpDiff.x * invDist;
        const nz = this.tmpDiff.z * invDist;
        const dot = nx * this.tmpForwardHoriz.x + nz * this.tmpForwardHoriz.z;
        if (dot <= MELEE_MIN_DOT) continue;
        if (horizDist < bestHorizDist) {
          bestHorizDist = horizDist;
          bestEnemy = e;
          bestDirX = nx;
          bestDirZ = nz;
        }
      } else if (horizDist < bestHorizDist) {
        bestHorizDist = horizDist;
        bestEnemy = e;
        bestDirX = this.tmpForwardHoriz.x;
        bestDirZ = this.tmpForwardHoriz.z;
      }
    }

    if (!bestEnemy) return false;

    const killedEnemy = this.applyDamageToEnemy(bestEnemy, MELEE_DAMAGE);
    bestEnemy.hitFlashTimer = 0.28;
    bestEnemy.fireCooldown = Math.max(bestEnemy.fireCooldown, 0.55);
    const knockSpeed = killedEnemy ? 6.4 : 5.4;
    bestEnemy.knockbackVelX = bestDirX * knockSpeed;
    bestEnemy.knockbackVelZ = bestDirZ * knockSpeed;
    this.hitMarkerAlpha = 1;

    this.tmpMeleeHitPos.set(
      bestEnemy.position.x,
      bestEnemy.position.y + 1.48,
      bestEnemy.position.z
    );
    onHit(this.tmpMeleeHitPos, killedEnemy !== null, bestEnemy.name, bestEnemy.boss);
    return true;
  }

  triggerHitMarker() {
    this.hitMarkerAlpha = 1;
  }

  spawnManualTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex = '#ffd27f') {
    this.spawnTracer(from, to, colorHex);
  }

  /**
   * Raycast center crosshair against fallen dead Outlaw / Boss corpses so players can shoot bodies!
   */
  raycastDeadEnemyCorpse(camera: THREE.Camera): { enemy: EnemyEntity; point: THREE.Vector3 } | null {
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const ray = this.raycaster.ray;
    let bestDist = this.weapon.range;
    let best: { enemy: EnemyEntity; point: THREE.Vector3 } | null = null;
    const tmpPt = new THREE.Vector3();
    const closest = new THREE.Vector3();

    for (const e of this.enemies) {
      if (e.alive) continue;
      const fx = -Math.sin(e.heading);
      const fz = -Math.cos(e.heading);
      for (const along of [0.2, 0.75, 1.3, 1.75]) {
        tmpPt.set(e.position.x + fx * along, e.position.y + 0.22, e.position.z + fz * along);
        ray.closestPointToPoint(tmpPt, closest);
        const dRay = ray.origin.distanceTo(closest);
        if (dRay < bestDist && closest.distanceTo(tmpPt) < 0.65) {
          bestDist = dRay;
          best = { enemy: e, point: closest.clone() };
        }
      }
    }
    if (best) {
      best.enemy.corpseTwitchTimer = 0.24;
    }
    return best;
  }

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex: string) {
    const slot = this.tracerPool[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracerPool.length;
    const arr = slot.posAttr.array as Float32Array;
    arr[0] = from.x;
    arr[1] = from.y;
    arr[2] = from.z;
    arr[3] = to.x;
    arr[4] = to.y;
    arr[5] = to.z;
    slot.posAttr.needsUpdate = true;
    slot.mat.color.set(colorHex);
    slot.mat.opacity = 0.92;
    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.14;
    slot.line.visible = true;
  }

  getProjectedDeadEyeMarks(camera: THREE.Camera): DeadEyeMarkView[] {
    const out: DeadEyeMarkView[] = [];
    const worldPt = new THREE.Vector3();
    for (const m of this.deadEyeMarks) {
      const enemy = this.getEnemyById(m.enemyId);
      if (!enemy) continue;
      worldPt.copy(enemy.position).add(m.localOffset);
      worldPt.project(camera);
      const visible = worldPt.z < 1 && worldPt.z > -1;
      out.push({
        id: m.id,
        enemyId: m.enemyId,
        screenX: (worldPt.x * 0.5 + 0.5) * 100,
        screenY: (-worldPt.y * 0.5 + 0.5) * 100,
        visible,
      });
    }
    return out;
  }

  update(
    rawDt: number,
    scaledDt: number,
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    muzzlePos: THREE.Vector3,
    callbacks: {
      onVolleyShot: (hitPoint: THREE.Vector3, killed: EnemyEntity | null) => void;
      onAutoMark: () => void;
      onEnemyShot: (enemyPos: THREE.Vector3, hitPlayer: boolean) => void;
      onDuelBell: () => void;
      onPlayerDied: () => void;
    },
    duelFocusHeld: boolean,
    colliders?: ColliderRegistry,
    raycastOcclusion?: (from: THREE.Vector3, to: THREE.Vector3) => THREE.Vector3 | null
  ) {
    this.shotCooldown = Math.max(0, this.shotCooldown - rawDt);
    this.hitMarkerAlpha = Math.max(0, this.hitMarkerAlpha - rawDt * 3.4);
    this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - rawDt * 2.2);
    this.sweepMarkCooldown = Math.max(0, this.sweepMarkCooldown - rawDt);

    // Reload timer
    if (this.reloading) {
      this.reloadTimer += rawDt;
      if (this.reloadTimer >= this.reloadDuration) {
        this.reloading = false;
        this.ammo = this.maxAmmo;
      }
    }

    // Passive health & Dead Eye recovery outside active combat
    if (this.aliveCount === 0 && !this.deadEyeActive) {
      this.health = Math.min(100, this.health + 9 * rawDt);
      this.deadEye = Math.min(100, this.deadEye + 7 * rawDt);
    } else if (!this.deadEyeActive) {
      this.deadEye = Math.min(100, this.deadEye + 2.5 * rawDt);
    }

    // High-Noon Duel State Machine
    if (this.duel.active) {
      const opp = this.duelOpponentId ? this.getEnemyById(this.duelOpponentId) : null;
      if (this.duel.phase === 'tension') {
        const rate = duelFocusHeld ? 0.45 : 0.28;
        this.duel.tension = Math.min(1, this.duel.tension + rate * rawDt);
        if (this.duel.tension >= 1) {
          this.duel.phase = 'draw';
          this.duel.drawTimer = 1;
          this.duel.prompt = 'DRAW! AIM & CLICK TO PAINT AND FIRE';
          this.deadEyeActive = true;
          this.deadEyeFiring = false;
          this.deadEyeMarks = [];
          callbacks.onDuelBell();
        }
      } else if (this.duel.phase === 'draw') {
        if (!opp || !opp.alive) {
          this.duel.phase = 'resolved';
          this.duel.active = false;
          this.deadEyeActive = false;
          this.deadEyeFiring = false;
          this.duelOnWin?.();
        } else {
          this.duel.drawTimer = Math.max(0, this.duel.drawTimer - rawDt / 3.4);
          if (this.duel.drawTimer <= 0 && !this.deadEyeFiring) {
            // Opponent fired first!
            this.duel.phase = 'failed';
            this.deadEyeActive = false;
            this.deadEyeFiring = false;
            this.damageFlashAlpha = 1;
            this.health = Math.max(15, this.health - 55);
            callbacks.onEnemyShot(opp.position, true);
            this.duel.active = false;
            this.duelOnLose?.();
          }
        }
      }
    }

    // Dead Eye active drain, auto-paint sweep & sequential volley
    if (this.deadEyeActive) {
      if (this.deadEyeFiring) {
        this.volleyTimer -= rawDt;
        if (this.volleyTimer <= 0) {
          const mark = this.deadEyeMarks.shift();
          if (mark && this.ammo > 0) {
            this.ammo -= 1;
            const enemy = this.getEnemyById(mark.enemyId);
            const targetPt = enemy
              ? enemy.position.clone().add(mark.localOffset)
              : muzzlePos.clone().add(new THREE.Vector3(0, 0, -30));
            this.spawnTracer(muzzlePos, targetPt, '#ff6b4a');

            let killed: EnemyEntity | null = null;
            if (enemy && enemy.alive) {
              const dmg = this.duel.active ? 200 : mark.zone === 'head' ? 120 : 68;
              killed = this.applyDamageToEnemy(enemy, dmg);
              this.hitMarkerAlpha = 1;
            }
            callbacks.onVolleyShot(targetPt, killed);
            this.volleyTimer = 0.14;
          } else {
            this.deadEyeFiring = false;
            this.deadEyeActive = false;
            this.deadEyeMarks = [];
            if (this.ammo === 0) this.startReload();
          }
        }
      } else {
        // Gentle sweep-tagging so moving crosshair across enemies paints marks fluidly
        if (this.sweepMarkCooldown <= 0 && this.deadEyeMarks.length < this.ammo) {
          const hit = this.raycastEnemies(camera);
          if (hit) {
            const alreadyMarkedCount = this.deadEyeMarks.filter((m) => m.enemyId === hit.enemy.id).length;
            const maxAutoOnOne = hit.enemy.boss ? 2 : 1;
            if (alreadyMarkedCount < maxAutoOnOne) {
              const localOffset = hit.point.clone().sub(hit.enemy.position);
              this.deadEyeMarks.push({
                id: `m_${++this.markCounter}`,
                enemyId: hit.enemy.id,
                zone: hit.zone,
                localOffset,
              });
              this.sweepMarkCooldown = 0.28;
              callbacks.onAutoMark();
            }
          }
        }

        if (!this.duel.active) {
          this.deadEye = Math.max(0, this.deadEye - 14.5 * rawDt);
          if (this.deadEye <= 0) {
            if (this.deadEyeMarks.length > 0) {
              this.deadEyeFiring = true;
              this.volleyTimer = 0;
            } else {
              this.deadEyeActive = false;
            }
          }
        }
      }
    }

    // Decay dynamic outlaw gunfire flash light
    if (this.enemyMuzzleLightTimer > 0) {
      this.enemyMuzzleLightTimer = Math.max(0, this.enemyMuzzleLightTimer - rawDt);
      const et = this.enemyMuzzleLightTimer / 0.12;
      this.enemyMuzzleLight.intensity = 28.0 * et * et;
    }

    // Update enemy AI, movement & firing
    for (const e of this.enemies) {
      if (e.muzzleTimer > 0) {
        e.muzzleTimer -= rawDt;
        if (e.muzzleTimer <= 0) e.muzzleFlash.visible = false;
      }

      // Smooth melee knockback recoil away from Silas (respects world colliders)
      if (Math.abs(e.knockbackVelX) > 0.02 || Math.abs(e.knockbackVelZ) > 0.02) {
        const kbX = e.position.x + e.knockbackVelX * rawDt;
        const kbZ = e.position.z + e.knockbackVelZ * rawDt;
        if (colliders) {
          const res = colliders.resolve(kbX, kbZ, 0.55, e.position.y);
          e.position.x = res.x;
          e.position.z = res.z;
        } else {
          e.position.x = kbX;
          e.position.z = kbZ;
        }
        e.position.y = groundHeightAt(e.position.x, e.position.z);
        e.group.position.copy(e.position);
        const kbDecay = Math.max(0, 1 - rawDt * 11.5);
        e.knockbackVelX *= kbDecay;
        e.knockbackVelZ *= kbDecay;
      }

      if (!e.alive) {
        if (e.corpseTwitchTimer > 0) {
          e.corpseTwitchTimer = Math.max(0, e.corpseTwitchTimer - rawDt);
        }
        if (e.fallProgress < 1) {
          e.fallProgress = Math.min(1, e.fallProgress + scaledDt * 2.8);
        }
        const twitch = e.corpseTwitchTimer > 0 ? Math.sin(e.corpseTwitchTimer * 68) * 0.14 : 0;
        e.group.rotation.x = -e.fallProgress * (Math.PI * 0.48) + twitch;
        e.group.rotation.z = twitch * 0.7;
        e.group.position.y =
          groundHeightAt(e.position.x, e.position.z) +
          0.15 * (1 - e.fallProgress) +
          Math.abs(twitch) * 0.25;
        continue;
      }

      // Face player
      const dx = playerPos.x - e.position.x;
      const dz = playerPos.z - e.position.z;
      const dist = Math.hypot(dx, dz);
      e.heading = Math.atan2(-dx, -dz);
      e.group.rotation.y = e.heading;

      // Hit flinch highlight & upper-body recoil snap
      if (e.hitFlashTimer > 0) {
        e.hitFlashTimer = Math.max(0, e.hitFlashTimer - rawDt);
        e.group.rotation.z = Math.sin(e.hitFlashTimer * 45) * 0.14;
        e.group.rotation.x = Math.min(0.24, e.hitFlashTimer * 0.95);
      } else {
        e.group.rotation.z = 0;
        e.group.rotation.x = 0;
      }

      if (e.duelist && this.duel.active) {
        // Duelist stands tense in standoff until draw ends
        continue;
      }

      // Active shootout AI: strafe around home position and fire telegraphed bursts
      if (dist < 115) {
        e.strafeTimer -= scaledDt;
        if (e.strafeTimer <= 0) {
          e.strafeDir *= -1;
          e.strafeTimer = 1.8 + Math.random() * 2.2;
        }
        const perpX = Math.cos(e.heading) * e.strafeDir;
        const perpZ = -Math.sin(e.heading) * e.strafeDir;
        const moveSpeed = e.boss ? 2.6 : 2.1;
        const candX = e.position.x + perpX * moveSpeed * scaledDt;
        const candZ = e.position.z + perpZ * moveSpeed * scaledDt;
        if (Math.hypot(candX - e.homePos.x, candZ - e.homePos.z) < 12) {
          if (colliders) {
            const res = colliders.resolve(candX, candZ, 0.55, e.position.y);
            e.position.x = res.x;
            e.position.z = res.z;
            if (res.hit) e.strafeDir *= -1;
          } else {
            e.position.x = candX;
            e.position.z = candZ;
          }
          e.position.y = groundHeightAt(e.position.x, e.position.z);
          e.group.position.copy(e.position);
        }

        e.fireCooldown -= scaledDt;
        if (e.fireCooldown <= 0 && dist < 95) {
          const startPt = e.position.clone().add(new THREE.Vector3(0, 1.55, 0));
          const targetChest = playerPos.clone().add(new THREE.Vector3(0, 1.32, 0));
          const targetHead = playerPos.clone().add(new THREE.Vector3(0, 1.72, 0));

          // Strict 3D line-of-sight check: enemies CANNOT shoot through walls, floors, roofs, rocks, mesas, or terrain!
          let visibleTarget: THREE.Vector3 | null = targetChest;
          if (raycastOcclusion) {
            const chestBlocked = raycastOcclusion(startPt, targetChest);
            if (chestBlocked) {
              const headBlocked = raycastOcclusion(startPt, targetHead);
              visibleTarget = headBlocked ? null : targetHead;
            }
          }

          if (!visibleTarget) {
            // Line of sight is obstructed by a wall, floor, or terrain — hold fire and reposition
            e.fireCooldown = 0.4 + Math.random() * 0.35;
            e.strafeTimer = Math.min(e.strafeTimer, 0.45);
            continue;
          }

          e.fireCooldown = e.boss ? 1.55 + Math.random() * 0.8 : 2.2 + Math.random() * 1.4;
          e.muzzleFlash.visible = true;
          e.muzzleTimer = 0.09;
          this.enemyMuzzleLight.position.set(e.position.x, e.position.y + 1.55, e.position.z);
          this.enemyMuzzleLight.intensity = 28.0;
          this.enemyMuzzleLightTimer = 0.12;

          const accuracy = e.boss ? 0.56 : 0.4;
          let hitPlayer = Math.random() < accuracy * Math.max(0.35, 1 - dist / 130);
          let endPt = visibleTarget
            .clone()
            .add(
              new THREE.Vector3(
                hitPlayer ? 0 : (Math.random() - 0.5) * 3.2,
                hitPlayer ? 0 : (Math.random() - 0.5) * 1.1,
                hitPlayer ? 0 : (Math.random() - 0.5) * 3.2
              )
            );

          // Clip tracer & verify actual bullet trajectory cannot clip through any wall or floor
          if (raycastOcclusion) {
            const wallHit = raycastOcclusion(startPt, endPt);
            if (wallHit) {
              endPt = wallHit;
              hitPlayer = false;
            }
          }

          this.spawnTracer(startPt, endPt, '#ff9d5c');

          if (hitPlayer) {
            const dmg = e.boss ? 15 : 10;
            this.health = Math.max(0, this.health - dmg);
            this.damageFlashAlpha = 0.85;
            if (this.health <= 0) {
              callbacks.onPlayerDied();
            }
          }
          callbacks.onEnemyShot(e.position, hitPlayer);
        }
      }
    }

    // Fade pooled bullet tracers (zero allocations / zero disposals!)
    for (let i = 0; i < this.tracerPool.length; i++) {
      const tr = this.tracerPool[i];
      if (!tr.active) continue;
      tr.age += rawDt;
      if (tr.age >= tr.maxAge) {
        tr.active = false;
        tr.line.visible = false;
      } else {
        tr.mat.opacity = 1 - tr.age / tr.maxAge;
      }
    }
  }

  applyCameraCulling(
    isInView: (cx: number, cy: number, cz: number, radius: number, maxDist?: number) => boolean,
    enabled: boolean
  ) {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!enabled || this.duel.active) {
        e.group.visible = true;
      } else {
        e.group.visible = isInView(e.position.x, e.position.y + 1.2, e.position.z, 2.8, 280);
      }
    }
  }

  dispose() {
    this.clearEnemies();
    for (const tr of this.tracerPool) {
      tr.line.geometry.dispose();
      tr.mat.dispose();
      this.scene.remove(tr.line);
    }
    this.tracerPool = [];
  }
}
