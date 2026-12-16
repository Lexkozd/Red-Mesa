import * as THREE from 'three';
import { groundHeightAt } from './terrain';

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
  endSize: number;
  color: THREE.Color;
  endColor: THREE.Color;
  hasColorLerp: boolean;
  gravity: number;
  drag: number;
  stretch: number;
  turbulence: number;
  phase: number;
}

interface WaterRing {
  active: boolean;
  x: number;
  y: number;
  z: number;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  rotY: number;
}

interface WoodSplinter {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Vector3;
  angVel: THREE.Vector3;
  age: number;
  maxAge: number;
  sx: number;
  sy: number;
  sz: number;
}

function createBloodDecalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Rich arterial dark crimson central blood pool with irregular splatter streaks & micro-droplets
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 86);
  g.addColorStop(0, 'rgba(72, 4, 4, 0.97)');
  g.addColorStop(0.45, 'rgba(118, 10, 8, 0.92)');
  g.addColorStop(0.78, 'rgba(148, 16, 12, 0.65)');
  g.addColorStop(1, 'rgba(60, 5, 4, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(128, 128, 86, 0, Math.PI * 2);
  ctx.fill();

  // Organic arterial splatter streaks radiating out from center
  for (let s = 0; s < 14; s++) {
    const a = (s / 14) * Math.PI * 2 + (s % 3) * 0.14;
    const len = 54 + ((s * 29) % 58);
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(a);
    ctx.fillStyle = s % 2 === 0 ? 'rgba(96, 8, 7, 0.88)' : 'rgba(132, 14, 10, 0.82)';
    ctx.beginPath();
    ctx.ellipse(len * 0.52, 0, len * 0.48, 5 + (s % 6) * 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Scattered satellite droplets
  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2 + (i % 5) * 0.17;
    const dist = 48 + ((i * 31) % 70);
    const rad = 3 + ((i * 9) % 12);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(135, 14, 10, 0.9)' : 'rgba(84, 6, 5, 0.85)';
    ctx.beginPath();
    ctx.arc(128 + Math.cos(a) * dist, 128 + Math.sin(a) * dist, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWaterRingTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  // Outer frothy whitewater ring
  const g1 = ctx.createRadialGradient(64, 64, 34, 64, 64, 60);
  g1.addColorStop(0, 'rgba(225, 245, 250, 0.0)');
  g1.addColorStop(0.45, 'rgba(242, 252, 255, 0.72)');
  g1.addColorStop(0.72, 'rgba(255, 255, 255, 0.85)');
  g1.addColorStop(1, 'rgba(220, 242, 248, 0.0)');
  ctx.fillStyle = g1;
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();

  // Secondary inner ripple crest
  const g2 = ctx.createRadialGradient(64, 64, 14, 64, 64, 34);
  g2.addColorStop(0, 'rgba(215, 240, 246, 0.0)');
  g2.addColorStop(0.5, 'rgba(235, 248, 252, 0.42)');
  g2.addColorStop(1, 'rgba(215, 240, 246, 0.0)');
  ctx.fillStyle = g2;
  ctx.beginPath();
  ctx.arc(64, 64, 34, 0, Math.PI * 2);
  ctx.fill();

  // Frothy organic foam flecks along outer rim
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (i % 3) * 0.11;
    const r = 45 + (i % 5) * 1.9;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.68)' : 'rgba(222, 244, 249, 0.52)';
    ctx.beginPath();
    ctx.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2.2 + (i % 3) * 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class FrontierParticles {
  // Pre-allocated hard ceiling pool (ZERO runtime allocations!)
  private readonly maxCount = 1200;
  private activeCap = 1050;
  private activeRingCap = 96;
  private qualityScale = 1.7;
  private drawDistance = 860;
  private recycleCursor = 0;
  private simTime = 0;

  private particles: Particle[] = [];
  private activeCount = 0;
  private mesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  private zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  // Persistent 3D Ground Blood Splatter Pool Ring Buffer (180 layered crimson pools!)
  private readonly maxDecals = 180;
  private decalCount = 0;
  private decalMesh: THREE.InstancedMesh;
  private decalCursor = 0;
  private decalTex: THREE.CanvasTexture;

  // Pooled Expanding River Surface Foam Rings for Swimming / Wading Splashes!
  private readonly maxRings = 96;
  private rings: WaterRing[] = [];
  private activeRingCount = 0;
  private ringRecycleCursor = 0;
  private ringMesh: THREE.InstancedMesh;
  private ringTex: THREE.CanvasTexture;
  private ringColorTmp = new THREE.Color();

  // Dedicated Pre-Allocated Pool of Tapered Elongated Wood Splinter Shards (for shootable train shutters!)
  private readonly maxSplinters = 180;
  private activeSplinterCap = 180;
  private splinters: WoodSplinter[] = [];
  private activeSplinterCount = 0;
  private splinterRecycleCursor = 0;
  private splinterMesh: THREE.InstancedMesh;
  private readonly tmpNorm = new THREE.Vector3();
  private readonly tmpTan1 = new THREE.Vector3();
  private readonly tmpTan2 = new THREE.Vector3();
  private readonly tmpRefUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpRefSide = new THREE.Vector3(1, 0, 0);

  constructor(scene: THREE.Scene) {
    // Low-poly 20-tri icosahedron + lightweight Lambert shader (4x fewer tris & zero PBR fragment cost!)
    const geo = new THREE.IcosahedronGeometry(0.17, 0);
    const mat = new THREE.MeshLambertMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.maxCount);
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    const initColor = new THREE.Color('#c8a782');
    for (let i = 0; i < this.maxCount; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 1,
        size: 1,
        endSize: 2,
        color: new THREE.Color('#c8a782'),
        endColor: new THREE.Color('#c8a782'),
        hasColorLerp: false,
        gravity: 0,
        drag: 0.5,
        stretch: 1,
        turbulence: 0,
        phase: 0,
      });
      this.mesh.setMatrixAt(i, this.zeroMatrix);
      this.mesh.setColorAt(i, initColor);
    }

    // Ground Blood Splatter Decals (lightweight Lambert shader + compact draw count!)
    this.decalTex = createBloodDecalTexture();
    const decalGeo = new THREE.PlaneGeometry(1.5, 1.5);
    decalGeo.rotateX(-Math.PI / 2);
    const decalMat = new THREE.MeshLambertMaterial({
      map: this.decalTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.decalMesh = new THREE.InstancedMesh(decalGeo, decalMat, this.maxDecals);
    this.decalMesh.count = 0;
    this.decalMesh.frustumCulled = false;
    for (let i = 0; i < this.maxDecals; i++) {
      this.decalMesh.setMatrixAt(i, this.zeroMatrix);
    }

    // Expanding Surface Water Foam / Ripple Rings
    this.ringTex = createWaterRingTexture();
    const ringGeo = new THREE.PlaneGeometry(1.0, 1.0);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      map: this.ringTex,
      color: '#ffffff',
      transparent: true,
      opacity: 0.74,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this.ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, this.maxRings);
    this.ringMesh.count = 0;
    this.ringMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringMesh.frustumCulled = false;
    const initRingCol = new THREE.Color('#e2f4f8');
    for (let i = 0; i < this.maxRings; i++) {
      this.rings.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        age: 0,
        maxAge: 1,
        startScale: 0.6,
        endScale: 2.2,
        rotY: 0,
      });
      this.ringMesh.setMatrixAt(i, this.zeroMatrix);
      this.ringMesh.setColorAt(i, initRingCol);
    }

    // Dedicated Elongated Tapered Wood Splinter Shard Pool (warm cedar/pine tones, zero runtime allocations!)
    const splinterGeo = new THREE.BoxGeometry(0.055, 0.022, 0.34);
    const spPos = splinterGeo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < spPos.count; v++) {
      const vz = spPos.getZ(v);
      // Taper both ends asymmetrically so shards look sharply splintered rather than blunt rectangles
      if (vz > 0.08) {
        spPos.setX(v, spPos.getX(v) * 0.28);
        spPos.setY(v, spPos.getY(v) * 0.55);
      } else if (vz < -0.08) {
        spPos.setX(v, spPos.getX(v) * 0.52);
        spPos.setY(v, spPos.getY(v) * 0.72);
      }
    }
    splinterGeo.computeVertexNormals();
    const splinterMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.86,
      metalness: 0.02,
    });
    this.splinterMesh = new THREE.InstancedMesh(splinterGeo, splinterMat, this.maxSplinters);
    this.splinterMesh.count = 0;
    this.splinterMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.splinterMesh.frustumCulled = false;
    this.splinterMesh.castShadow = false;
    this.splinterMesh.receiveShadow = false;
    const woodTones = ['#b8844c', '#8f5e32', '#cfa066', '#a3703e', '#7a4d28'];
    for (let i = 0; i < this.maxSplinters; i++) {
      this.splinters.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        age: 0,
        maxAge: 1.2,
        sx: 1,
        sy: 1,
        sz: 1,
      });
      this.splinterMesh.setMatrixAt(i, this.zeroMatrix);
      this.tmpColor.set(woodTones[i % woodTones.length]);
      this.splinterMesh.setColorAt(i, this.tmpColor);
    }
    if (this.splinterMesh.instanceColor) this.splinterMesh.instanceColor.needsUpdate = true;

    scene.add(this.mesh, this.decalMesh, this.ringMesh, this.splinterMesh);
  }

  /**
   * Scales particle burst fullness & active pool budget cleanly for Low (0.7) / Medium (1.0) / High (1.7) / Ultra (2.4),
   * while strictly enforcing the pre-allocated hard performance cap (1200 pooled particles, zero runtime allocations).
   */
  setMaxQualityScale(scale: number) {
    const s = THREE.MathUtils.clamp(scale, 0.45, 2.5);
    this.qualityScale = s;
    this.activeCap = Math.min(this.maxCount, Math.max(280, Math.round(620 * s)));
    this.activeRingCap = this.maxRings;
    this.activeSplinterCap = this.maxSplinters;
    if (this.activeCount > this.activeCap) {
      for (let i = this.activeCap; i < this.activeCount; i++) {
        this.particles[i].active = false;
      }
      this.activeCount = this.activeCap;
      this.mesh.count = this.activeCount;
    }
  }

  /** Convenience alias matching engine wiring conventions. */
  setQualityScale(scale: number) {
    this.setMaxQualityScale(scale);
  }

  /**
   * Syncs particle render range with the unified Draw Distance so train smoke plumes, splashes,
   * campfire embers & combat particles remain visible all the way across the active draw distance.
   */
  setDrawDistance(dist: number) {
    if (!Number.isFinite(dist)) return;
    this.drawDistance = THREE.MathUtils.clamp(dist, 180, 6500);
    // Keep all pooled instanced particle meshes unculled so distant locomotive smoke plumes never pop out early!
    this.mesh.frustumCulled = false;
    this.decalMesh.frustumCulled = false;
    this.ringMesh.frustumCulled = false;
    this.splinterMesh.frustumCulled = false;
  }

  getDrawDistance(): number {
    return this.drawDistance;
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    size: number,
    endSize: number,
    hex: string,
    gravity: number,
    drag = 0.6,
    stretch = 1.0,
    endHex?: string,
    turbulence = 0
  ) {
    // O(1) compact pool allocation honoring activeCap (smooth rotating recycle when full!)
    let idx: number;
    if (this.activeCount < this.activeCap) {
      idx = this.activeCount++;
    } else {
      idx = this.recycleCursor % this.activeCap;
      this.recycleCursor = (this.recycleCursor + 1) % this.activeCap;
    }
    const p = this.particles[idx];
    p.active = true;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.age = 0;
    p.maxAge = maxAge;
    p.size = size;
    p.endSize = endSize;
    p.color.set(hex);
    if (endHex) {
      p.endColor.set(endHex);
      p.hasColorLerp = true;
    } else {
      p.hasColorLerp = false;
    }
    p.gravity = gravity;
    p.drag = drag;
    p.stretch = stretch;
    p.turbulence = turbulence;
    p.phase = Math.random() * Math.PI * 2;
    this.mesh.setColorAt(idx, p.color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private spawnWaterRing(
    x: number,
    y: number,
    z: number,
    maxAge: number,
    startScale: number,
    endScale: number
  ) {
    let idx: number;
    if (this.activeRingCount < this.activeRingCap) {
      idx = this.activeRingCount++;
    } else {
      idx = this.ringRecycleCursor % this.activeRingCap;
      this.ringRecycleCursor = (this.ringRecycleCursor + 1) % this.activeRingCap;
    }
    const r = this.rings[idx];
    r.active = true;
    r.x = x;
    r.y = y;
    r.z = z;
    r.age = 0;
    r.maxAge = maxAge;
    r.startScale = startScale;
    r.endScale = endScale;
    r.rotY = Math.random() * Math.PI * 2;
  }

  /**
   * Visceral multi-layered directional arterial blood spray + crimson mist + multiple persistent ground blood pools!
   */
  emitBloodSplatter(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    intense = false,
    corpseHit = false
  ) {
    const droplets = corpseHit ? 54 : intense ? 44 : 26;
    const tones = ['#7d0a06', '#a8120c', '#4f0504', '#cc1b12', '#8f0d09'];

    // Directional high-velocity arterial droplets arcing outward with gravity
    for (let i = 0; i < droplets; i++) {
      const spd = (corpseHit ? 3.4 : intense ? 4.8 : 3.2) + Math.random() * 5.2;
      const spread = corpseHit ? 3.2 : intense ? 2.8 : 1.9;
      const upwardBoost = corpseHit ? 2.4 + Math.random() * 3.4 : 1.4 + Math.random() * 2.8;
      this.spawn(
        x + (Math.random() - 0.5) * 0.3,
        y + (Math.random() - 0.5) * 0.25,
        z + (Math.random() - 0.5) * 0.3,
        dirX * spd + (Math.random() - 0.5) * spread,
        dirY * spd + upwardBoost,
        dirZ * spd + (Math.random() - 0.5) * spread,
        0.42 + Math.random() * 0.48,
        0.28 + Math.random() * 0.34,
        0.09,
        tones[i % tones.length],
        -12.8,
        0.35,
        1.9
      );
    }

    // Thick hanging crimson blood-mist clouds right at impact
    const mistCount = corpseHit ? 11 : intense ? 9 : 5;
    for (let m = 0; m < mistCount; m++) {
      this.spawn(
        x + (Math.random() - 0.5) * 0.35,
        y + (Math.random() - 0.5) * 0.3,
        z + (Math.random() - 0.5) * 0.35,
        dirX * 1.3 + (Math.random() - 0.5) * 1.4,
        0.55 + Math.random() * 1.05,
        dirZ * 1.3 + (Math.random() - 0.5) * 1.4,
        0.46 + Math.random() * 0.32,
        0.46,
        1.75,
        m % 2 === 0 ? '#91110b' : '#570705',
        -0.75,
        2.1,
        1.0
      );
    }

    // Drop 2 to 4 overlapping persistent 3D ground blood splatter pools & directional exit splatter trails!
    const poolCount = corpseHit ? 4 : intense ? 3 : 2;
    for (let p = 0; p < poolCount; p++) {
      const distBack = p === 0 ? 0.15 : 0.45 + p * 0.65 + Math.random() * 0.55;
      const jitterX = (Math.random() - 0.5) * (0.45 + p * 0.35);
      const jitterZ = (Math.random() - 0.5) * (0.45 + p * 0.35);
      const px = x + dirX * distBack + jitterX;
      const pz = z + dirZ * distBack + jitterZ;
      const py = groundHeightAt(px, pz) + 0.045 + (p % 3) * 0.004;
      const baseScale = p === 0 ? (intense || corpseHit ? 1.35 : 0.92) : 0.68 + Math.random() * 0.72;
      this.dummy.position.set(px, py, pz);
      this.dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      this.dummy.scale.set(
        baseScale * (0.85 + Math.random() * 0.45),
        1,
        baseScale * (0.85 + Math.random() * 0.45)
      );
      this.dummy.updateMatrix();
      this.decalMesh.setMatrixAt(this.decalCursor, this.dummy.matrix);
      this.decalCursor = (this.decalCursor + 1) % this.maxDecals;
      if (this.decalCount < this.maxDecals) {
        this.decalCount++;
        this.decalMesh.count = this.decalCount;
      }
    }
    this.decalMesh.instanceMatrix.needsUpdate = true;
  }

  emitHoofDust(x: number, y: number, z: number, intensity = 1) {
    const count = Math.max(2, Math.round(3.5 * intensity));
    for (let i = 0; i < count; i++) {
      this.spawn(
        x + (Math.random() - 0.5) * 0.65,
        y + 0.14,
        z + (Math.random() - 0.5) * 0.65,
        (Math.random() - 0.5) * 1.8,
        0.85 + Math.random() * 1.35 * intensity,
        (Math.random() - 0.5) * 1.8,
        0.65 + Math.random() * 0.55,
        0.58 * intensity,
        2.5 * intensity,
        i % 2 === 0 ? '#c9a47e' : '#a8835e',
        -0.35,
        1.6
      );
    }
  }

  /**
   * Realistic swimming & wading water splash: arcing crystal droplets, whitewater mist spray,
   * and expanding concentric surface foam rings!
   */
  emitWaterSplash(x: number, y: number, z: number, intensity = 1) {
    const qMult = THREE.MathUtils.clamp(0.65 + this.qualityScale * 0.38, 0.7, 1.75);
    const clampedI = THREE.MathUtils.clamp(intensity, 0.35, 2.2);

    // 1. Arcing sunlit water droplets spraying up & outward with gravity
    const dropCount = Math.min(20, Math.max(5, Math.round(8 * clampedI * qMult)));
    for (let i = 0; i < dropCount; i++) {
      const ang = (i / dropCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.65;
      const radialSpd = (1.15 + Math.random() * 2.4) * clampedI;
      this.spawn(
        x + Math.cos(ang) * (0.18 + Math.random() * 0.42),
        y + 0.08 + Math.random() * 0.14,
        z + Math.sin(ang) * (0.18 + Math.random() * 0.42),
        Math.cos(ang) * radialSpd,
        (2.1 + Math.random() * 2.9) * clampedI,
        Math.sin(ang) * radialSpd,
        0.42 + Math.random() * 0.38,
        (0.24 + Math.random() * 0.22) * clampedI,
        0.08,
        i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#dff4f8' : '#a8d5df',
        -10.4,
        0.28,
        1.65
      );
    }

    // 2. Frothy whitewater spray mist puffs hovering just above the splash
    const sprayCount = Math.min(8, Math.max(2, Math.round(3.2 * clampedI * qMult)));
    for (let s = 0; s < sprayCount; s++) {
      this.spawn(
        x + (Math.random() - 0.5) * 0.85,
        y + 0.12,
        z + (Math.random() - 0.5) * 0.85,
        (Math.random() - 0.5) * 1.7 * clampedI,
        0.85 + Math.random() * 1.15 * clampedI,
        (Math.random() - 0.5) * 1.7 * clampedI,
        0.5 + Math.random() * 0.36,
        0.42 * clampedI,
        1.45 * clampedI,
        s % 2 === 0 ? '#f4fbfd' : '#c6e4ec',
        -1.6,
        1.9,
        0.75,
        '#e8f6fa',
        0.6
      );
    }

    // 3. Expanding concentric whitewater foam rings on the river surface
    const ringCount = clampedI > 0.9 ? 2 : 1;
    for (let r = 0; r < ringCount; r++) {
      const jitter = r === 0 ? 0 : 0.42;
      this.spawnWaterRing(
        x + (Math.random() - 0.5) * jitter,
        y + 0.045 + r * 0.008,
        z + (Math.random() - 0.5) * jitter,
        0.78 + r * 0.28 + Math.random() * 0.22,
        (0.65 + r * 0.25) * clampedI,
        (2.45 + r * 0.85) * clampedI
      );
    }
  }

  emitGunSmoke(x: number, y: number, z: number, dirX: number, dirY: number, dirZ: number) {
    // Muzzle flash ember sparks
    for (let s = 0; s < 5; s++) {
      this.spawn(
        x,
        y,
        z,
        dirX * (4.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 1.6,
        dirY * 2.5 + (Math.random() - 0.5) * 1.4,
        dirZ * (4.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 1.6,
        0.16 + Math.random() * 0.14,
        0.26,
        0.04,
        s < 2 ? '#ffe599' : '#ff9f43',
        -4.0,
        0.8,
        1.8
      );
    }
    // Curling gunpowder smoke clouds
    for (let i = 0; i < 8; i++) {
      this.spawn(
        x,
        y,
        z,
        dirX * (1.4 + Math.random() * 1.5) + (Math.random() - 0.5) * 0.85,
        dirY * 1.2 + 0.55 + Math.random() * 0.85,
        dirZ * (1.4 + Math.random() * 1.5) + (Math.random() - 0.5) * 0.85,
        0.55 + Math.random() * 0.45,
        0.42,
        2.15,
        i % 2 === 0 ? '#dcd7ce' : '#aba69e',
        0.4,
        2.2
      );
    }
  }

  emitImpactSpark(x: number, y: number, z: number, hitEnemy: boolean) {
    if (hitEnemy) return; // Enemy hits now use full directional emitBloodSplatter!
    // Terrain/rock bullet dust plume + stone chips + hot sparks
    for (let i = 0; i < 10; i++) {
      const isDust = i >= 5;
      this.spawn(
        x,
        y,
        z,
        (Math.random() - 0.5) * (isDust ? 2.2 : 4.8),
        (isDust ? 1.4 : 2.0) + Math.random() * 2.8,
        (Math.random() - 0.5) * (isDust ? 2.2 : 4.8),
        isDust ? 0.52 + Math.random() * 0.3 : 0.28 + Math.random() * 0.24,
        isDust ? 0.45 : 0.25,
        isDust ? 1.9 : 0.06,
        isDust ? '#c9a882' : i < 2 ? '#ffd27a' : '#85644a',
        isDust ? -0.8 : -10.5,
        isDust ? 1.8 : 0.4
      );
    }
  }

  emitCampfireEmber(x: number, y: number, z: number) {
    for (let i = 0; i < 2; i++) {
      this.spawn(
        x + (Math.random() - 0.5) * 0.55,
        y + 0.55,
        z + (Math.random() - 0.5) * 0.55,
        (Math.random() - 0.5) * 0.75,
        1.55 + Math.random() * 1.25,
        (Math.random() - 0.5) * 0.75,
        1.2 + Math.random() * 0.85,
        0.22,
        0.04,
        Math.random() > 0.35 ? '#ff9338' : '#ffd884',
        0.4,
        0.4
      );
    }
  }

  /**
   * Rich, multi-puff billowing locomotive coal smoke plumes + rising pressurized white steam clouds + glowing cinders!
   * Scales dramatically on High/Ultra while strictly honoring the pooled hard particle cap.
   */
  emitTrainSteam(x: number, y: number, z: number, speedRatio = 1) {
    const moving = speedRatio > 0.16;
    const smokeBase = moving ? 6 : 3;
    const smokeCount = Math.min(14, Math.max(3, Math.round(smokeBase * this.qualityScale)));
    const steamBase = moving ? 3 : 2;
    const steamCount = Math.min(7, Math.max(1, Math.round(steamBase * this.qualityScale)));

    const darkCoalTones = ['#2c2824', '#3f3a34', '#554f48', '#4a453e'];
    const paleDriftTones = ['#d4cec4', '#e4dfd6', '#c8c2b8', '#ece7de'];

    // 1. Thick billowing dark locomotive coal smoke transitioning organically into light drifting high-altitude clouds
    for (let i = 0; i < smokeCount; i++) {
      const puffFrac = i / Math.max(1, smokeCount - 1);
      const lift = (4.8 + Math.random() * 3.8) * (0.65 + speedRatio * 0.65);
      const startSize = 1.05 + Math.random() * 0.7;
      const endSize = (5.8 + Math.random() * 3.8) * (0.88 + speedRatio * 0.25);
      this.spawn(
        x + (Math.random() - 0.5) * 0.85,
        y + 0.08 + puffFrac * 0.62,
        z + (Math.random() - 0.5) * 0.85,
        (Math.random() - 0.5) * 2.8 + 0.85, // subtle frontier crosswind drift
        lift,
        (Math.random() - 0.5) * 2.8 + 0.35,
        3.2 + Math.random() * 1.85,
        startSize,
        endSize,
        darkCoalTones[i % darkCoalTones.length],
        0.58 + Math.random() * 0.28,
        0.58,
        0.92 + Math.random() * 0.22,
        paleDriftTones[i % paleDriftTones.length],
        1.65 + Math.random() * 1.15
      );
    }

    // 2. Pressurized bright white steam crown puffs shooting straight out of the chimney stack
    for (let s = 0; s < steamCount; s++) {
      this.spawn(
        x + (Math.random() - 0.5) * 0.55,
        y + 0.18 + s * 0.18,
        z + (Math.random() - 0.5) * 0.55,
        (Math.random() - 0.5) * 2.2 + 0.6,
        (5.6 + Math.random() * 3.4) * (0.7 + speedRatio * 0.55),
        (Math.random() - 0.5) * 2.2 + 0.25,
        2.5 + Math.random() * 1.35,
        0.95 + Math.random() * 0.5,
        4.9 + Math.random() * 2.6,
        s % 2 === 0 ? '#f7f4ee' : '#e6e1d8',
        0.48,
        0.78,
        1.0,
        '#d6d1c8',
        1.25
      );
    }

    // 3. Hot firebox coal cinders & glowing sparks arcing out of the smokestack under steam load
    if (moving) {
      const sparkCount = this.qualityScale >= 1.5 ? 3 : this.qualityScale >= 0.9 ? 2 : 1;
      for (let e = 0; e < sparkCount; e++) {
        if (Math.random() > 0.78) continue;
        this.spawn(
          x + (Math.random() - 0.5) * 0.42,
          y + 0.3,
          z + (Math.random() - 0.5) * 0.42,
          (Math.random() - 0.5) * 3.4,
          5.8 + Math.random() * 3.2,
          (Math.random() - 0.5) * 3.4,
          1.15 + Math.random() * 0.65,
          0.24 + Math.random() * 0.1,
          0.04,
          e === 0 ? '#ffab42' : '#ff7b24',
          -1.85,
          0.25
        );
      }
    }
  }

  /**
   * Dense pressurized white cylinder steam clouds blasting violently sideways from locomotive drive pistons!
   */
  emitTrainWheelSteam(x: number, y: number, z: number, sideDirX: number, sideDirZ: number) {
    const count = Math.min(12, Math.max(3, Math.round(5.0 * this.qualityScale)));
    for (let i = 0; i < count; i++) {
      const isJetCore = i < Math.ceil(count * 0.45);
      const jetSpd = isJetCore ? 4.2 + Math.random() * 2.8 : 2.2 + Math.random() * 2.4;
      this.spawn(
        x + (Math.random() - 0.5) * 0.48,
        y + 0.36 + Math.random() * 0.25,
        z + (Math.random() - 0.5) * 0.48,
        sideDirX * jetSpd + (Math.random() - 0.5) * 1.45,
        (isJetCore ? 0.45 : 1.05) + Math.random() * 1.25,
        sideDirZ * jetSpd + (Math.random() - 0.5) * 1.45,
        (isJetCore ? 0.95 : 1.35) + Math.random() * 0.65,
        isJetCore ? 0.68 + Math.random() * 0.3 : 0.92 + Math.random() * 0.42,
        isJetCore ? 3.5 + Math.random() * 1.2 : 4.6 + Math.random() * 1.6,
        isJetCore ? '#faf8f2' : '#ece8e0',
        0.52,
        isJetCore ? 1.55 : 1.15,
        0.9,
        '#d7d2c9',
        1.15 + Math.random() * 0.65
      );
    }
  }

  emitBondSparkle(x: number, y: number, z: number) {
    for (let i = 0; i < 10; i++) {
      this.spawn(
        x + (Math.random() - 0.5) * 1.2,
        y + 1.1 + Math.random() * 0.8,
        z + (Math.random() - 0.5) * 1.2,
        (Math.random() - 0.5) * 0.8,
        0.95 + Math.random() * 1.0,
        (Math.random() - 0.5) * 0.8,
        0.85 + Math.random() * 0.45,
        0.28,
        0.04,
        '#f2c97d',
        0.25,
        0.5
      );
    }
  }

  /**
   * Emits a crisp burst of tumbling elongated wooden splinter chips + warm sawdust puffs
   * spraying outward in a cone around (nx, ny, nz) when shooting wooden shutters on the train!
   */
  emitWoodSplinters(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    count = 16
  ) {
    const nLen = Math.hypot(nx, ny, nz);
    if (Number.isFinite(nLen) && nLen > 1e-4) {
      this.tmpNorm.set(nx / nLen, ny / nLen, nz / nLen);
    } else {
      this.tmpNorm.set(0, 0.35, 0.94).normalize();
    }
    const refAxis = Math.abs(this.tmpNorm.y) < 0.9 ? this.tmpRefUp : this.tmpRefSide;
    this.tmpTan1.crossVectors(refAxis, this.tmpNorm).normalize();
    this.tmpTan2.crossVectors(this.tmpNorm, this.tmpTan1).normalize();

    const qScale = THREE.MathUtils.clamp(0.62 + this.qualityScale * 0.36, 0.65, 1.55);
    const shardCount = Math.min(28, Math.max(4, Math.round(count * qScale)));

    for (let i = 0; i < shardCount; i++) {
      let idx: number;
      if (this.activeSplinterCount < this.activeSplinterCap) {
        idx = this.activeSplinterCount++;
      } else {
        idx = this.splinterRecycleCursor % this.activeSplinterCap;
        this.splinterRecycleCursor = (this.splinterRecycleCursor + 1) % this.activeSplinterCap;
      }
      const sp = this.splinters[idx];
      sp.active = true;
      sp.age = 0;
      sp.maxAge = 0.9 + Math.random() * 0.7;

      const jitterT1 = (Math.random() - 0.5) * 0.34;
      const jitterT2 = (Math.random() - 0.5) * 0.34;
      sp.pos.set(
        x + this.tmpTan1.x * jitterT1 + this.tmpTan2.x * jitterT2 + this.tmpNorm.x * 0.06,
        y + this.tmpTan1.y * jitterT1 + this.tmpTan2.y * jitterT2 + this.tmpNorm.y * 0.06,
        z + this.tmpTan1.z * jitterT1 + this.tmpTan2.z * jitterT2 + this.tmpNorm.z * 0.06
      );

      // Lively cone spray outward around impact normal (4..11 m/s) + crisp upward pop
      const coneAng = Math.random() * Math.PI * 2;
      const coneSpread = 0.22 + Math.random() * 0.78;
      const spd = 4.0 + Math.random() * 7.0;
      const c1 = Math.cos(coneAng) * coneSpread;
      const c2 = Math.sin(coneAng) * coneSpread;
      const vx = (this.tmpNorm.x + this.tmpTan1.x * c1 + this.tmpTan2.x * c2) * spd;
      const vy = (this.tmpNorm.y + this.tmpTan1.y * c1 + this.tmpTan2.y * c2) * spd + 1.6 + Math.random() * 2.6;
      const vz = (this.tmpNorm.z + this.tmpTan1.z * c1 + this.tmpTan2.z * c2) * spd;
      sp.vel.set(vx, vy, vz);

      sp.rot.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2);
      sp.angVel.set(
        (Math.random() - 0.5) * 28,
        (Math.random() - 0.5) * 26,
        (Math.random() - 0.5) * 28
      );
      sp.sx = 0.65 + Math.random() * 0.85;
      sp.sy = 0.7 + Math.random() * 0.65;
      sp.sz = 0.55 + Math.random() * 1.15;
    }

    // 4 tiny warm sawdust impact puffs from the main particle pool for tactile bullet-wood feel
    const dustPuffs = 4;
    for (let d = 0; d < dustPuffs; d++) {
      this.spawn(
        x + (Math.random() - 0.5) * 0.24,
        y + (Math.random() - 0.5) * 0.24,
        z + (Math.random() - 0.5) * 0.24,
        this.tmpNorm.x * (1.2 + Math.random() * 1.6) + (Math.random() - 0.5) * 1.4,
        this.tmpNorm.y * 1.1 + 0.65 + Math.random() * 1.1,
        this.tmpNorm.z * (1.2 + Math.random() * 1.6) + (Math.random() - 0.5) * 1.4,
        0.42 + Math.random() * 0.26,
        0.24 + Math.random() * 0.14,
        0.95 + Math.random() * 0.35,
        d % 2 === 0 ? '#d4b07e' : '#b58c58',
        -1.2,
        2.1
      );
    }
  }

  update(dt: number) {
    this.simTime += dt;

    // 1. Update pooled 3D instanced particles
    if (this.activeCount === 0) {
      this.mesh.count = 0;
    } else {
      let colorDirty = false;
      let i = 0;
      const st = this.simTime;
      while (i < this.activeCount) {
        const p = this.particles[i];
        p.age += dt;
        if (p.age >= p.maxAge) {
          // Swap-pop with last active particle so GPU only ever renders 0..activeCount-1!
          const lastIdx = this.activeCount - 1;
          this.activeCount = lastIdx;
          if (i < lastIdx) {
            const last = this.particles[lastIdx];
            this.particles[i] = last;
            this.particles[lastIdx] = p;
            this.mesh.setColorAt(i, last.color);
            colorDirty = true;
          }
          p.active = false;
          continue;
        }
        const dragFactor = Math.max(0.1, 1 - p.drag * dt);
        p.vel.x *= dragFactor;
        p.vel.z *= dragFactor;
        p.vel.y += p.gravity * dt;

        // Turbulent billowing swirl for locomotive smoke & steam clouds (zero allocations!)
        if (p.turbulence > 0) {
          const turbScale = p.turbulence * dt;
          p.vel.x += Math.sin(st * 1.85 + p.phase + p.pos.y * 0.25) * turbScale;
          p.vel.z += Math.cos(st * 1.62 + p.phase * 1.3 + p.pos.x * 0.15) * turbScale;
        }

        p.pos.addScaledVector(p.vel, dt);

        const t = p.age / p.maxAge;
        const lifeFade = t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9;
        const scale = THREE.MathUtils.lerp(p.size, p.endSize, Math.pow(t, 0.72)) * Math.max(0.05, lifeFade);
        this.dummy.position.copy(p.pos);
        this.dummy.rotation.set(p.age * 1.8 + p.phase, p.age * 1.35, 0);
        this.dummy.scale.set(scale, scale * p.stretch, scale);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);

        if (p.hasColorLerp) {
          this.tmpColor.copy(p.color).lerp(p.endColor, Math.min(1, t * 1.25));
          this.mesh.setColorAt(i, this.tmpColor);
          colorDirty = true;
        }
        i++;
      }
      this.mesh.count = this.activeCount;
      this.mesh.instanceMatrix.needsUpdate = true;
      if (colorDirty && this.mesh.instanceColor) {
        this.mesh.instanceColor.needsUpdate = true;
      }
    }

    // 2. Update pooled expanding river surface foam rings
    if (this.activeRingCount === 0) {
      this.ringMesh.count = 0;
    } else {
      let ri = 0;
      while (ri < this.activeRingCount) {
        const r = this.rings[ri];
        r.age += dt;
        if (r.age >= r.maxAge) {
          const lastIdx = this.activeRingCount - 1;
          this.activeRingCount = lastIdx;
          if (ri < lastIdx) {
            const last = this.rings[lastIdx];
            this.rings[ri] = last;
            this.rings[lastIdx] = r;
          }
          r.active = false;
          continue;
        }
        const t = r.age / r.maxAge;
        const easeOut = 1 - (1 - t) * (1 - t);
        const s = THREE.MathUtils.lerp(r.startScale, r.endScale, easeOut);
        const fade = t < 0.15 ? t / 0.15 : Math.max(0, 1 - (t - 0.15) / 0.85);
        this.dummy.position.set(r.x, r.y, r.z);
        this.dummy.rotation.set(0, r.rotY + r.age * 0.35, 0);
        this.dummy.scale.set(s, 1, s);
        this.dummy.updateMatrix();
        this.ringMesh.setMatrixAt(ri, this.dummy.matrix);
        // AdditiveBlending fades seamlessly to invisible as fade -> 0!
        this.ringColorTmp.setRGB(0.68 * fade, 0.82 * fade, 0.88 * fade);
        this.ringMesh.setColorAt(ri, this.ringColorTmp);
        ri++;
      }
      this.ringMesh.count = this.activeRingCount;
      this.ringMesh.instanceMatrix.needsUpdate = true;
      if (this.ringMesh.instanceColor) {
        this.ringMesh.instanceColor.needsUpdate = true;
      }
    }

    // 3. Update pooled tumbling wood splinter shards (gravity -14 m/s^2, 3-axis spin, smooth end shrink!)
    if (this.activeSplinterCount === 0) {
      this.splinterMesh.count = 0;
    } else {
      let si = 0;
      const dragFactor = Math.max(0.15, 1 - 0.55 * dt);
      while (si < this.activeSplinterCount) {
        const sp = this.splinters[si];
        sp.age += dt;
        if (sp.age >= sp.maxAge) {
          const lastIdx = this.activeSplinterCount - 1;
          this.activeSplinterCount = lastIdx;
          if (si < lastIdx) {
            const last = this.splinters[lastIdx];
            this.splinters[si] = last;
            this.splinters[lastIdx] = sp;
          }
          sp.active = false;
          continue;
        }
        sp.vel.x *= dragFactor;
        sp.vel.z *= dragFactor;
        sp.vel.y -= 14.0 * dt;
        sp.pos.addScaledVector(sp.vel, dt);
        sp.rot.addScaledVector(sp.angVel, dt);

        const t = sp.age / sp.maxAge;
        const endFade = t < 0.68 ? 1.0 : Math.max(0.02, 1.0 - (t - 0.68) / 0.32);
        this.dummy.position.copy(sp.pos);
        this.dummy.rotation.set(sp.rot.x, sp.rot.y, sp.rot.z);
        this.dummy.scale.set(sp.sx * endFade, sp.sy * endFade, sp.sz * endFade);
        this.dummy.updateMatrix();
        this.splinterMesh.setMatrixAt(si, this.dummy.matrix);
        si++;
      }
      this.splinterMesh.count = this.activeSplinterCount;
      this.splinterMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Forces instanced particle, water-ring, wood-splinter & blood-decal meshes to count >= 1 during GPU warmup
   * so WebGL compiles their shaders and uploads textures before gameplay begins.
   */
  prewarm(x: number, y: number, z: number) {
    this.emitHoofDust(x, y, z, 0.5);
    this.emitBloodSplatter(x, y + 0.5, z, 0, 0.2, 1, false);
    this.emitWaterSplash(x, y, z, 0.5);
    this.emitWoodSplinters(x, y + 0.5, z, 0, 0.4, 1, 4);
    this.update(0.016);
  }

  clear() {
    for (let i = 0; i < this.activeCount; i++) {
      this.particles[i].active = false;
    }
    this.activeCount = 0;
    this.recycleCursor = 0;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.decalCount = 0;
    this.decalCursor = 0;
    this.decalMesh.count = 0;
    this.decalMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.activeRingCount; i++) {
      this.rings[i].active = false;
    }
    this.activeRingCount = 0;
    this.ringRecycleCursor = 0;
    this.ringMesh.count = 0;
    this.ringMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.activeSplinterCount; i++) {
      this.splinters[i].active = false;
    }
    this.activeSplinterCount = 0;
    this.splinterRecycleCursor = 0;
    this.splinterMesh.count = 0;
    this.splinterMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(scene: THREE.Scene) {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.decalMesh.geometry.dispose();
    (this.decalMesh.material as THREE.Material).dispose();
    this.decalTex.dispose();
    this.ringMesh.geometry.dispose();
    (this.ringMesh.material as THREE.Material).dispose();
    this.ringTex.dispose();
    this.splinterMesh.geometry.dispose();
    (this.splinterMesh.material as THREE.Material).dispose();
    scene.remove(this.mesh, this.decalMesh, this.ringMesh, this.splinterMesh);
  }
}
