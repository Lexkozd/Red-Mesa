import * as THREE from 'three';
import type { LodQuality } from './types';

export interface ProceduralTextureSet {
  woodPlank: THREE.CanvasTexture;
  woodPlankNormal: THREE.CanvasTexture;
  woodDark: THREE.CanvasTexture;
  sandstone: THREE.CanvasTexture;
  sandstoneNormal: THREE.CanvasTexture;
  terrainDetail: THREE.CanvasTexture;
  terrainNormal: THREE.CanvasTexture;
  pineBark: THREE.CanvasTexture;
  pineBarkNormal: THREE.CanvasTexture;
  canvasTent: THREE.CanvasTexture;
  horseCoat: THREE.CanvasTexture;
  horseCoatNormal: THREE.CanvasTexture;
  saddleLeather: THREE.CanvasTexture;
  saddleLeatherNormal: THREE.CanvasTexture;
  navajoBlanket: THREE.CanvasTexture;
  dusterCloth: THREE.CanvasTexture;
  rustIron: THREE.CanvasTexture;
  rustIronNormal: THREE.CanvasTexture;
  waterColor: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  signSaloon: THREE.CanvasTexture;
  signSheriff: THREE.CanvasTexture;
  signStore: THREE.CanvasTexture;
  signDepot: THREE.CanvasTexture;
  signInn: THREE.CanvasTexture;
  signCopperTavern: THREE.CanvasTexture;
  signSilverCantina: THREE.CanvasTexture;
  signAssay: THREE.CanvasTexture;
  signBarber: THREE.CanvasTexture;
  signBank: THREE.CanvasTexture;
  signGunsmith: THREE.CanvasTexture;
  signBlacksmith: THREE.CanvasTexture;
  barberPole: THREE.CanvasTexture;
  stoneMasonry: THREE.CanvasTexture;
  stoneMasonryNormal: THREE.CanvasTexture;
  adobePlaster: THREE.CanvasTexture;
  adobePlasterNormal: THREE.CanvasTexture;
  mahoganyWood: THREE.CanvasTexture;
  interiorFloor: THREE.CanvasTexture;
  gravelBallast: THREE.CanvasTexture;
  gravelBallastNormal: THREE.CanvasTexture;
  gravelBallastRoughness: THREE.CanvasTexture;
  railTie: THREE.CanvasTexture;
  railTieNormal: THREE.CanvasTexture;
  mudRoad: THREE.CanvasTexture;
  mudRoadNormal: THREE.CanvasTexture;
  mudRoadRoughness: THREE.CanvasTexture;
  mudPatch: THREE.CanvasTexture;
  pineLeafAlpha: THREE.CanvasTexture;
  bushLeafAlpha: THREE.CanvasTexture;
  lodTreeBillboard: THREE.CanvasTexture;
  grassBillboard: THREE.CanvasTexture;
  applyQualityPreset: (preset: LodQuality, maxGpuAnisotropy: number) => void;
  waitForExternalImages: () => Promise<void>;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// Fast tileable 2D value noise for seamless 512px PBR maps
function hashWrap(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function tileableNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hashWrap(ix, iy, freq, seed);
  const b = hashWrap(ix + 1, iy, freq, seed);
  const c = hashWrap(ix, iy + 1, freq, seed);
  const d = hashWrap(ix + 1, iy + 1, freq, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function tileableFbm(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += tileableNoise(u, v, freq, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/**
 * Converts a grayscale Float32Array heightmap [0..1] into a crisp tangent-space Normal Map.
 */
function buildNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const hL = height[y * size + xm];
      const hR = height[y * size + xp];
      const hD = height[ym * size + x];
      const hU = height[yp * size + x];

      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(canvas, repeatX, repeatY, false);
}

function createWoodPbr(
  baseRgb: [number, number, number],
  darkVariant: boolean
): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const height = new Float32Array(size * size);

  const planks = 6;
  const [r0, g0, b0] = baseRgb;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const plankIdx = Math.floor(v * planks);
    const plankLocalV = (v * planks) % 1;
    const plankShift = (((plankIdx * 37) % 21) - 10) * (darkVariant ? 0.9 : 1.15);
    const seam = plankLocalV < 0.025 || plankLocalV > 0.975 ? 1 : 0;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Stretched horizontal wood grain + organic wave
      const warp = tileableFbm(u, v, 4, 3, 11 + plankIdx * 3) * 0.25;
      const rings = Math.sin((plankLocalV * 14 + warp * 18) * Math.PI) * 0.5 + 0.5;
      const fibers = tileableFbm(u * 1, v * 8, 8, 3, 41 + plankIdx);
      const grain = rings * 0.45 + fibers * 0.55;

      // Subtle dark weather streaks near plank edges
      const edgeWeather = Math.pow(Math.abs(plankLocalV - 0.5) * 2, 3) * 0.22;
      const hVal = seam ? 0.05 : 0.45 + grain * 0.45 - edgeWeather * 0.25;
      height[y * size + x] = hVal;

      const shade = seam ? 0.24 : 0.72 + grain * 0.36 - edgeWeather;
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(8, Math.min(255, Math.round((r0 + plankShift) * shade)));
      data[idx + 1] = Math.max(6, Math.min(255, Math.round((g0 + plankShift * 0.8) * shade)));
      data[idx + 2] = Math.max(5, Math.min(255, Math.round((b0 + plankShift * 0.65) * shade)));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle weathered iron nails along planks
  for (let p = 0; p < planks; p++) {
    const py = ((p + 0.5) / planks) * size;
    for (const nx of [26, 256, 486]) {
      ctx.fillStyle = 'rgba(26, 18, 13, 0.75)';
      ctx.beginPath();
      ctx.arc(nx + ((p * 19) % 14), py, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return {
    albedo: finalizeTexture(canvas, 2, 2, true),
    normal: buildNormalFromHeight(height, size, 4.5, 2, 2),
  };
}

function createSandstonePbr(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const distort = (tileableFbm(u, v, 4, 3, 7) - 0.5) * 0.14;
      const strataCoord = (v + distort + 1) % 1;
      const band1 = Math.sin(strataCoord * Math.PI * 16) * 0.5 + 0.5;
      const band2 = Math.sin(strataCoord * Math.PI * 42 + 1.1) * 0.5 + 0.5;
      const micro = tileableFbm(u, v, 16, 4, 29);
      const crack = Math.abs(tileableFbm(u, v, 6, 3, 83) - 0.5);
      const fissure = crack < 0.022 ? (0.022 - crack) / 0.022 : 0;

      const hVal = Math.max(0, 0.35 + band1 * 0.25 + band2 * 0.12 + micro * 0.28 - fissure * 0.55);
      height[y * size + x] = hVal;

      // Rich Navajo terracotta, iron-oxide ochre, and dark desert varnish
      const r = 132 + band1 * 48 + band2 * 16 + (micro - 0.5) * 34 - fissure * 65;
      const g = 62 + band1 * 28 + band2 * 12 + (micro - 0.5) * 24 - fissure * 38;
      const b = 38 + band1 * 18 + (micro - 0.5) * 18 - fissure * 24;

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(18, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(10, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(8, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    albedo: finalizeTexture(canvas, 3, 3, true),
    normal: buildNormalFromHeight(height, size, 6.2, 3, 3),
  };
}

function createTerrainDetailPbr(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const broad = tileableFbm(u, v, 6, 3, 13);
      const grit = tileableFbm(u, v, 24, 3, 55);
      const pebbles = tileableNoise(u, v, 48, 91);
      const pebblePeak = pebbles > 0.78 ? (pebbles - 0.78) * 2.2 : 0;

      const hVal = broad * 0.42 + grit * 0.38 + pebblePeak * 0.35;
      height[y * size + x] = hVal;

      // Neutral-warm multiplicative detail so rich biome vertex colors shine naturally
      const lum = 192 + (broad - 0.5) * 44 + (grit - 0.5) * 42 + pebblePeak * 28;
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(120, Math.min(255, Math.round(lum)));
      data[idx + 1] = Math.max(115, Math.min(255, Math.round(lum * 0.975)));
      data[idx + 2] = Math.max(105, Math.min(255, Math.round(lum * 0.93)));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    albedo: finalizeTexture(canvas, 64, 64, true),
    normal: buildNormalFromHeight(height, size, 4.8, 64, 64),
  };
}

/**
 * Generates hyper-realistic 512px frontier muddy road PBR maps (albedo + normal + roughness)
 * featuring twin sunken wagon-wheel ruts, hoof-churned dark clay clods, damp glistening puddles,
 * and organic feathered alpha edges so roads blend seamlessly into surrounding lush grass!
 */
function createMudRoadPbr(): {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const [rCanvas, rCtx] = makeCanvas(size, size);
  const rImg = rCtx.createImageData(size, size);
  const rData = rImg.data;
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // u = 0..1 across width of road, v = 0..1 along road length
      const edgeDist = Math.abs(u - 0.5) * 2; // 0 at center, 1 at outer shoulder
      const edgeNoise = tileableFbm(u * 2, v * 4, 8, 3, 211) * 0.22;
      const alphaMask = Math.max(0, Math.min(1, 1 - (edgeDist - 0.64 + edgeNoise) / 0.34));

      // Twin sunken wagon-wheel ruts around u = 0.28 and u = 0.72 (with gentle natural wander along v)
      const wander = (tileableFbm(0.25, v, 3, 2, 137) - 0.5) * 0.045;
      const rutL = Math.exp(-Math.pow((u - (0.29 + wander)) / 0.095, 2));
      const rutR = Math.exp(-Math.pow((u - (0.71 + wander)) / 0.095, 2));
      const rutMask = Math.min(1, rutL + rutR);

      // Raised center berm + churned mud clods & hoof pits
      const clod = tileableFbm(u * 2, v * 3, 14, 4, 41);
      const microGrit = tileableFbm(u * 4, v * 6, 28, 3, 89);
      const puddleNoise = tileableFbm(u * 2, v * 2, 6, 3, 173);
      const wetPuddle = Math.max(0, Math.min(1, (rutMask * 0.68 + puddleNoise * 0.55 - 0.68) * 3.4));

      const hVal = Math.max(
        0,
        Math.min(1, 0.55 - rutMask * 0.34 + (clod - 0.5) * 0.32 + (microGrit - 0.5) * 0.14 - wetPuddle * 0.12)
      );
      height[y * size + x] = hVal;

      // Rich dark wet clay mud in ruts/puddles, warm damp earth on ridges, subtle mossy edge transition
      const wetness = Math.max(wetPuddle, rutMask * 0.62);
      const baseR = 88 * (1 - wetness * 0.42) + (clod - 0.5) * 28;
      const baseG = 62 * (1 - wetness * 0.44) + (clod - 0.5) * 20;
      const baseB = 41 * (1 - wetness * 0.46) + (clod - 0.5) * 14;
      // Subtle muddy-olive tint on center crown between wagon ruts
      const centerRidge = Math.exp(-Math.pow((u - 0.5) / 0.12, 2)) * Math.max(0, clod - 0.45) * 0.45;

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(18, Math.min(255, Math.round(baseR * (1 - centerRidge * 0.25))));
      data[idx + 1] = Math.max(14, Math.min(255, Math.round(baseG + centerRidge * 28)));
      data[idx + 2] = Math.max(10, Math.min(255, Math.round(baseB * (1 - centerRidge * 0.2))));
      data[idx + 3] = Math.round(alphaMask * 255);

      // Wet ruts & puddles are glossy (roughness ~0.22), dry clods are rougher (~0.88)
      const rough = Math.round(Math.max(46, Math.min(235, (0.88 - wetness * 0.64) * 255)));
      rData[idx] = rough;
      rData[idx + 1] = rough;
      rData[idx + 2] = rough;
      rData[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const albedo = finalizeTexture(canvas, 1, 1, true);
  albedo.wrapS = THREE.ClampToEdgeWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  const normal = buildNormalFromHeight(height, size, 6.2, 1, 1);
  normal.wrapS = THREE.ClampToEdgeWrapping;
  normal.wrapT = THREE.RepeatWrapping;
  const roughness = finalizeTexture(rCanvas, 1, 1, false);
  roughness.wrapS = THREE.ClampToEdgeWrapping;
  roughness.wrapT = THREE.RepeatWrapping;

  return { albedo, normal, roughness };
}

/**
 * Radial organic muddy bog / puddle ground decal texture for realistic muddy patches scattered across grassplains!
 */
function createMudPatchTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const dx = (u - 0.5) * 2;
      const dy = (v - 0.5) * 2;
      const r = Math.hypot(dx, dy);
      const n1 = tileableFbm(u, v, 5, 3, 307);
      const n2 = tileableFbm(u, v, 14, 3, 521);
      const mask = Math.max(0, Math.min(1, (0.92 - r + (n1 - 0.5) * 0.42) * 2.4));
      const wetCore = Math.max(0, Math.min(1, (0.58 - r + (n2 - 0.5) * 0.25) * 3.0));

      const tone = 0.62 + n2 * 0.48 - wetCore * 0.26;
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(18, Math.min(255, Math.round(78 * tone)));
      data[idx + 1] = Math.max(13, Math.min(255, Math.round(54 * tone)));
      data[idx + 2] = Math.max(9, Math.min(255, Math.round(34 * tone)));
      data[idx + 3] = Math.round(mask * 238);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = finalizeTexture(canvas, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createPineBarkPbr(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const ridge = tileableFbm(u * 3, v * 0.5, 8, 4, 19);
      const plate = tileableFbm(u, v, 10, 3, 61);
      const hVal = ridge * 0.65 + plate * 0.35;
      height[y * size + x] = hVal;

      // Ponderosa pine reddish-cinnamon bark plates with deep charcoal fissures
      const deep = hVal < 0.38 ? 0.42 : 0.72 + hVal * 0.45;
      const idx = (y * size + x) * 4;
      data[idx] = Math.min(255, Math.round(88 * deep));
      data[idx + 1] = Math.min(255, Math.round(54 * deep));
      data[idx + 2] = Math.min(255, Math.round(36 * deep));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    albedo: finalizeTexture(canvas, 2, 4, true),
    normal: buildNormalFromHeight(height, size, 6.5, 2, 4),
  };
}

function createHorseCoatPbr(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Rich mahogany-bay coat with organic muscle dapple & fine directional sheen hairs
      const dapple = tileableFbm(u, v, 6, 3, 33);
      const hair = tileableFbm(u * 4, v, 16, 3, 77);
      const microHair = tileableNoise(u * 8, v * 2, 32, 101);
      const hVal = hair * 0.6 + microHair * 0.4;
      height[y * size + x] = hVal;

      const bellyDark = Math.pow(v, 1.6) * 0.32;
      const tone = 0.76 + dapple * 0.34 + (hair - 0.5) * 0.14 - bellyDark;

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(24, Math.min(255, Math.round(112 * tone)));
      data[idx + 1] = Math.max(12, Math.min(255, Math.round(52 * tone)));
      data[idx + 2] = Math.max(7, Math.min(255, Math.round(28 * tone)));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    albedo: finalizeTexture(canvas, 1, 1, true),
    normal: buildNormalFromHeight(height, size, 2.2, 1, 1),
  };
}

function createLeatherPbr(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const pebble = tileableFbm(u, v, 18, 3, 14);
      const crease = tileableFbm(u, v, 5, 2, 47);
      const hVal = pebble * 0.55 + crease * 0.45;
      height[y * size + x] = hVal;

      const shade = 0.72 + hVal * 0.42;
      const idx = (y * size + x) * 4;
      data[idx] = Math.min(255, Math.round(86 * shade));
      data[idx + 1] = Math.min(255, Math.round(47 * shade));
      data[idx + 2] = Math.min(255, Math.round(26 * shade));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    albedo: finalizeTexture(canvas, 2, 2, true),
    normal: buildNormalFromHeight(height, size, 4.0, 2, 2),
  };
}

function createNavajoBlanketTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#8b2e21';
  ctx.fillRect(0, 0, 256, 256);

  // Authentic woven geometric frontier saddle blanket stripes & diamonds
  const stripes: [number, number, string][] = [
    [16, 14, '#e0d2b6'],
    [34, 8, '#261e1a'],
    [48, 12, '#c89246'],
    [206, 12, '#c89246'],
    [222, 8, '#261e1a'],
    [234, 14, '#e0d2b6'],
  ];
  for (const [y, h, col] of stripes) {
    ctx.fillStyle = col;
    ctx.fillRect(0, y, 256, h);
  }
  // Center diamond motifs
  for (let i = 0; i < 4; i++) {
    const cx = 32 + i * 64;
    ctx.fillStyle = '#e0d2b6';
    ctx.beginPath();
    ctx.moveTo(cx, 92);
    ctx.lineTo(cx + 22, 128);
    ctx.lineTo(cx, 164);
    ctx.lineTo(cx - 22, 128);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#2d4b52';
    ctx.beginPath();
    ctx.moveTo(cx, 106);
    ctx.lineTo(cx + 12, 128);
    ctx.lineTo(cx, 150);
    ctx.lineTo(cx - 12, 128);
    ctx.closePath();
    ctx.fill();
  }
  // Woven textile grain overlay
  for (let y = 0; y < 256; y += 3) {
    ctx.fillStyle = 'rgba(20, 12, 8, 0.14)';
    ctx.fillRect(0, y, 256, 1);
  }
  return finalizeTexture(canvas, 1, 1, true);
}

function createDusterClothTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#483426';
  ctx.fillRect(0, 0, 256, 256);
  // Heavy waxed canvas weave + trail dust fading toward coat hem
  for (let i = 0; i < 256; i += 3) {
    ctx.fillStyle = i % 6 === 0 ? 'rgba(255,228,196,0.04)' : 'rgba(15,10,6,0.12)';
    ctx.fillRect(i, 0, 1, 256);
    ctx.fillRect(0, i, 256, 1);
  }
  const dustGrad = ctx.createLinearGradient(0, 140, 0, 256);
  dustGrad.addColorStop(0, 'rgba(145, 110, 78, 0)');
  dustGrad.addColorStop(1, 'rgba(145, 110, 78, 0.42)');
  ctx.fillStyle = dustGrad;
  ctx.fillRect(0, 140, 256, 116);
  return finalizeTexture(canvas, 1, 1, true);
}

function createCanvasTentTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#d5c7ae';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 512; i += 4) {
    ctx.fillStyle = 'rgba(98, 80, 58, 0.08)';
    ctx.fillRect(i, 0, 1, 512);
    ctx.fillRect(0, i, 512, 1);
  }
  // Stitched panel seams
  ctx.strokeStyle = 'rgba(72, 56, 40, 0.3)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 4]);
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.stroke();
  ctx.setLineDash([]);

  const g = ctx.createLinearGradient(0, 280, 0, 512);
  g.addColorStop(0, 'rgba(110, 74, 46, 0)');
  g.addColorStop(1, 'rgba(110, 74, 46, 0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 280, 512, 232);
  return finalizeTexture(canvas, 1, 1, true);
}

function createRustIronPbr(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Longitudinal hot-rolled mill-scale streaks + pitted iron oxidation patches
      const streak = tileableFbm(u * 1.5, v * 0.25, 16, 4, 211);
      const rustMask = tileableFbm(u, v, 8, 4, 307);
      const finePit = tileableFbm(u, v, 36, 3, 419);
      const rust = Math.max(0, Math.min(1, (rustMask - 0.36) * 2.15 + (finePit - 0.5) * 0.35));

      // Dark gunmetal forged iron blending into deep umber-orange weathered rail rust
      const baseR = 56 + streak * 26;
      const baseG = 53 + streak * 24;
      const baseB = 51 + streak * 22;

      const rustR = 128 + finePit * 48;
      const rustG = 56 + finePit * 28;
      const rustB = 26 + finePit * 16;

      const r = baseR * (1 - rust) + rustR * rust;
      const g = baseG * (1 - rust) + rustG * rust;
      const b = baseB * (1 - rust) + rustB * rust;

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.max(0, Math.min(255, r));
      img.data[idx + 1] = Math.max(0, Math.min(255, g));
      img.data[idx + 2] = Math.max(0, Math.min(255, b));
      img.data[idx + 3] = 255;

      height[y * size + x] = streak * 0.35 + finePit * 0.45 - rust * 0.22;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    albedo: finalizeTexture(canvas, 2, 2, true),
    normal: buildNormalFromHeight(height, size, 3.2, 2, 2),
  };
}

function createWaterPbr(): { color: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);

  ctx.fillStyle = '#35595e';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Overlapping flowing creek wavelets
      const w1 = Math.sin((u * 10 + v * 4) * Math.PI * 2) * 0.25;
      const w2 = Math.cos((u * 6 - v * 12) * Math.PI * 2) * 0.25;
      const ripple = tileableFbm(u, v, 10, 3, 71);
      height[y * size + x] = 0.5 + w1 * 0.35 + w2 * 0.35 + (ripple - 0.5) * 0.65;
    }
  }

  // Subtle surface foam & shimmer flecks
  for (let i = 0; i < 120; i++) {
    const x = (i * 47) % size;
    const y = (i * 31) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(186, 218, 222, 0.1)' : 'rgba(22, 46, 52, 0.16)';
    ctx.fillRect(x, y, 16 + (i % 18), 2);
  }

  return {
    color: finalizeTexture(canvas, 10, 32, true),
    normal: buildNormalFromHeight(height, size, 3.6, 10, 32),
  };
}

function createSignTexture(title: string, subtitle?: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = '#271b13';
  ctx.fillRect(0, 0, 512, 128);

  for (let i = 0; i < 36; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,220,180,0.045)' : 'rgba(10,6,3,0.2)';
    ctx.fillRect(0, i * 3.6, 512, 2);
  }
  ctx.strokeStyle = '#c89e5d';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.strokeStyle = 'rgba(200, 158, 93, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(16, 16, 480, 96);

  ctx.fillStyle = '#efe3cd';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 40px Georgia, serif';
  ctx.fillText(title, 256, subtitle ? 50 : 66);

  if (subtitle) {
    ctx.fillStyle = '#d4a359';
    ctx.font = '600 19px Georgia, serif';
    ctx.fillText(subtitle, 256, 94);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createStoneMasonryPbr(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const height = new Float32Array(size * size);

  const rows = 8;
  const cols = 4;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = Math.floor(v * rows);
    const rv = (v * rows) % 1;
    const stagger = (row % 2) * 0.5;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const cu = (u * cols + stagger) % 1;
      const col = Math.floor(u * cols + stagger);
      const mortar = rv < 0.08 || rv > 0.92 || cu < 0.05 || cu > 0.95;
      const stoneVar = (((row * 17 + col * 31) % 23) - 11) * 1.6;
      const grain = tileableFbm(u, v, 14, 3, 21);

      const hVal = mortar ? 0.1 : 0.55 + grain * 0.4;
      height[y * size + x] = hVal;

      const base = mortar ? 64 : 112 + stoneVar + (grain - 0.5) * 34;
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(25, Math.min(255, Math.round(base * 1.04)));
      data[idx + 1] = Math.max(22, Math.min(255, Math.round(base * 0.95)));
      data[idx + 2] = Math.max(20, Math.min(255, Math.round(base * 0.85)));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    albedo: finalizeTexture(canvas, 2, 2, true),
    normal: buildNormalFromHeight(height, size, 5.8, 2, 2),
  };
}

function createAdobePbr(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const trowel = tileableFbm(u, v, 8, 4, 44);
      const grit = tileableNoise(u, v, 32, 92);
      const hVal = trowel * 0.72 + grit * 0.28;
      height[y * size + x] = hVal;

      const idx = (y * size + x) * 4;
      const lum = 0.82 + (trowel - 0.5) * 0.22 + (grit - 0.5) * 0.08;
      data[idx] = Math.min(255, Math.round(212 * lum));
      data[idx + 1] = Math.min(255, Math.round(176 * lum));
      data[idx + 2] = Math.min(255, Math.round(138 * lum));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    albedo: finalizeTexture(canvas, 2, 2, true),
    normal: buildNormalFromHeight(height, size, 3.8, 2, 2),
  };
}

function createGravelBallastPbr(): {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const [rCanvas, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);

  // 1. Dusty frontier red-brown compacted earth & fine grit sub-bed
  const baseImg = ctx.createImageData(size, size);
  const roughImg = rCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = tileableFbm(u, v, 14, 4, 521);
      const n2 = tileableFbm(u, v, 44, 3, 613);
      // Center track corridor has subtle locomotive grease/soot darkening; outer edges blend warmer desert dust
      const centerDist = Math.abs(u - 0.5) * 2; // 0 center -> 1 outer shoulder
      const oilTint = Math.exp(-Math.pow(centerDist / 0.38, 2));
      const edgeDust = Math.pow(Math.max(0, (centerDist - 0.62) / 0.38), 1.5);

      const baseR = (74 + n1 * 34 + n2 * 18) * (1 - oilTint * 0.24) + edgeDust * 34;
      const baseG = (65 + n1 * 28 + n2 * 16) * (1 - oilTint * 0.26) + edgeDust * 18;
      const baseB = (57 + n1 * 24 + n2 * 14) * (1 - oilTint * 0.25) + edgeDust * 6;

      const idx = (y * size + x) * 4;
      baseImg.data[idx] = Math.max(0, Math.min(255, baseR));
      baseImg.data[idx + 1] = Math.max(0, Math.min(255, baseG));
      baseImg.data[idx + 2] = Math.max(0, Math.min(255, baseB));
      baseImg.data[idx + 3] = 255;

      const roughVal = Math.max(155, Math.min(250, Math.round((238 - oilTint * 48 + (n2 - 0.5) * 28))));
      roughImg.data[idx] = roughVal;
      roughImg.data[idx + 1] = roughVal;
      roughImg.data[idx + 2] = roughVal;
      roughImg.data[idx + 3] = 255;

      height[y * size + x] = 0.24 + n1 * 0.16 + n2 * 0.1;
    }
  }
  ctx.putImageData(baseImg, 0, 0);
  rCtx.putImageData(roughImg, 0, 0);

  // 2. Scatter thousands of multi-scale angular crushed basalt/granite/limestone ballast stones
  // with wrapped tile boundaries and real heightfield embossing for crisp normal-mapped rock facets!
  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const palettes: [number, number, number][] = [
    [136, 126, 114], // Pale crushed granite
    [108, 98, 88],   // Warm sandstone gravel
    [76, 72, 68],    // Dark crushed basalt
    [156, 144, 129], // Light quartz fleck
    [118, 92, 74],   // Iron-stained redrock gravel
    [58, 54, 52],    // Charcoal traprock
  ];

  const stampStone = (cx: number, cy: number, rad: number, sides: number, pal: [number, number, number], hPeak: number) => {
    const rot = rand() * Math.PI * 2;
    const verts: [number, number][] = [];
    for (let s = 0; s < sides; s++) {
      const a = rot + (s / sides) * Math.PI * 2 + (rand() - 0.5) * 0.35;
      const rr = rad * (0.68 + rand() * 0.42);
      verts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
    const shade = 0.8 + rand() * 0.35;
    const uNorm = ((cx % size) + size) % size / size;
    const centerDist = Math.abs(uNorm - 0.5) * 2;
    const oilDark = 1.0 - Math.exp(-Math.pow(centerDist / 0.35, 2)) * 0.22;
    const r = Math.min(255, Math.round(pal[0] * shade * oilDark));
    const g = Math.min(255, Math.round(pal[1] * shade * oilDark));
    const b = Math.min(255, Math.round(pal[2] * shade * oilDark));

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + rad * 1.4 < 0 || px - rad * 1.4 > size || py + rad * 1.4 < 0 || py - rad * 1.4 > size) continue;

        // Ambient occlusion dark crevice rim
        ctx.fillStyle = 'rgba(22, 18, 15, 0.55)';
        ctx.beginPath();
        ctx.moveTo(px + verts[0][0] * 1.08 + 1.1, py + verts[0][1] * 1.08 + 1.2);
        for (let s = 1; s < sides; s++) {
          ctx.lineTo(px + verts[s][0] * 1.08 + 1.1, py + verts[s][1] * 1.08 + 1.2);
        }
        ctx.closePath();
        ctx.fill();

        // Main angular stone face
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.beginPath();
        ctx.moveTo(px + verts[0][0], py + verts[0][1]);
        for (let s = 1; s < sides; s++) {
          ctx.lineTo(px + verts[s][0], py + verts[s][1]);
        }
        ctx.closePath();
        ctx.fill();

        // Subtle sunlit upper bevel highlight on stone crystal facet
        ctx.fillStyle = `rgba(${Math.min(255, r + 38)},${Math.min(255, g + 36)},${Math.min(255, b + 32)},0.34)`;
        ctx.beginPath();
        ctx.moveTo(px - rad * 0.18, py - rad * 0.18);
        ctx.lineTo(px + verts[0][0] * 0.72, py + verts[0][1] * 0.72);
        ctx.lineTo(px + verts[1][0] * 0.72, py + verts[1][1] * 0.72);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Stamp matching dome into heightfield for razor-sharp per-stone normal lighting!
    const rInt = Math.ceil(rad);
    for (let dy = -rInt; dy <= rInt; dy++) {
      for (let dx = -rInt; dx <= rInt; dx++) {
        const d = Math.hypot(dx, dy) / rad;
        if (d >= 1) continue;
        const hx = ((Math.floor(cx) + dx) % size + size) % size;
        const hy = ((Math.floor(cy) + dy) % size + size) % size;
        const hVal = 0.25 + (1 - d * d) * hPeak;
        const hi = hy * size + hx;
        if (hVal > height[hi]) height[hi] = hVal;
      }
    }
  };

  // Coarse ballast stones + medium crushed aggregate + fine stone chips
  for (let i = 0; i < 1550; i++) {
    stampStone(rand() * size, rand() * size, 4.5 + rand() * 5.2, 5 + (i % 3), palettes[i % palettes.length], 0.65);
  }
  for (let i = 0; i < 2400; i++) {
    stampStone(rand() * size, rand() * size, 2.2 + rand() * 2.8, 4 + (i % 2), palettes[(i * 3) % palettes.length], 0.42);
  }

  return {
    albedo: finalizeTexture(canvas, 1, 120, true),
    normal: buildNormalFromHeight(height, size, 4.6, 1, 120),
    roughness: finalizeTexture(rCanvas, 1, 120, false),
  };
}

function createRailTiePbr(): { albedo: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Longitudinal creosote-soaked oak wood fibers along U (length of crosstie!)
      const fiber = tileableFbm(u * 0.28, v * 3.8, 12, 4, 701);
      const fineGrain = tileableFbm(u * 0.6, v * 9.0, 24, 3, 733);
      const knots = tileableFbm(u, v, 6, 3, 761);

      // Deep weathered drying checks/cracks running along the sleeper length
      const crackSignal = Math.abs(Math.sin((v * 14 + fiber * 1.4) * Math.PI));
      const crack = crackSignal < 0.08 ? 1.0 - crackSignal / 0.08 : 0.0;

      // Iron-oxide rust bleeding around left & right tie-plate seating regions (u ~ 0.24 and u ~ 0.76)
      const plateZone =
        Math.exp(-Math.pow((u - 0.24) / 0.075, 2)) + Math.exp(-Math.pow((u - 0.76) / 0.075, 2));
      const rustBleed = Math.min(1, plateZone * (0.45 + knots * 0.55));

      // Sun-bleached creosote oak: dark tarry recesses + warm silver-umber raised fibers
      const grainTone = 0.55 + fiber * 0.45 + (fineGrain - 0.5) * 0.22;
      let r = 64 * grainTone + rustBleed * 42;
      let g = 46 * grainTone + rustBleed * 16;
      let b = 34 * grainTone + rustBleed * 4;

      // Darken drying splits
      r *= 1.0 - crack * 0.68;
      g *= 1.0 - crack * 0.68;
      b *= 1.0 - crack * 0.68;

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.max(0, Math.min(255, r));
      img.data[idx + 1] = Math.max(0, Math.min(255, g));
      img.data[idx + 2] = Math.max(0, Math.min(255, b));
      img.data[idx + 3] = 255;

      height[y * size + x] = fiber * 0.55 + fineGrain * 0.35 - crack * 0.65;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    albedo: finalizeTexture(canvas, 1, 1, true),
    normal: buildNormalFromHeight(height, size, 4.4, 1, 1),
  };
}

function createBarberPoleTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);
  ctx.fillStyle = '#f3ece2';
  ctx.fillRect(0, 0, 128, 256);
  ctx.lineWidth = 22;
  for (let i = -4; i < 10; i++) {
    ctx.strokeStyle = i % 2 === 0 ? '#b83227' : '#254a84';
    ctx.beginPath();
    ctx.moveTo(-20, i * 64);
    ctx.lineTo(148, i * 64 + 128);
    ctx.stroke();
  }
  return finalizeTexture(canvas, 1, 2, true);
}

function createPineLeafAlphaTexture(): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  // Central woody pine trunk/bough spine + radiating lateral twigs
  const drawBranch = (x0: number, y0: number, x1: number, y1: number, width: number, depth: number) => {
    ctx.strokeStyle = depth === 0 ? '#4d3320' : '#3d291a';
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Draw individual radiating pine needle fans along the branch leaving real see-through sky gaps!
    const steps = depth === 0 ? 18 : 12;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const baseAng = Math.atan2(dy, dx);
    for (let i = 2; i <= steps; i++) {
      const t = i / steps;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      const needleLen = (1 - t * 0.48) * (depth === 0 ? 48 : 34);
      for (const side of [-1, 1]) {
        for (let n = 0; n < 5; n++) {
          const spread = side * (0.42 + n * 0.17);
          const ang = baseAng + spread;
          const nx = px + Math.cos(ang) * needleLen * (0.72 + (n % 3) * 0.14);
          const ny = py + Math.sin(ang) * needleLen * (0.72 + (n % 3) * 0.14);
          ctx.strokeStyle =
            (i + n) % 3 === 0
              ? '#1e381e'
              : (i + n) % 3 === 1
              ? '#2c4c26'
              : '#3b6130';
          ctx.lineWidth = depth === 0 ? 4.2 : 3.2;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(nx, ny);
          ctx.stroke();
        }
      }
    }
  };

  // Sculpted asymmetric Ponderosa pine silhouette with genuine transparent gaps between boughs!
  drawBranch(256, 495, 256, 36, 12, 0);
  const boughs: [number, number, number, number][] = [
    [256, 430, 62, 465],
    [256, 425, 450, 460],
    [256, 360, 82, 392],
    [256, 355, 432, 388],
    [256, 290, 108, 318],
    [256, 286, 406, 314],
    [256, 224, 134, 246],
    [256, 220, 380, 242],
    [256, 162, 162, 178],
    [256, 158, 350, 175],
    [256, 106, 194, 118],
    [256, 104, 318, 116],
  ];
  for (const [x0, y0, x1, y1] of boughs) {
    drawBranch(x0, y0, x1, y1, 6, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createBushLeafAlphaTexture(): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  // Branching woody sagebrush stems radiating from base
  const stems = 11;
  for (let s = 0; s < stems; s++) {
    const frac = s / (stems - 1) - 0.5;
    const endX = 256 + frac * 390 + Math.sin(s * 2.1) * 24;
    const endY = 95 + Math.abs(frac) * 195 + Math.cos(s * 1.7) * 28;
    const ctrlX = 256 + frac * 170;
    const ctrlY = 350;

    ctx.strokeStyle = '#574432';
    ctx.lineWidth = 7 - Math.abs(frac) * 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(256, 488);
    ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
    ctx.stroke();

    // Cluster delicate overlapping sagebrush & desert scrub leaves along each stem with see-through gaps!
    for (let k = 2; k <= 14; k++) {
      const t = k / 14;
      const inv = 1 - t;
      const lx = inv * inv * 256 + 2 * inv * t * ctrlX + t * t * endX;
      const ly = inv * inv * 488 + 2 * inv * t * ctrlY + t * t * endY;

      for (let j = 0; j < 4; j++) {
        const ang = (s * 1.3 + k * 0.9 + j * 1.55) % (Math.PI * 2);
        const rx = 14 + ((k * 5 + j * 3) % 10);
        const ry = 6 + ((k * 3 + j) % 5);
        ctx.save();
        ctx.translate(lx + Math.cos(ang) * 15, ly + Math.sin(ang) * 15);
        ctx.rotate(ang);
        ctx.fillStyle =
          (s + k + j) % 4 === 0
            ? '#526341'
            : (s + k + j) % 4 === 1
            ? '#6c7c54'
            : (s + k + j) % 4 === 2
            ? '#84916a'
            : '#465738';
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Occasional warm golden desert wildflower accent
      if (k > 9 && (s + k) % 5 === 0) {
        ctx.fillStyle = '#d9b45b';
        ctx.beginPath();
        ctx.arc(lx, ly - 8, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads `Assets/World/LOD Tree.png` (or embedded standalone data URI) and downscales cleanly
 * onto a power-of-two friendly CanvasTexture whose resolution adapts to Graphics Preset!
 */
function createLodTreeBillboardTexture(): {
  texture: THREE.CanvasTexture;
  setResolutionPreset: (preset: LodQuality) => void;
  ready: Promise<void>;
} {
  const [canvas, ctx] = makeCanvas(256, 342);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Instant matching pine fallback while LOD Tree.png decodes asynchronously
  const drawFallback = () => {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#5a3a22';
    ctx.fillRect(w * 0.44, h * 0.82, w * 0.12, h * 0.16);
    const tiers: [number, number, number, string][] = [
      [0.84, 0.56, 0.42, '#1f361d'],
      [0.64, 0.36, 0.34, '#253f22'],
      [0.44, 0.18, 0.26, '#2a4626'],
      [0.26, 0.04, 0.17, '#30502a'],
    ];
    for (const [yBot, yTop, halfW, col] of tiers) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, h * yTop);
      ctx.lineTo(w * (0.5 - halfW), h * yBot);
      ctx.lineTo(w * (0.5 + halfW), h * yBot);
      ctx.closePath();
      ctx.fill();
    }
  };
  drawFallback();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  let loadedImg: HTMLImageElement | null = null;
  let activePreset: LodQuality = 'high';

  const redrawFromImage = () => {
    if (!loadedImg) return;
    const targetW = activePreset === 'low' ? 160 : activePreset === 'medium' ? 256 : activePreset === 'high' ? 384 : 512;
    const targetH = Math.round(targetW * (4 / 3));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = activePreset === 'low' ? 'low' : 'high';
    ctx.drawImage(loadedImg, 0, 0, targetW, targetH);
    texture.needsUpdate = true;
  };

  let resolveReady!: () => void;
  const ready = new Promise<void>((res) => {
    resolveReady = res;
  });

  if (typeof Image !== 'undefined') {
    const img = new Image();
    const standaloneDataUrl = (window as unknown as { __RED_MESA_LOD_TREE_DATA_URL__?: string })
      .__RED_MESA_LOD_TREE_DATA_URL__;
    img.onload = () => {
      loadedImg = img;
      redrawFromImage();
      resolveReady();
    };
    img.onerror = () => {
      resolveReady();
    };
    img.src = standaloneDataUrl || './Assets/World/LOD%20Tree.png';
    window.setTimeout(() => resolveReady(), 2500);
  } else {
    resolveReady();
  }

  return {
    texture,
    setResolutionPreset: (preset: LodQuality) => {
      if (activePreset === preset) return;
      activePreset = preset;
      if (loadedImg) redrawFromImage();
    },
    ready,
  };
}

/**
 * Loads `Assets/World/grass.png` (or embedded standalone data URI) onto an alpha-transparent CanvasTexture
 * with crisp mipmaps & preset-adaptive resolution for lush frontier meadow/forest grass!
 */
function createGrassBillboardTexture(): {
  texture: THREE.CanvasTexture;
  setResolutionPreset: (preset: LodQuality) => void;
  ready: Promise<void>;
} {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  // Instant organic grass-blade fallback while grass.png decodes asynchronously
  for (let i = 0; i < 28; i++) {
    const baseX = 32 + (i / 27) * 192;
    const tipX = baseX + Math.sin(i * 1.9) * 34;
    const tipY = 26 + ((i * 37) % 90);
    ctx.strokeStyle = i % 3 === 0 ? '#5c6e38' : i % 3 === 1 ? '#788848' : '#4a5a2e';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX, 252);
    ctx.quadraticCurveTo((baseX + tipX) * 0.5, 165, tipX, tipY);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  let loadedImg: HTMLImageElement | null = null;
  let activePreset: LodQuality = 'high';

  const redrawFromImage = () => {
    if (!loadedImg) return;
    const targetSz = activePreset === 'low' ? 128 : activePreset === 'medium' ? 256 : activePreset === 'high' ? 384 : 512;
    if (canvas.width !== targetSz || canvas.height !== targetSz) {
      canvas.width = targetSz;
      canvas.height = targetSz;
    }
    ctx.clearRect(0, 0, targetSz, targetSz);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = activePreset === 'low' ? 'low' : 'high';
    ctx.drawImage(loadedImg, 0, 0, targetSz, targetSz);
    texture.needsUpdate = true;
  };

  let resolveReady!: () => void;
  const ready = new Promise<void>((res) => {
    resolveReady = res;
  });

  if (typeof Image !== 'undefined') {
    const img = new Image();
    const standaloneDataUrl = (window as unknown as { __RED_MESA_GRASS_DATA_URL__?: string })
      .__RED_MESA_GRASS_DATA_URL__;
    img.onload = () => {
      loadedImg = img;
      redrawFromImage();
      resolveReady();
    };
    img.onerror = () => {
      resolveReady();
    };
    img.src = standaloneDataUrl || './Assets/World/grass.png';
    window.setTimeout(() => resolveReady(), 2500);
  } else {
    resolveReady();
  }

  return {
    texture,
    setResolutionPreset: (preset: LodQuality) => {
      if (activePreset === preset) return;
      activePreset = preset;
      if (loadedImg) redrawFromImage();
    },
    ready,
  };
}

export function createProceduralTextures(): ProceduralTextureSet {
  const woodMain = createWoodPbr([116, 80, 54], false);
  const woodDarkPbr = createWoodPbr([66, 45, 31], true);
  const mahoganyPbr = createWoodPbr([94, 42, 26], true);
  const floorPbr = createWoodPbr([86, 58, 38], false);
  const sandstonePbr = createSandstonePbr();
  const terrainPbr = createTerrainDetailPbr();
  const pineBarkPbr = createPineBarkPbr();
  const horsePbr = createHorseCoatPbr();
  const leatherPbr = createLeatherPbr();
  const stoneMasonryPbr = createStoneMasonryPbr();
  const adobePbr = createAdobePbr();
  const gravelPbr = createGravelBallastPbr();
  const railTiePbr = createRailTiePbr();
  const mudRoadPbr = createMudRoadPbr();
  const mudPatch = createMudPatchTexture();
  const navajoBlanket = createNavajoBlanketTexture();
  const dusterCloth = createDusterClothTexture();
  const canvasTent = createCanvasTentTexture();
  const rustIronPbr = createRustIronPbr();
  const waterPbr = createWaterPbr();

  const signSaloon = createSignTexture('RED MESA SALOON', 'EST. 1884 · WHISKEY & FARO');
  const signSheriff = createSignTexture('SHERIFF', 'TERRITORY MARSHAL OFFICE');
  const signStore = createSignTexture('GENERAL STORE', 'PROVISIONS & TACK');
  const signDepot = createSignTexture('IRONWOOD DEPOT', 'WESTERN PACIFIC RAIL');
  const signInn = createSignTexture('DUSTY TRAILS INN', 'ROOMS · BATH · HOT SUPPER');
  const signCopperTavern = createSignTexture('COPPERHEAD TAVERN', 'COLD ALE & MINER SPIRITS');
  const signSilverCantina = createSignTexture('SILVER SPUR INN', 'CANTINA · LODGING · STABLES');
  const signAssay = createSignTexture('ASSAY OFFICE', 'ORE WEIGHING & BULLION');
  const signBarber = createSignTexture('HAIR SALOON', 'SHAVE · TRIM · TONIC');
  const signBank = createSignTexture('TERRITORY BANK', 'GOLD & CATTLE EXCHANGE');
  const signGunsmith = createSignTexture('GUNSMITH', 'REVOLVERS · RIFLES · AMMO');
  const signBlacksmith = createSignTexture('BLACKSMITH', 'SHOEING & IRONWORKS');
  const barberPole = createBarberPoleTexture();
  const pineLeafAlpha = createPineLeafAlphaTexture();
  const bushLeafAlpha = createBushLeafAlphaTexture();
  const lodTreeHandle = createLodTreeBillboardTexture();
  const lodTreeBillboard = lodTreeHandle.texture;
  const grassHandle = createGrassBillboardTexture();
  const grassBillboard = grassHandle.texture;

  const all = [
    woodMain.albedo,
    woodMain.normal,
    woodDarkPbr.albedo,
    woodDarkPbr.normal,
    mahoganyPbr.albedo,
    mahoganyPbr.normal,
    floorPbr.albedo,
    floorPbr.normal,
    sandstonePbr.albedo,
    sandstonePbr.normal,
    terrainPbr.albedo,
    terrainPbr.normal,
    pineBarkPbr.albedo,
    pineBarkPbr.normal,
    horsePbr.albedo,
    horsePbr.normal,
    leatherPbr.albedo,
    leatherPbr.normal,
    stoneMasonryPbr.albedo,
    stoneMasonryPbr.normal,
    adobePbr.albedo,
    adobePbr.normal,
    gravelPbr.albedo,
    gravelPbr.normal,
    gravelPbr.roughness,
    railTiePbr.albedo,
    railTiePbr.normal,
    mudRoadPbr.albedo,
    mudRoadPbr.normal,
    mudRoadPbr.roughness,
    mudPatch,
    navajoBlanket,
    dusterCloth,
    canvasTent,
    rustIronPbr.albedo,
    rustIronPbr.normal,
    waterPbr.color,
    waterPbr.normal,
    signSaloon,
    signSheriff,
    signStore,
    signDepot,
    signInn,
    signCopperTavern,
    signSilverCantina,
    signAssay,
    signBarber,
    signBank,
    signGunsmith,
    signBlacksmith,
    barberPole,
    pineLeafAlpha,
    bushLeafAlpha,
    lodTreeBillboard,
    grassBillboard,
  ];

  const applyQualityPreset = (preset: LodQuality, maxGpuAnisotropy: number) => {
    const targetAniso = Math.min(
      Math.max(1, maxGpuAnisotropy),
      preset === 'low' ? 1 : preset === 'medium' ? 2 : preset === 'high' ? 4 : 8
    );
    const minFilter: THREE.MinificationTextureFilter =
      preset === 'low' || preset === 'medium'
        ? THREE.LinearMipmapNearestFilter
        : THREE.LinearMipmapLinearFilter;

    for (let i = 0; i < all.length; i++) {
      const t = all[i];
      let changed = false;
      if (t.anisotropy !== targetAniso) {
        t.anisotropy = targetAniso;
        changed = true;
      }
      if (t.minFilter !== minFilter) {
        t.minFilter = minFilter;
        changed = true;
      }
      if (changed) t.needsUpdate = true;
    }
    lodTreeHandle.setResolutionPreset(preset);
    grassHandle.setResolutionPreset(preset);
  };

  return {
    woodPlank: woodMain.albedo,
    woodPlankNormal: woodMain.normal,
    woodDark: woodDarkPbr.albedo,
    sandstone: sandstonePbr.albedo,
    sandstoneNormal: sandstonePbr.normal,
    terrainDetail: terrainPbr.albedo,
    terrainNormal: terrainPbr.normal,
    pineBark: pineBarkPbr.albedo,
    pineBarkNormal: pineBarkPbr.normal,
    canvasTent,
    horseCoat: horsePbr.albedo,
    horseCoatNormal: horsePbr.normal,
    saddleLeather: leatherPbr.albedo,
    saddleLeatherNormal: leatherPbr.normal,
    navajoBlanket,
    dusterCloth,
    rustIron: rustIronPbr.albedo,
    rustIronNormal: rustIronPbr.normal,
    waterColor: waterPbr.color,
    waterNormal: waterPbr.normal,
    signSaloon,
    signSheriff,
    signStore,
    signDepot,
    signInn,
    signCopperTavern,
    signSilverCantina,
    signAssay,
    signBarber,
    signBank,
    signGunsmith,
    signBlacksmith,
    barberPole,
    stoneMasonry: stoneMasonryPbr.albedo,
    stoneMasonryNormal: stoneMasonryPbr.normal,
    adobePlaster: adobePbr.albedo,
    adobePlasterNormal: adobePbr.normal,
    mahoganyWood: mahoganyPbr.albedo,
    interiorFloor: floorPbr.albedo,
    gravelBallast: gravelPbr.albedo,
    gravelBallastNormal: gravelPbr.normal,
    gravelBallastRoughness: gravelPbr.roughness,
    railTie: railTiePbr.albedo,
    railTieNormal: railTiePbr.normal,
    mudRoad: mudRoadPbr.albedo,
    mudRoadNormal: mudRoadPbr.normal,
    mudRoadRoughness: mudRoadPbr.roughness,
    mudPatch,
    pineLeafAlpha,
    bushLeafAlpha,
    lodTreeBillboard,
    grassBillboard,
    applyQualityPreset,
    waitForExternalImages: () => Promise.all([lodTreeHandle.ready, grassHandle.ready]).then(() => undefined),
    dispose: () => {
      for (const t of all) t.dispose();
    },
  };
}
