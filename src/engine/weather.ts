import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WATER_LEVEL, renderedTerrainHeightAt } from './terrain';
import type { LodQuality, WeatherType } from './types';

export interface WeatherLightingMods {
  sunMult: number;
  fogMult: number;
  fogBoost: number;
  rainIntensity: number;
  dustIntensity: number;
  overcastIntensity: number;
  skyTint: THREE.Color;
  skyTintStrength: number;
  lightningFlash: number;
  rainWetness: number;
}

function createSoftDustSpriteTexture(size: number, wispy: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const half = size * 0.5;
  if (wispy) {
    // Elongated wind-sheared low-altitude blowing sand sheet puff
    ctx.save();
    ctx.translate(half, half);
    ctx.scale(1.0, 0.58);
    const g = ctx.createRadialGradient(0, 0, size * 0.04, 0, 0, half * 0.94);
    g.addColorStop(0, 'rgba(255, 240, 214, 0.72)');
    g.addColorStop(0.38, 'rgba(232, 192, 138, 0.44)');
    g.addColorStop(0.74, 'rgba(196, 146, 94, 0.16)');
    g.addColorStop(1, 'rgba(180, 128, 76, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, half * 0.94, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    // Crisp soft-edged desert sand grain / dust mote
    const g = ctx.createRadialGradient(half, half, 0, half, half, half * 0.92);
    g.addColorStop(0, 'rgba(255, 244, 224, 0.95)');
    g.addColorStop(0.32, 'rgba(238, 198, 146, 0.76)');
    g.addColorStop(0.7, 'rgba(205, 152, 98, 0.28)');
    g.addColorStop(1, 'rgba(182, 126, 74, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.92, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRainVeilTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  // Soft vertical atmospheric rain-curtain shaft with subtle slanted rain streaks
  ctx.save();
  ctx.translate(64, 64);
  ctx.scale(0.55, 1.0);
  const g = ctx.createRadialGradient(0, 0, 6, 0, 0, 58);
  g.addColorStop(0, 'rgba(210, 228, 240, 0.48)');
  g.addColorStop(0.48, 'rgba(184, 206, 222, 0.24)');
  g.addColorStop(0.82, 'rgba(156, 180, 198, 0.07)');
  g.addColorStop(1, 'rgba(140, 165, 185, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Subtle internal slanted fall streaks so distant rain curtains feel tactile
  ctx.strokeStyle = 'rgba(222, 238, 248, 0.22)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 9; i++) {
    const sx = 34 + i * 7.5;
    ctx.beginPath();
    ctx.moveTo(sx + 4, 16 + (i % 3) * 8);
    ctx.lineTo(sx - 5, 110 - (i % 2) * 10);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds one organic, multi-puff fluffy cumulus cloud geometry (10–13 overlapping billowing puffs,
 * softly flattened condensation underside, bright rounded sunlit crown) with smooth baked vertical
 * cumulus vertex-color shading (bright cream-white crowns -> soft cool blue-gray shaded bases).
 */
function createFluffyCumulusGeometry(seed: number, puffCount: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let s = seed >>> 0;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  for (let i = 0; i < puffCount; i++) {
    const isBase = i < 4;
    const isCrown = i >= puffCount - 3;
    const geo = new THREE.SphereGeometry(1.0, 12, 9);

    let ox: number;
    let oy: number;
    let oz: number;
    let rx: number;
    let ry: number;
    let rz: number;

    if (isBase) {
      // Wide flat-ish condensation base deck puffs
      const t = i / 3 - 0.5;
      ox = t * 52 + (nextRand() - 0.5) * 14;
      oy = -1.5 + nextRand() * 2.8;
      oz = (nextRand() - 0.5) * 24;
      rx = 22 + nextRand() * 14;
      ry = 8.5 + nextRand() * 4.5;
      rz = 18 + nextRand() * 12;
    } else if (isCrown) {
      // Towering fluffy sunlit cumulus turret crowns
      const t = (i - (puffCount - 3)) / 2 - 0.5;
      ox = t * 26 + (nextRand() - 0.5) * 12;
      oy = 8.5 + nextRand() * 6.5;
      oz = (nextRand() - 0.5) * 14;
      rx = 13 + nextRand() * 8;
      ry = 11 + nextRand() * 6.5;
      rz = 12 + nextRand() * 7;
    } else {
      // Mid-tier overlapping billowing cumulus shoulders
      const ang = ((i - 4) / Math.max(1, puffCount - 7)) * Math.PI * 2 + seed * 0.7;
      const dist = 12 + nextRand() * 18;
      ox = Math.cos(ang) * dist * 1.35;
      oy = 2.8 + nextRand() * 5.8;
      oz = Math.sin(ang) * dist * 0.85;
      rx = 16 + nextRand() * 10;
      ry = 10 + nextRand() * 5.5;
      rz = 14 + nextRand() * 9;
    }

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) {
      const lx = pos.getX(v);
      const ly = pos.getY(v);
      const lz = pos.getZ(v);
      // Organic billowy micro-lumpiness so puffs feel genuinely soft & fluffy, never geometric spheres
      const billow =
        1.0 +
        Math.sin(lx * 3.1 + lz * 2.3 + i * 1.9 + seed) * 0.1 +
        Math.cos(ly * 2.8 - lx * 2.1 + i * 0.7) * 0.08;
      const wx = ox + lx * rx * billow;
      let wy = oy + ly * ry * billow;
      const wz = oz + lz * rz * billow;
      // Soft flat condensation base under y = -4m
      if (wy < -4.0) {
        wy = -4.0 + (wy + 4.0) * 0.28;
      }
      pos.setXYZ(v, wx, wy, wz);
    }
    geo.computeVertexNormals();
    parts.push(geo.index ? geo.toNonIndexed() : geo);
    if (geo.index) geo.dispose();
  }

  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  merged.deleteAttribute('uv');

  // Bake soft vertical cumulus self-shadowing into vertex colors (bright cream tops -> soft cool-gray bases!)
  const pos = merged.attributes.position as THREE.BufferAttribute;
  const norm = merged.attributes.normal as THREE.BufferAttribute;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const invSpanY = 1 / Math.max(1, maxY - minY);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const hNorm = THREE.MathUtils.clamp((pos.getY(i) - minY) * invSpanY, 0, 1);
    const upFacing = THREE.MathUtils.clamp(norm.getY(i) * 0.5 + 0.5, 0, 1);
    const shade = THREE.MathUtils.clamp(hNorm * 0.72 + upFacing * 0.28, 0, 1);
    // Soft cool blue-gray underside (0.64, 0.70, 0.80) -> warm bright sunlit cream crown (1.00, 0.99, 0.96)
    colors[i * 3] = 0.64 + shade * 0.36;
    colors[i * 3 + 1] = 0.70 + shade * 0.29;
    colors[i * 3 + 2] = 0.80 + shade * 0.16;
  }
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

export class FrontierWeather {
  group = new THREE.Group();

  // 1A. Near-Field Crisp Wind-Slanted Rain Streaks (0..95m around player)
  private rainLines: THREE.LineSegments;
  private rainMat: THREE.LineBasicMaterial;
  private rainPositions: Float32Array;
  private readonly maxRainCount = 1150;
  private activeRainCount = 1050;

  // 1B. Far-Field Long-Range Rain Curtain Streaks (55m .. min(drawDistance, 900)m)
  private farRainLines: THREE.LineSegments;
  private farRainMat: THREE.LineBasicMaterial;
  private farRainPositions: Float32Array;
  private farRainRadFrac: Float32Array;
  private farRainAngle: Float32Array;
  private farRainY: Float32Array;
  private farRainSpeed: Float32Array;
  private farRainLen: Float32Array;
  private readonly maxFarRainCount = 900;
  private activeFarRainCount = 720;

  // 1C. Distant Atmospheric Rain-Sheet Veils across hills & valleys (90m .. min(drawDistance * 0.95, 900)m)
  private rainVeilPoints: THREE.Points;
  private rainVeilMat: THREE.PointsMaterial;
  private rainVeilTex: THREE.CanvasTexture;
  private rainVeilPositions: Float32Array;
  private rainVeilRadFrac: Float32Array;
  private rainVeilAngle: Float32Array;
  private rainVeilAlt: Float32Array;
  private rainVeilPhase: Float32Array;
  private readonly maxRainVeilCount = 140;
  private activeRainVeilCount = 110;

  // 2A. Airborne Turbulent Swirling Sandstorm Grains & Billowing Motes (pre-allocated pool)
  private dustPoints: THREE.Points;
  private dustMat: THREE.PointsMaterial;
  private dustTex: THREE.CanvasTexture;
  private dustPositions: Float32Array;
  private dustColors: Float32Array;
  private dustRelX: Float32Array;
  private dustRelY: Float32Array;
  private dustRelZ: Float32Array;
  private dustPhase: Float32Array;
  private dustSpeed: Float32Array;
  private dustSwirl: Float32Array;
  private dustTintShift: Float32Array;
  private readonly maxDustCount = 1600;
  private activeDustCount = 1180;

  // 2B. Fast Low-Altitude Ground-Hugging Blowing Sand Sheets & Drifting Ripples (terrain-aware!)
  private sandSheetPoints: THREE.Points;
  private sandSheetMat: THREE.PointsMaterial;
  private sandSheetTex: THREE.CanvasTexture;
  private sheetPositions: Float32Array;
  private sheetColors: Float32Array;
  private sheetRelX: Float32Array;
  private sheetRelZ: Float32Array;
  private sheetBaseH: Float32Array;
  private sheetPhase: Float32Array;
  private sheetSpeed: Float32Array;
  private sheetTintShift: Float32Array;
  private readonly maxSandSheetCount = 640;
  private activeSandSheetCount = 460;

  // 2C. High-Velocity Wind-Streaked Sand Grains (active on Medium/High/Ultra!)
  private sandStreaks: THREE.LineSegments;
  private sandStreakMat: THREE.LineBasicMaterial;
  private streakPositions: Float32Array;
  private streakRelX: Float32Array;
  private streakRelY: Float32Array;
  private streakRelZ: Float32Array;
  private streakPhase: Float32Array;
  private streakSpeed: Float32Array;
  private readonly maxSandStreakCount = 640;
  private activeSandStreakCount = 420;

  // 2D. Far-Field Rolling Sandstorm Wall Billows spanning across full Draw Distance (75m .. min(drawDistance * 0.92, 900)m)
  private farSandPoints: THREE.Points;
  private farSandMat: THREE.PointsMaterial;
  private farSandPositions: Float32Array;
  private farSandColors: Float32Array;
  private farSandRadFrac: Float32Array;
  private farSandAngle: Float32Array;
  private farSandAlt: Float32Array;
  private farSandPhase: Float32Array;
  private farSandTint: Float32Array;
  private readonly maxFarSandCount = 260;
  private activeFarSandCount = 200;

  // 3. Soaring Solid Opaque Multi-Puff Fluffy Cumulus Clouds (only 2 InstancedMesh draw calls total! Raised to Y = 212–268m!)
  private cloudGroup = new THREE.Group();
  private cloudMat: THREE.MeshStandardMaterial;
  private cloudInstA: THREE.InstancedMesh;
  private cloudInstB: THREE.InstancedMesh;
  private cloudDummy = new THREE.Object3D();
  private cloudsVisible = true;
  private clouds: {
    archetype: 0 | 1;
    slot: number;
    speed: number;
    offsetX: number;
    offsetZ: number;
    baseY: number;
    rotY: number;
    scaleX: number;
    scaleY: number;
    scaleZ: number;
  }[] = [];
  private readonly cloudSpan = 2400;
  private readonly cloudsPerArchetype = 18; // 36 sprawling layered clouds in just 2 draw calls!
  private activeCloudsPerArchetype = 18;

  private qualityTier: LodQuality = 'high';
  private particleDensity = 1.45;
  private drawDistance = 860;

  private rainIntensity = 0;
  private surfaceWetness = 0;
  private dustIntensity = 0;
  private dustGustSmooth = 0;
  private overcastIntensity = 0;
  private thunderTimer = 9;
  private pendingThunderDelay = -1;
  private lightningFlash = 0;
  private windClock = 0;

  // Previous player position & lighting state for physical world-space advection + instant Photo Mode weather snaps
  private prevPlayerX = 0;
  private prevPlayerZ = 0;
  private hasPrevPlayer = false;
  private readonly lastPlayerPos = new THREE.Vector3();
  private lastDayFactor = 1;

  // Scratch colors & output structs (strictly ZERO per-frame heap allocations!)
  private readonly colDay = new THREE.Color('#fbf8f2');
  private readonly colNight = new THREE.Color('#141e30');
  private readonly colStorm = new THREE.Color('#525d6c');
  private readonly colDust = new THREE.Color('#c8925a');
  private readonly colDustGust = new THREE.Color('#b46f38');
  private readonly colCloudOut = new THREE.Color();
  private readonly colSkyTintOut = new THREE.Color();
  private readonly colRainTint = new THREE.Color('#6f8091');
  private readonly colRainTintNight = new THREE.Color('#131b29');
  private readonly colDustTint = new THREE.Color('#cf9154');
  private readonly colDustTintDeep = new THREE.Color('#b97338');
  private readonly colDustTintNight = new THREE.Color('#281c14');
  private readonly colDustWork = new THREE.Color();
  private readonly colRainWork = new THREE.Color();
  private readonly colStreakWork = new THREE.Color();
  private readonly colRainDay = new THREE.Color('#cfe0ee');
  private readonly colRainNight = new THREE.Color('#465a73');
  private readonly colFarRainDay = new THREE.Color('#b4cad9');
  private readonly colFarRainNight = new THREE.Color('#2d3d52');

  private readonly modsOut: WeatherLightingMods;
  private readonly updateResultOut: { mods: WeatherLightingMods; thunderClap: boolean };

  constructor(scene: THREE.Scene) {
    this.modsOut = {
      sunMult: 1,
      fogMult: 1,
      fogBoost: 0,
      rainIntensity: 0,
      dustIntensity: 0,
      overcastIntensity: 0,
      skyTint: this.colSkyTintOut,
      skyTintStrength: 0,
      lightningFlash: 0,
      rainWetness: 0,
    };
    this.updateResultOut = {
      mods: this.modsOut,
      thunderClap: false,
    };

    // 1A. Near-Field Slanted Wind-Driven 3D Frontier Rain Streaks
    this.rainPositions = new Float32Array(this.maxRainCount * 6);
    for (let i = 0; i < this.maxRainCount; i++) {
      const rx = (Math.random() - 0.5) * 96;
      const ry = Math.random() * 46;
      const rz = (Math.random() - 0.5) * 96;
      const idx = i * 6;
      this.rainPositions[idx] = rx;
      this.rainPositions[idx + 1] = ry;
      this.rainPositions[idx + 2] = rz;
      this.rainPositions[idx + 3] = rx - 0.24;
      this.rainPositions[idx + 4] = ry - 1.55;
      this.rainPositions[idx + 5] = rz - 0.14;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: '#cfe0ee',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.group.add(this.rainLines);

    // 1B. Far-Field Long-Range Rain Curtains extending across Draw Distance (up to 900m)
    this.farRainPositions = new Float32Array(this.maxFarRainCount * 6);
    this.farRainRadFrac = new Float32Array(this.maxFarRainCount);
    this.farRainAngle = new Float32Array(this.maxFarRainCount);
    this.farRainY = new Float32Array(this.maxFarRainCount);
    this.farRainSpeed = new Float32Array(this.maxFarRainCount);
    this.farRainLen = new Float32Array(this.maxFarRainCount);
    for (let i = 0; i < this.maxFarRainCount; i++) {
      // Uniform-area radial distribution across [55m .. maxFarRainDist]
      this.farRainRadFrac[i] = Math.sqrt(Math.random());
      this.farRainAngle[i] = Math.random() * Math.PI * 2;
      this.farRainY[i] = Math.random() * 145;
      this.farRainSpeed[i] = 54 + Math.random() * 24;
      this.farRainLen[i] = 8.5 + Math.random() * 8.5;
    }
    const farRainGeo = new THREE.BufferGeometry();
    farRainGeo.setAttribute('position', new THREE.BufferAttribute(this.farRainPositions, 3));
    this.farRainMat = new THREE.LineBasicMaterial({
      color: '#b4cad9',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.farRainLines = new THREE.LineSegments(farRainGeo, this.farRainMat);
    this.farRainLines.frustumCulled = false;
    this.group.add(this.farRainLines);

    // 1C. Distant Atmospheric Rain-Sheet Veils sweeping across valleys & mountains
    this.rainVeilTex = createRainVeilTexture();
    this.rainVeilPositions = new Float32Array(this.maxRainVeilCount * 3);
    this.rainVeilRadFrac = new Float32Array(this.maxRainVeilCount);
    this.rainVeilAngle = new Float32Array(this.maxRainVeilCount);
    this.rainVeilAlt = new Float32Array(this.maxRainVeilCount);
    this.rainVeilPhase = new Float32Array(this.maxRainVeilCount);
    for (let i = 0; i < this.maxRainVeilCount; i++) {
      this.rainVeilRadFrac[i] = Math.sqrt(Math.random());
      this.rainVeilAngle[i] = Math.random() * Math.PI * 2;
      this.rainVeilAlt[i] = 28 + Math.random() * 64;
      this.rainVeilPhase[i] = Math.random() * Math.PI * 2;
    }
    const rainVeilGeo = new THREE.BufferGeometry();
    rainVeilGeo.setAttribute('position', new THREE.BufferAttribute(this.rainVeilPositions, 3));
    this.rainVeilMat = new THREE.PointsMaterial({
      color: '#b8ccd8',
      map: this.rainVeilTex,
      size: 76,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainVeilPoints = new THREE.Points(rainVeilGeo, this.rainVeilMat);
    this.rainVeilPoints.frustumCulled = false;
    this.group.add(this.rainVeilPoints);

    // 2A. Swirling Turbulent Airborne Sandstorm Grains & Motes (soft circular sprite + vertex colors)
    this.dustTex = createSoftDustSpriteTexture(64, false);
    this.dustPositions = new Float32Array(this.maxDustCount * 3);
    this.dustColors = new Float32Array(this.maxDustCount * 3);
    this.dustRelX = new Float32Array(this.maxDustCount);
    this.dustRelY = new Float32Array(this.maxDustCount);
    this.dustRelZ = new Float32Array(this.maxDustCount);
    this.dustPhase = new Float32Array(this.maxDustCount);
    this.dustSpeed = new Float32Array(this.maxDustCount);
    this.dustSwirl = new Float32Array(this.maxDustCount);
    this.dustTintShift = new Float32Array(this.maxDustCount);

    for (let i = 0; i < this.maxDustCount; i++) {
      const rx = (Math.random() - 0.5) * 148;
      const ry = 0.35 + Math.pow(Math.random(), 1.35) * 26.5;
      const rz = (Math.random() - 0.5) * 148;
      this.dustRelX[i] = rx;
      this.dustRelY[i] = ry;
      this.dustRelZ[i] = rz;
      this.dustPhase[i] = Math.random() * Math.PI * 2;
      this.dustSpeed[i] = 0.72 + Math.random() * 0.78;
      this.dustSwirl[i] = 0.55 + Math.random() * 1.15;
      this.dustTintShift[i] = Math.random();

      const idx = i * 3;
      this.dustPositions[idx] = rx;
      this.dustPositions[idx + 1] = ry;
      this.dustPositions[idx + 2] = rz;
      this.dustColors[idx] = 0.86;
      this.dustColors[idx + 1] = 0.66;
      this.dustColors[idx + 2] = 0.44;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPositions, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(this.dustColors, 3));
    this.dustMat = new THREE.PointsMaterial({
      color: '#ffffff',
      map: this.dustTex,
      vertexColors: true,
      size: 1.85,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, this.dustMat);
    this.dustPoints.frustumCulled = false;
    this.group.add(this.dustPoints);

    // 2B. Fast Low-Altitude Ground-Hugging Blowing Sand Sheets & Drifting Ripples
    this.sandSheetTex = createSoftDustSpriteTexture(128, true);
    this.sheetPositions = new Float32Array(this.maxSandSheetCount * 3);
    this.sheetColors = new Float32Array(this.maxSandSheetCount * 3);
    this.sheetRelX = new Float32Array(this.maxSandSheetCount);
    this.sheetRelZ = new Float32Array(this.maxSandSheetCount);
    this.sheetBaseH = new Float32Array(this.maxSandSheetCount);
    this.sheetPhase = new Float32Array(this.maxSandSheetCount);
    this.sheetSpeed = new Float32Array(this.maxSandSheetCount);
    this.sheetTintShift = new Float32Array(this.maxSandSheetCount);

    for (let i = 0; i < this.maxSandSheetCount; i++) {
      const rx = (Math.random() - 0.5) * 140;
      const rz = (Math.random() - 0.5) * 140;
      this.sheetRelX[i] = rx;
      this.sheetRelZ[i] = rz;
      // Tightly clustered near the ground (0.28m .. 2.35m) to form rolling blowing sand sheets!
      this.sheetBaseH[i] = 0.28 + Math.pow(Math.random(), 1.65) * 2.1;
      this.sheetPhase[i] = Math.random() * Math.PI * 2;
      this.sheetSpeed[i] = 0.85 + Math.random() * 0.75;
      this.sheetTintShift[i] = Math.random();

      const idx = i * 3;
      this.sheetPositions[idx] = rx;
      this.sheetPositions[idx + 1] = 10;
      this.sheetPositions[idx + 2] = rz;
      this.sheetColors[idx] = 0.84;
      this.sheetColors[idx + 1] = 0.62;
      this.sheetColors[idx + 2] = 0.39;
    }
    const sheetGeo = new THREE.BufferGeometry();
    sheetGeo.setAttribute('position', new THREE.BufferAttribute(this.sheetPositions, 3));
    sheetGeo.setAttribute('color', new THREE.BufferAttribute(this.sheetColors, 3));
    this.sandSheetMat = new THREE.PointsMaterial({
      color: '#ffffff',
      map: this.sandSheetTex,
      vertexColors: true,
      size: 6.2,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.sandSheetPoints = new THREE.Points(sheetGeo, this.sandSheetMat);
    this.sandSheetPoints.frustumCulled = false;
    this.group.add(this.sandSheetPoints);

    // 2C. Wind-Streaked Fast Blowing Sand Needles / Saltation Streaks
    this.streakPositions = new Float32Array(this.maxSandStreakCount * 6);
    this.streakRelX = new Float32Array(this.maxSandStreakCount);
    this.streakRelY = new Float32Array(this.maxSandStreakCount);
    this.streakRelZ = new Float32Array(this.maxSandStreakCount);
    this.streakPhase = new Float32Array(this.maxSandStreakCount);
    this.streakSpeed = new Float32Array(this.maxSandStreakCount);

    for (let i = 0; i < this.maxSandStreakCount; i++) {
      this.streakRelX[i] = (Math.random() - 0.5) * 96;
      this.streakRelY[i] = 0.25 + Math.pow(Math.random(), 1.5) * 14.5;
      this.streakRelZ[i] = (Math.random() - 0.5) * 96;
      this.streakPhase[i] = Math.random() * Math.PI * 2;
      this.streakSpeed[i] = 0.85 + Math.random() * 0.65;
    }
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(this.streakPositions, 3));
    this.sandStreakMat = new THREE.LineBasicMaterial({
      color: '#e0b078',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.sandStreaks = new THREE.LineSegments(streakGeo, this.sandStreakMat);
    this.sandStreaks.frustumCulled = false;
    this.group.add(this.sandStreaks);

    // 2D. Far-Field Sweeping Sandstorm Wall Clouds across full Draw Distance (75m .. min(drawDistance * 0.92, 900)m)
    this.farSandPositions = new Float32Array(this.maxFarSandCount * 3);
    this.farSandColors = new Float32Array(this.maxFarSandCount * 3);
    this.farSandRadFrac = new Float32Array(this.maxFarSandCount);
    this.farSandAngle = new Float32Array(this.maxFarSandCount);
    this.farSandAlt = new Float32Array(this.maxFarSandCount);
    this.farSandPhase = new Float32Array(this.maxFarSandCount);
    this.farSandTint = new Float32Array(this.maxFarSandCount);
    for (let i = 0; i < this.maxFarSandCount; i++) {
      this.farSandRadFrac[i] = Math.sqrt(Math.random());
      this.farSandAngle[i] = Math.random() * Math.PI * 2;
      this.farSandAlt[i] = 4.5 + Math.pow(Math.random(), 1.25) * 38;
      this.farSandPhase[i] = Math.random() * Math.PI * 2;
      this.farSandTint[i] = Math.random();
      this.farSandColors[i * 3] = 0.82;
      this.farSandColors[i * 3 + 1] = 0.58;
      this.farSandColors[i * 3 + 2] = 0.34;
    }
    const farSandGeo = new THREE.BufferGeometry();
    farSandGeo.setAttribute('position', new THREE.BufferAttribute(this.farSandPositions, 3));
    farSandGeo.setAttribute('color', new THREE.BufferAttribute(this.farSandColors, 3));
    this.farSandMat = new THREE.PointsMaterial({
      color: '#ffffff',
      map: this.sandSheetTex,
      vertexColors: true,
      size: 56,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.farSandPoints = new THREE.Points(farSandGeo, this.farSandMat);
    this.farSandPoints.frustumCulled = false;
    this.group.add(this.farSandPoints);

    // 3. Soaring Solid Opaque Multi-Puff Fluffy Cumulus Clouds (2 InstancedMesh draw calls total, zero see-through sorting artifacts!)
    this.cloudMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.62,
      transparent: false,
      depthWrite: true,
      fog: false,
    });
    const cloudGeoA = createFluffyCumulusGeometry(18991, 11);
    const cloudGeoB = createFluffyCumulusGeometry(18997, 13);
    this.cloudInstA = new THREE.InstancedMesh(cloudGeoA, this.cloudMat, this.cloudsPerArchetype);
    this.cloudInstB = new THREE.InstancedMesh(cloudGeoB, this.cloudMat, this.cloudsPerArchetype);
    this.cloudInstA.frustumCulled = false;
    this.cloudInstB.frustumCulled = false;
    this.cloudInstA.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cloudInstB.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const totalClouds = this.cloudsPerArchetype * 2;
    for (let i = 0; i < totalClouds; i++) {
      const archetype = (i % 2) as 0 | 1;
      const slot = Math.floor(i / 2);
      const ox =
        ((((i * 293 + slot * 71) % this.cloudSpan) + this.cloudSpan) % this.cloudSpan) -
        this.cloudSpan * 0.5;
      const oz =
        ((((i * 419 + slot * 113) % this.cloudSpan) + this.cloudSpan) % this.cloudSpan) -
        this.cloudSpan * 0.5;
      // High soaring altitude: Y = 214..266m (tallest jagged Timberwolf peaks reach 212..254m into the cloud deck!)
      const by = 214 + (i % 7) * 8.6;
      const rotY = ((i * 1.61803) % 1) * Math.PI * 2;
      const sBase = 0.88 + ((i * 37) % 10) * 0.065;
      const scaleX = sBase * (1.05 + (i % 3) * 0.14);
      const scaleY = sBase * (0.86 + (i % 4) * 0.1);
      const scaleZ = sBase * (0.95 + ((i + 1) % 3) * 0.12);
      this.clouds.push({
        archetype,
        slot,
        speed: 2.8 + (i % 6) * 0.95,
        offsetX: ox,
        offsetZ: oz,
        baseY: by,
        rotY,
        scaleX,
        scaleY,
        scaleZ,
      });
      this.cloudDummy.position.set(ox, by, oz);
      this.cloudDummy.rotation.set(0, rotY, 0);
      this.cloudDummy.scale.set(scaleX, scaleY, scaleZ);
      this.cloudDummy.updateMatrix();
      if (archetype === 0) {
        this.cloudInstA.setMatrixAt(slot, this.cloudDummy.matrix);
      } else {
        this.cloudInstB.setMatrixAt(slot, this.cloudDummy.matrix);
      }
    }
    this.cloudInstA.instanceMatrix.needsUpdate = true;
    this.cloudInstB.instanceMatrix.needsUpdate = true;
    this.cloudGroup.add(this.cloudInstA, this.cloudInstB);
    this.group.add(this.cloudGroup);

    this.setQualityLevel('high');
    scene.add(this.group);
  }

  /**
   * Scales far-field rain curtains, atmospheric rain veils, and distant sandstorm walls cleanly across Draw Distance.
   */
  setDrawDistance(dist: number) {
    if (!Number.isFinite(dist)) return;
    this.drawDistance = THREE.MathUtils.clamp(dist, 180, 6500);
  }

  getDrawDistance(): number {
    return this.drawDistance;
  }

  /**
   * Toggles soaring cumulus cloud deck visibility cleanly (e.g., Photo Mode Clouds ON/OFF toggle).
   */
  setCloudsVisible(visible: boolean) {
    this.cloudsVisible = visible;
    this.cloudGroup.visible = visible;
  }

  getCloudsVisible(): boolean {
    return this.cloudsVisible;
  }

  /**
   * Instantly snaps internal weather blend weights and particle systems to the requested weather
   * so switching Clear / Cloudy / Rain / Dust inside frozen Photo Mode (dt = 0) takes effect immediately!
   */
  snapToWeather(weather: WeatherType) {
    this.rainIntensity = weather === 'rain' ? 1 : 0;
    this.dustIntensity = weather === 'dust' ? 1 : 0;
    this.overcastIntensity = weather === 'overcast' || weather === 'rain' ? 1 : 0;
    this.dustGustSmooth = weather === 'dust' ? 0.55 : 0;
    this.surfaceWetness = weather === 'rain' ? 0.85 : 0;
    this.lightningFlash = 0;
    this.pendingThunderDelay = -1;

    const isRain = weather === 'rain';
    const isDust = weather === 'dust';
    this.rainLines.visible = isRain;
    this.farRainLines.visible = isRain && this.activeFarRainCount > 0;
    this.rainVeilPoints.visible = isRain && this.activeRainVeilCount > 0;
    this.dustPoints.visible = isDust;
    this.sandSheetPoints.visible = isDust && this.activeSandSheetCount > 0;
    this.sandStreaks.visible = isDust && this.activeSandStreakCount > 0;
    this.farSandPoints.visible = isDust && this.activeFarSandCount > 0;

    if (this.hasPrevPlayer) {
      this.update(0, weather, this.lastPlayerPos, this.lastDayFactor);
    }
  }

  /**
   * Scales sandstorm & rain particle simulation cleanly for Low / Medium / High / Ultra graphics tiers.
   * Uses pre-allocated BufferGeometry draw ranges with zero runtime allocations.
   */
  setQualityLevel(tier: LodQuality) {
    this.qualityTier = tier;
    if (tier === 'low') {
      this.particleDensity = 0.42;
      this.activeRainCount = 560;
      this.activeFarRainCount = 300;
      this.activeRainVeilCount = 55;
      this.activeDustCount = 320;
      this.activeSandSheetCount = 110;
      this.activeSandStreakCount = 0;
      this.activeFarSandCount = 90;
      this.dustMat.size = 2.35;
      this.sandSheetMat.size = 7.4;
    } else if (tier === 'medium') {
      this.particleDensity = 0.85;
      this.activeRainCount = 820;
      this.activeFarRainCount = 520;
      this.activeRainVeilCount = 82;
      this.activeDustCount = 640;
      this.activeSandSheetCount = 240;
      this.activeSandStreakCount = 180;
      this.activeFarSandCount = 145;
      this.dustMat.size = 2.05;
      this.sandSheetMat.size = 6.8;
    } else if (tier === 'high') {
      this.particleDensity = 1.45;
      this.activeRainCount = 1050;
      this.activeFarRainCount = 720;
      this.activeRainVeilCount = 110;
      this.activeDustCount = 1180;
      this.activeSandSheetCount = 460;
      this.activeSandStreakCount = 420;
      this.activeFarSandCount = 205;
      this.dustMat.size = 1.85;
      this.sandSheetMat.size = 6.2;
    } else {
      // Ultra: dense multi-layered turbulent desert sandstorm & full-horizon rain curtain simulation
      this.particleDensity = 2.0;
      this.activeRainCount = this.maxRainCount;
      this.activeFarRainCount = this.maxFarRainCount;
      this.activeRainVeilCount = this.maxRainVeilCount;
      this.activeDustCount = this.maxDustCount;
      this.activeSandSheetCount = this.maxSandSheetCount;
      this.activeSandStreakCount = this.maxSandStreakCount;
      this.activeFarSandCount = this.maxFarSandCount;
      this.dustMat.size = 1.72;
      this.sandSheetMat.size = 5.9;
    }
    this.applyDrawRanges();
  }

  /**
   * Continuous density scalar (0.4 .. 2.0) alternative for custom video presets.
   */
  setParticleDensity(density: number) {
    const d = THREE.MathUtils.clamp(density, 0.4, 2.0);
    this.particleDensity = d;
    const norm = (d - 0.4) / 1.6;
    this.activeRainCount = Math.min(this.maxRainCount, Math.round(540 + norm * (this.maxRainCount - 540)));
    this.activeFarRainCount = Math.min(this.maxFarRainCount, Math.round(280 + norm * (this.maxFarRainCount - 280)));
    this.activeRainVeilCount = Math.min(
      this.maxRainVeilCount,
      Math.round(50 + norm * (this.maxRainVeilCount - 50))
    );
    this.activeDustCount = Math.min(this.maxDustCount, Math.round(300 + norm * (this.maxDustCount - 300)));
    this.activeSandSheetCount = Math.min(
      this.maxSandSheetCount,
      Math.round(100 + norm * (this.maxSandSheetCount - 100))
    );
    this.activeSandStreakCount =
      d < 0.65 ? 0 : Math.min(this.maxSandStreakCount, Math.round(norm * this.maxSandStreakCount));
    this.activeFarSandCount = Math.min(
      this.maxFarSandCount,
      Math.round(85 + norm * (this.maxFarSandCount - 85))
    );
    this.applyDrawRanges();
  }

  private applyDrawRanges() {
    this.rainLines.geometry.setDrawRange(0, this.activeRainCount * 2);
    this.farRainLines.geometry.setDrawRange(0, this.activeFarRainCount * 2);
    this.rainVeilPoints.geometry.setDrawRange(0, this.activeRainVeilCount);
    this.dustPoints.geometry.setDrawRange(0, this.activeDustCount);
    this.sandSheetPoints.geometry.setDrawRange(0, this.activeSandSheetCount);
    this.sandStreaks.geometry.setDrawRange(0, this.activeSandStreakCount * 2);
    this.farSandPoints.geometry.setDrawRange(0, this.activeFarSandCount);
    this.cloudInstA.count = this.activeCloudsPerArchetype;
    this.cloudInstB.count = this.activeCloudsPerArchetype;
  }

  update(
    dt: number,
    weather: WeatherType,
    playerPos: THREE.Vector3,
    dayFactor: number
  ): { mods: WeatherLightingMods; thunderClap: boolean } {
    this.windClock += dt;
    // Smooth organic atmospheric transitions (~6-8s for storms & skies to roll in naturally)
    const blendRate = Math.min(1, dt * 0.42);
    this.rainIntensity = THREE.MathUtils.lerp(this.rainIntensity, weather === 'rain' ? 1 : 0, blendRate);
    this.dustIntensity = THREE.MathUtils.lerp(this.dustIntensity, weather === 'dust' ? 1 : 0, blendRate);
    this.overcastIntensity = THREE.MathUtils.lerp(
      this.overcastIntensity,
      weather === 'overcast' || weather === 'rain' ? 1 : 0,
      blendRate
    );

    // Persistent post-rain surface wetness: soaks surfaces during rain, then lingers & gleams after rain stops!
    if (this.rainIntensity > 0.14) {
      this.surfaceWetness = Math.min(1, this.surfaceWetness + dt * 0.16 * this.rainIntensity);
    } else if (this.surfaceWetness > 0) {
      const dryRate = weather === 'dust' ? 0.045 : 0.014;
      this.surfaceWetness = Math.max(0, this.surfaceWetness - dt * dryRate);
    }

    // Track player movement delta for realistic world-space particle advection
    let moveDX = 0;
    let moveDZ = 0;
    if (this.hasPrevPlayer) {
      moveDX = playerPos.x - this.prevPlayerX;
      moveDZ = playerPos.z - this.prevPlayerZ;
      // Guard against fast-travel teleports
      if (moveDX * moveDX + moveDZ * moveDZ > 2500) {
        moveDX = 0;
        moveDZ = 0;
      }
    }
    this.prevPlayerX = playerPos.x;
    this.prevPlayerZ = playerPos.z;
    this.lastPlayerPos.copy(playerPos);
    this.lastDayFactor = dayFactor;
    this.hasPrevPlayer = true;

    const t = this.windClock;
    const baseGust = 1.0 + Math.sin(t * 0.68) * 0.36 + Math.cos(t * 1.58) * 0.2;
    const rawSquall = Math.max(0, Math.sin(t * 0.31 + 0.6) * 0.65 + Math.sin(t * 0.19 - 1.1) * 0.35);
    const squallWave = rawSquall * rawSquall;
    this.dustGustSmooth = THREE.MathUtils.lerp(this.dustGustSmooth, squallWave, Math.min(1, dt * 1.6));
    const sandGust = baseGust + this.dustGustSmooth * 1.25;
    const px = playerPos.x;
    const pz = playerPos.z;

    // 1. Multi-Range Rain Simulation: Crisp Near-Field + Full-Draw-Distance Rain Curtains & Veils!
    const rainVisible = this.rainIntensity > 0.015;
    this.rainLines.visible = rainVisible;
    this.farRainLines.visible = rainVisible && this.activeFarRainCount > 0;
    this.rainVeilPoints.visible = rainVisible && this.activeRainVeilCount > 0;

    if (rainVisible) {
      const rainLit = Math.min(1, dayFactor + this.lightningFlash * 0.55);
      this.rainMat.color.copy(this.colRainNight).lerp(this.colRainDay, rainLit);
      this.rainMat.opacity = this.rainIntensity * 0.54;
      this.rainLines.position.set(px, playerPos.y - 4, pz);
      const posAttr = this.rainLines.geometry.attributes.position as THREE.BufferAttribute;
      const slantX = 5.4 * baseGust;
      const slantZ = 2.1 * baseGust;
      const rainN = this.activeRainCount;
      for (let i = 0; i < rainN; i++) {
        const idx = i * 6;
        let y = this.rainPositions[idx + 1] - 37 * dt;
        let x = this.rainPositions[idx] - slantX * dt;
        let z = this.rainPositions[idx + 2] - slantZ * dt;
        if (y < 0 || x < -48 || x > 48 || z < -48 || z > 48) {
          y = 43 + Math.random() * 5;
          x = (Math.random() - 0.5) * 96;
          z = (Math.random() - 0.5) * 96;
        }
        this.rainPositions[idx] = x;
        this.rainPositions[idx + 1] = y;
        this.rainPositions[idx + 2] = z;
        this.rainPositions[idx + 3] = x - 0.18 * baseGust;
        this.rainPositions[idx + 4] = y - 1.55;
        this.rainPositions[idx + 5] = z - 0.09 * baseGust;
      }
      posAttr.needsUpdate = true;

      // 1B. Far-Field Long-Range Rain Curtain Streaks spanning 52m .. min(drawDistance, 1150)m!
      const farMaxDist = Math.min(1150, Math.max(165, this.drawDistance));
      const farMinDist = 52;
      const farSpan = farMaxDist - farMinDist;
      this.farRainMat.color.copy(this.colFarRainNight).lerp(this.colFarRainDay, rainLit);
      this.farRainMat.opacity = this.rainIntensity * (0.34 + this.lightningFlash * 0.18);
      const farPosAttr = this.farRainLines.geometry.attributes.position as THREE.BufferAttribute;
      const farN = this.activeFarRainCount;
      const farSlantX = 1.35 * baseGust;
      const farSlantZ = 0.55 * baseGust;
      const angDrift = dt * 0.018 * baseGust;
      for (let i = 0; i < farN; i++) {
        let ry = this.farRainY[i] - this.farRainSpeed[i] * dt;
        let ang = this.farRainAngle[i] + angDrift;
        if (ang > Math.PI * 2) ang -= Math.PI * 2;
        this.farRainAngle[i] = ang;

        const rad = farMinDist + this.farRainRadFrac[i] * farSpan;
        const wx = px + Math.cos(ang) * rad;
        const wz = pz + Math.sin(ang) * rad;
        const groundY = Math.max(WATER_LEVEL, renderedTerrainHeightAt(wx, wz));
        if (ry < 0) {
          ry = 115 + Math.random() * 42;
        }
        this.farRainY[i] = ry;

        const wy = groundY + ry;
        const segLen = this.farRainLen[i] * (0.85 + this.farRainRadFrac[i] * 0.65);
        const idx = i * 6;
        this.farRainPositions[idx] = wx;
        this.farRainPositions[idx + 1] = wy;
        this.farRainPositions[idx + 2] = wz;
        this.farRainPositions[idx + 3] = wx - farSlantX;
        this.farRainPositions[idx + 4] = wy - segLen;
        this.farRainPositions[idx + 5] = wz - farSlantZ;
      }
      farPosAttr.needsUpdate = true;

      // 1C. Distant Volumetric Atmospheric Rain-Sheet Veils sweeping across the horizon!
      this.rainVeilMat.color.copy(this.colFarRainNight).lerp(this.colFarRainDay, rainLit);
      this.rainVeilMat.opacity = this.rainIntensity * 0.24;
      const veilPosAttr = this.rainVeilPoints.geometry.attributes.position as THREE.BufferAttribute;
      const veilMinDist = 92;
      const veilSpan = Math.max(80, Math.min(1150, this.drawDistance * 0.95) - veilMinDist);
      const veilN = this.activeRainVeilCount;
      for (let i = 0; i < veilN; i++) {
        let ang = this.rainVeilAngle[i] + dt * 0.012 * baseGust;
        if (ang > Math.PI * 2) ang -= Math.PI * 2;
        this.rainVeilAngle[i] = ang;
        const rad = veilMinDist + this.rainVeilRadFrac[i] * veilSpan;
        const wx = px + Math.cos(ang) * rad;
        const wz = pz + Math.sin(ang) * rad;
        const groundY = Math.max(WATER_LEVEL, renderedTerrainHeightAt(wx, wz));
        const bob = Math.sin(t * 0.65 + this.rainVeilPhase[i]) * 6.0;
        const idx = i * 3;
        this.rainVeilPositions[idx] = wx;
        this.rainVeilPositions[idx + 1] = groundY + this.rainVeilAlt[i] + bob;
        this.rainVeilPositions[idx + 2] = wz;
      }
      veilPosAttr.needsUpdate = true;
    }

    // 2. Multi-Layered Frontier Desert Sandstorm Simulation across full Draw Distance!
    const dustVisible = this.dustIntensity > 0.015;
    this.dustPoints.visible = dustVisible;
    this.sandSheetPoints.visible = dustVisible && this.activeSandSheetCount > 0;
    this.sandStreaks.visible = dustVisible && this.activeSandStreakCount > 0;
    this.farSandPoints.visible = dustVisible && this.activeFarSandCount > 0;

    if (dustVisible) {
      const windAngle = 0.32 + Math.sin(t * 0.23) * 0.16 + Math.cos(t * 0.51) * 0.06;
      const windDirX = Math.cos(windAngle);
      const windDirZ = Math.sin(windAngle);
      const crossX = -windDirZ;
      const crossZ = windDirX;

      // Day/night brightness modulation so dark midnight sandstorms stay moody umber, never bright orange
      const litScale = 0.22 + 0.78 * dayFactor;
      const highTierBoost = this.qualityTier === 'ultra' ? 1.12 : this.qualityTier === 'high' ? 1.0 : 0.88;
      const gustAlpha = 0.82 + this.dustGustSmooth * 0.35;

      // Scale near-field wrap span slightly with draw distance while farSandPoints carries the storm across the horizon!
      const nearScale = THREE.MathUtils.clamp(this.drawDistance / 680, 0.9, 1.38);
      const dustHalf = 66 * nearScale;
      const dustSpan = dustHalf * 2;
      const sheetHalf = 62 * nearScale;
      const sheetSpan = sheetHalf * 2;

      // 2A. Dense Turbulent Swirling Airborne Sand Grains with Curl Vortex Eddies
      this.dustMat.opacity = Math.min(0.88, this.dustIntensity * 0.66 * gustAlpha * highTierBoost);
      const dustPosAttr = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
      const dustColAttr = this.dustPoints.geometry.attributes.color as THREE.BufferAttribute;
      const dustN = this.activeDustCount;

      for (let i = 0; i < dustN; i++) {
        const phase = this.dustPhase[i];
        const spd = this.dustSpeed[i];
        const swirl = this.dustSwirl[i];

        let rx = this.dustRelX[i] - moveDX;
        let ry = this.dustRelY[i];
        let rz = this.dustRelZ[i] - moveDZ;

        // 3D curl-like turbulent vortex eddies + fierce horizontal wind advection
        const curlA = Math.sin(rx * 0.082 + t * 1.95 + phase);
        const curlB = Math.cos(rz * 0.082 - t * 1.68 + phase * 1.37);
        const curlC = Math.sin((rx - rz) * 0.055 + ry * 0.16 + t * 2.35);

        const fwdVel = (24.0 + spd * 18.0) * sandGust;
        const sideVel = (curlA * 6.4 + curlC * 4.1) * swirl * (0.7 + sandGust * 0.45);
        const vertVel = (curlB * 3.6 + curlA * curlC * 3.1) * swirl;

        rx += (windDirX * fwdVel + crossX * sideVel) * dt;
        rz += (windDirZ * fwdVel + crossZ * sideVel) * dt;
        ry += vertVel * dt;

        // Toroidal wrap around player
        if (rx > dustHalf) rx -= dustSpan;
        else if (rx < -dustHalf) rx += dustSpan;
        if (rz > dustHalf) rz -= dustSpan;
        else if (rz < -dustHalf) rz += dustSpan;
        if (ry < 0.35) ry = 25.5;
        else if (ry > 27.0) ry = 0.65;

        this.dustRelX[i] = rx;
        this.dustRelY[i] = ry;
        this.dustRelZ[i] = rz;

        const wx = px + rx;
        const wz = pz + rz;
        const groundY = Math.max(WATER_LEVEL + 0.1, renderedTerrainHeightAt(wx, wz));
        const idx = i * 3;
        this.dustPositions[idx] = wx;
        this.dustPositions[idx + 1] = groundY + ry;
        this.dustPositions[idx + 2] = wz;

        const shift = this.dustTintShift[i];
        const altShade = 0.88 + Math.min(0.2, ry * 0.012);
        const cMul = litScale * altShade;
        this.dustColors[idx] = (0.84 + shift * 0.14) * cMul;
        this.dustColors[idx + 1] = (0.58 + shift * 0.15) * cMul;
        this.dustColors[idx + 2] = (0.34 + shift * 0.12) * cMul;
      }
      dustPosAttr.needsUpdate = true;
      dustColAttr.needsUpdate = true;

      // 2B. Fast Low-Altitude Ground-Hugging Blowing Sand Sheets & Drifting Sand Ripples
      if (this.sandSheetPoints.visible) {
        this.sandSheetMat.opacity = Math.min(
          0.62,
          this.dustIntensity * (0.34 + this.dustGustSmooth * 0.22) * highTierBoost
        );
        const sheetPosAttr = this.sandSheetPoints.geometry.attributes.position as THREE.BufferAttribute;
        const sheetColAttr = this.sandSheetPoints.geometry.attributes.color as THREE.BufferAttribute;
        const sheetN = this.activeSandSheetCount;

        for (let i = 0; i < sheetN; i++) {
          const phase = this.sheetPhase[i];
          const spd = this.sheetSpeed[i];

          let rx = this.sheetRelX[i] - moveDX;
          let rz = this.sheetRelZ[i] - moveDZ;

          const rippleSide = Math.sin(t * 2.5 + phase + rx * 0.09) * 4.4;
          const sheetVel = (26.0 + spd * 19.0) * sandGust;
          rx += (windDirX * sheetVel + crossX * rippleSide) * dt;
          rz += (windDirZ * sheetVel + crossZ * rippleSide) * dt;

          if (rx > sheetHalf) rx -= sheetSpan;
          else if (rx < -sheetHalf) rx += sheetSpan;
          if (rz > sheetHalf) rz -= sheetSpan;
          else if (rz < -sheetHalf) rz += sheetSpan;

          this.sheetRelX[i] = rx;
          this.sheetRelZ[i] = rz;

          const wx = px + rx;
          const wz = pz + rz;
          const groundY = Math.max(WATER_LEVEL + 0.12, renderedTerrainHeightAt(wx, wz));
          const rippleBob = Math.sin(t * 3.4 + phase + (rx * windDirX + rz * windDirZ) * 0.15) * 0.34;
          const idx = i * 3;
          this.sheetPositions[idx] = wx;
          this.sheetPositions[idx + 1] = groundY + this.sheetBaseH[i] + rippleBob;
          this.sheetPositions[idx + 2] = wz;

          const shift = this.sheetTintShift[i];
          const cMul = litScale * (0.9 + this.dustGustSmooth * 0.14);
          this.sheetColors[idx] = (0.86 + shift * 0.12) * cMul;
          this.sheetColors[idx + 1] = (0.61 + shift * 0.12) * cMul;
          this.sheetColors[idx + 2] = (0.36 + shift * 0.1) * cMul;
        }
        sheetPosAttr.needsUpdate = true;
        sheetColAttr.needsUpdate = true;
      }

      // 2C. High-Speed Wind-Streaked Blowing Sand Grains
      if (this.sandStreaks.visible) {
        this.colStreakWork.setRGB(0.89 * litScale, 0.67 * litScale, 0.43 * litScale);
        this.sandStreakMat.color.copy(this.colStreakWork);
        this.sandStreakMat.opacity = Math.min(0.56, this.dustIntensity * (0.28 + this.dustGustSmooth * 0.26));
        const streakPosAttr = this.sandStreaks.geometry.attributes.position as THREE.BufferAttribute;
        const streakN = this.activeSandStreakCount;
        const stHalf = 48;
        const stSpan = 96;
        const tailScale = 1.45 + sandGust * 1.15;

        for (let i = 0; i < streakN; i++) {
          const phase = this.streakPhase[i];
          const spd = this.streakSpeed[i];

          let rx = this.streakRelX[i] - moveDX;
          let ry = this.streakRelY[i];
          let rz = this.streakRelZ[i] - moveDZ;

          const whip = Math.sin(t * 3.8 + phase) * 5.2;
          const vel = (38.0 + spd * 24.0) * sandGust;
          const vx = windDirX * vel + crossX * whip;
          const vz = windDirZ * vel + crossZ * whip;
          const vy = Math.cos(t * 2.9 + phase * 1.4) * 2.6;

          rx += vx * dt;
          rz += vz * dt;
          ry += vy * dt;

          if (rx > stHalf) rx -= stSpan;
          else if (rx < -stHalf) rx += stSpan;
          if (rz > stHalf) rz -= stSpan;
          else if (rz < -stHalf) rz += stSpan;
          if (ry < 0.25) ry = 14.0;
          else if (ry > 15.0) ry = 0.45;

          this.streakRelX[i] = rx;
          this.streakRelY[i] = ry;
          this.streakRelZ[i] = rz;

          const wx = px + rx;
          const wz = pz + rz;
          const groundY = Math.max(WATER_LEVEL + 0.1, renderedTerrainHeightAt(wx, wz));
          const wy = groundY + ry;

          const invV = tailScale / (Math.hypot(vx, vy, vz) || 1);
          const idx = i * 6;
          this.streakPositions[idx] = wx;
          this.streakPositions[idx + 1] = wy;
          this.streakPositions[idx + 2] = wz;
          this.streakPositions[idx + 3] = wx - vx * invV;
          this.streakPositions[idx + 4] = wy - vy * invV;
          this.streakPositions[idx + 5] = wz - vz * invV;
        }
        streakPosAttr.needsUpdate = true;
      }

      // 2D. Far-Field Rolling Sandstorm Wall Billows spanning across Draw Distance (75m .. min(drawDistance * 0.92, 900)m)
      if (this.farSandPoints.visible) {
        this.farSandMat.opacity = Math.min(0.42, this.dustIntensity * (0.24 + this.dustGustSmooth * 0.16));
        const farSandPosAttr = this.farSandPoints.geometry.attributes.position as THREE.BufferAttribute;
        const farSandColAttr = this.farSandPoints.geometry.attributes.color as THREE.BufferAttribute;
        const farSandMin = 75;
        const farSandSpan = Math.max(90, Math.min(1150, this.drawDistance * 0.92) - farSandMin);
        const farSandN = this.activeFarSandCount;
        const swirlRate = dt * 0.025 * sandGust;
        for (let i = 0; i < farSandN; i++) {
          let ang = this.farSandAngle[i] + swirlRate;
          if (ang > Math.PI * 2) ang -= Math.PI * 2;
          this.farSandAngle[i] = ang;
          const rad = farSandMin + this.farSandRadFrac[i] * farSandSpan;
          const wx = px + Math.cos(ang) * rad;
          const wz = pz + Math.sin(ang) * rad;
          const groundY = Math.max(WATER_LEVEL + 0.4, renderedTerrainHeightAt(wx, wz));
          const lift = Math.sin(t * 1.15 + this.farSandPhase[i]) * 4.2;
          const idx = i * 3;
          this.farSandPositions[idx] = wx;
          this.farSandPositions[idx + 1] = groundY + this.farSandAlt[i] + lift;
          this.farSandPositions[idx + 2] = wz;

          const sh = this.farSandTint[i];
          const cMul = litScale * (0.85 + this.dustGustSmooth * 0.15);
          this.farSandColors[idx] = (0.82 + sh * 0.12) * cMul;
          this.farSandColors[idx + 1] = (0.57 + sh * 0.11) * cMul;
          this.farSandColors[idx + 2] = (0.33 + sh * 0.09) * cMul;
        }
        farSandPosAttr.needsUpdate = true;
        farSandColAttr.needsUpdate = true;
      }
    }

    // 3. Lightning flash & delayed rolling thunder during heavy Frontier Rainstorms
    let thunderClap = false;
    if (this.lightningFlash > 0.001) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 4.4);
    }
    if (this.pendingThunderDelay > 0) {
      this.pendingThunderDelay -= dt;
      if (this.pendingThunderDelay <= 0) {
        this.pendingThunderDelay = -1;
        thunderClap = true;
      }
    }
    if (this.rainIntensity > 0.58) {
      this.thunderTimer -= dt;
      if (this.thunderTimer <= 0) {
        this.thunderTimer = 11 + Math.random() * 14;
        this.lightningFlash = 0.85 + Math.random() * 0.4;
        this.pendingThunderDelay = 0.45 + Math.random() * 0.95;
      }
    }

    // 4. Drifting Solid Opaque Fluffy Multi-Puff Cumulus Clouds (2 draw calls, Y = 212–268m, zero per-frame allocations!)
    this.cloudGroup.visible = this.cloudsVisible;
    this.colCloudOut.copy(this.colNight).lerp(this.colDay, dayFactor);
    this.colCloudOut.lerp(this.colStorm, this.overcastIntensity * 0.62);
    this.colDustWork.copy(this.colDust).lerp(this.colDustGust, this.dustGustSmooth * 0.65);
    this.colCloudOut.lerp(this.colDustWork, this.dustIntensity * (0.34 + 0.46 * dayFactor));
    if (this.lightningFlash > 0.01) {
      this.colCloudOut.lerp(this.colDay, Math.min(0.85, this.lightningFlash * 0.75));
    }
    this.cloudMat.color.copy(this.colCloudOut);

    if (this.cloudsVisible) {
      const halfSpan = this.cloudSpan * 0.5;
      const stormExpandXZ = 1.0 + this.overcastIntensity * 0.36 + this.dustIntensity * 0.16;
      const stormExpandY = 1.0 + this.overcastIntensity * 0.22;
      const activePerArch = this.activeCloudsPerArchetype;
      for (let i = 0; i < this.clouds.length; i++) {
        const c = this.clouds[i];
        if (c.slot >= activePerArch) continue;
        c.offsetX +=
          c.speed * (1 + this.dustIntensity * (1.8 + this.dustGustSmooth * 1.1) + this.rainIntensity * 0.9) * dt;
        c.offsetZ += c.speed * (0.25 + this.dustIntensity * 0.45) * dt;
        const relX =
          ((((c.offsetX - px) % this.cloudSpan) + this.cloudSpan * 1.5) % this.cloudSpan) - halfSpan;
        const relZ =
          ((((c.offsetZ - pz) % this.cloudSpan) + this.cloudSpan * 1.5) % this.cloudSpan) - halfSpan;
        // Keep cloud base soaring high at Y = 212–268m (only gentle -8m dip in heavy storms -> valleys stay clear!)
        this.cloudDummy.position.set(
          px + relX,
          c.baseY - this.overcastIntensity * 8 - this.dustIntensity * 6,
          pz + relZ
        );
        this.cloudDummy.rotation.set(0, c.rotY, 0);
        this.cloudDummy.scale.set(
          c.scaleX * stormExpandXZ,
          c.scaleY * stormExpandY,
          c.scaleZ * stormExpandXZ
        );
        this.cloudDummy.updateMatrix();
        if (c.archetype === 0) {
          this.cloudInstA.setMatrixAt(c.slot, this.cloudDummy.matrix);
        } else {
          this.cloudInstB.setMatrixAt(c.slot, this.cloudDummy.matrix);
        }
      }
      this.cloudInstA.count = activePerArch;
      this.cloudInstB.count = activePerArch;
      this.cloudInstA.instanceMatrix.needsUpdate = true;
      this.cloudInstB.instanceMatrix.needsUpdate = true;
    }

    // 5. Rich Warm Amber-Ochre Sandstorm Haze & Dark Night-Safe Storm Tints
    this.colDustWork.copy(this.colDustTint).lerp(this.colDustTintDeep, this.dustGustSmooth * 0.7);
    this.colDustWork.lerp(this.colDustTintNight, (1 - dayFactor) * 0.82);
    this.colRainWork.copy(this.colRainTintNight).lerp(this.colRainTint, dayFactor);
    this.colSkyTintOut.copy(this.colRainWork).lerp(this.colDustWork, this.dustIntensity);

    this.modsOut.sunMult = Math.max(
      0.22,
      1 - this.overcastIntensity * 0.52 - this.dustIntensity * (0.36 + this.dustGustSmooth * 0.22)
    );
    this.modsOut.fogMult =
      1 +
      this.overcastIntensity * 0.42 +
      this.rainIntensity * 0.68 +
      this.dustIntensity * (2.05 + this.dustGustSmooth * 1.25);
    const overcastOnly = Math.max(0, this.overcastIntensity - this.rainIntensity);
    this.modsOut.fogBoost =
      overcastOnly * 0.00024 +
      this.rainIntensity * 0.00108 +
      this.dustIntensity * (0.00225 + this.dustGustSmooth * 0.00145);
    this.modsOut.rainIntensity = this.rainIntensity;
    this.modsOut.dustIntensity = this.dustIntensity;
    this.modsOut.overcastIntensity = this.overcastIntensity;
    this.modsOut.skyTintStrength = Math.min(
      0.92,
      Math.max(this.overcastIntensity * 0.44, this.dustIntensity * (0.68 + this.dustGustSmooth * 0.22))
    );
    this.modsOut.lightningFlash = this.lightningFlash;
    this.modsOut.rainWetness = this.surfaceWetness;
    this.updateResultOut.thunderClap = thunderClap;

    return this.updateResultOut;
  }

  getQualityTier(): LodQuality {
    return this.qualityTier;
  }

  getParticleDensity(): number {
    return this.particleDensity;
  }

  dispose(scene: THREE.Scene) {
    this.rainLines.geometry.dispose();
    this.rainMat.dispose();
    this.farRainLines.geometry.dispose();
    this.farRainMat.dispose();
    this.rainVeilPoints.geometry.dispose();
    this.rainVeilMat.dispose();
    this.rainVeilTex.dispose();
    this.dustPoints.geometry.dispose();
    this.dustMat.dispose();
    this.dustTex.dispose();
    this.sandSheetPoints.geometry.dispose();
    this.sandSheetMat.dispose();
    this.sandSheetTex.dispose();
    this.sandStreaks.geometry.dispose();
    this.sandStreakMat.dispose();
    this.farSandPoints.geometry.dispose();
    this.farSandMat.dispose();
    this.cloudInstA.geometry.dispose();
    this.cloudInstB.geometry.dispose();
    this.cloudMat.dispose();
    scene.remove(this.group);
  }
}
