import * as THREE from 'three';
import {
  buildHighPolySpokedWheel,
  createCurvedCactusArm,
  createFlaredPineTrunk,
  createFlutedMesaButte,
  createLatheProfile,
  createPinchedStetsonHat,
  createRibbedCactusStem,
  createSculptedBoulder,
  createSculptedHumanHead,
  createSculptedTorso,
} from './highPolySculpt';
import {
  buildWalkableInteriorBuilding,
  type CardTableSpot,
  type IndoorZone,
} from './interiors';
import {
  BehindCameraCuller,
  PooledPointLightRig,
  applyDistanceTextureLod,
  createDistanceTextureLodUniforms,
  createLodTreeBillboardMaterial,
  freezeStaticHierarchy,
  mergeStaticGroupByMaterial,
  updateDistanceTextureLodUniforms,
  type CullCategory,
  type VirtualPointLight,
} from './perfUtils';
import {
  ColliderRegistry,
  REGION_SHIFT,
  RIVER_BRIDGES,
  SOUTH_TRAIL_POINTS,
  SPUR_TRAIL_POINTS,
  TOWN_PATH_POLYLINES,
  TRAIL_POINTS,
  WATER_LEVEL,
  WORLD_SIZE,
  bridgeDeckHeightAt,
  computeTerrainColor,
  creekDistanceAt,
  fbm2D,
  forestFactorAt,
  groundHeightAt,
  mudPatchAt,
  renderedTerrainHeightAt,
  setTerrainMeshHeightProvider,
  terrainHeightAt,
  trailDistanceAt,
} from './terrain';
import type { ProceduralTextureSet } from './textures';
import { FrontierRailway } from './train';
import {
  computeAdaptiveTreeLodDistance,
  computeTerrainDrawDistance,
  type DesignatedShopKind,
  type LodQuality,
  type ShadowQuality,
  type TimeOfDay,
  type WeatherType,
} from './types';
import { FrontierWeather } from './weather';

export interface HitchPoint {
  x: number;
  z: number;
  label: string;
}

export interface FrontierRelic {
  id: string;
  name: string;
  regionHint: string;
  x: number;
  z: number;
  mesh: THREE.Group;
  collected: boolean;
}

export interface DesignatedShopInfo {
  id: string;
  town: string;
  shopKind: DesignatedShopKind;
  shopName: string;
  x: number;
  z: number;
  doorX: number;
  doorZ: number;
}

export interface FrontierWorld {
  group: THREE.Group;
  colliders: ColliderRegistry;
  hitchPoints: HitchPoint[];
  indoorZones: IndoorZone[];
  designatedShops: DesignatedShopInfo[];
  cardTables: CardTableSpot[];
  relics: FrontierRelic[];
  railway: FrontierRailway;
  weatherSystem: FrontierWeather;
  campfireLight: THREE.PointLight;
  campfirePos: THREE.Vector3;
  campfireFlame: THREE.Mesh;
  skyDome: THREE.Mesh;
  sunDisc: THREE.Mesh;
  moonDisc: THREE.Mesh;
  sunLight: THREE.DirectionalLight;
  bounceLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  ambientLight: THREE.AmbientLight;
  waterMesh: THREE.Mesh;
  addWaterRipple: (x: number, z: number, strength?: number) => void;
  setFogScale: (drawDistanceMeters: number, photoFogOverride?: number) => void;
  setUltraFoliage: (enabled: boolean) => void;
  setGrassDensity: (percent: number) => void;
  prepopulateGrassAround: (pos: THREE.Vector3) => void;
  setLodQuality: (lodQuality: LodQuality, customModelLodDist?: number) => void;
  setEffectsQuality: (quality: LodQuality) => void;
  snapWeather: (weather: WeatherType) => void;
  setCloudsVisible: (visible: boolean) => void;
  applyShadowBudget: (shadowQuality: ShadowQuality) => void;
  raycastSolidOcclusion: (from: THREE.Vector3, to: THREE.Vector3) => THREE.Vector3 | null;
  setMissionBeacon: (pos: { x: number; z: number } | null) => void;
  showAllForWarmup: () => void;
  applyCameraCulling: (
    camera: THREE.PerspectiveCamera,
    cameraPos: THREE.Vector3,
    enabled: boolean,
    objectDrawDist: number,
    photoFullWorld?: boolean
  ) => void;
  isSphereInView: (
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    maxDist?: number,
    nearGuard?: number
  ) => boolean;
  update: (
    dt: number,
    elapsed: number,
    dayTimeHours: number,
    weather: WeatherType,
    targetPos: THREE.Vector3,
    cameraPos: THREE.Vector3
  ) => { thunderClap: boolean; wetness: number };
  setMapCaptureMode: (capturing: boolean) => void;
  dispose: () => void;
}

interface SkyKeyframe {
  hour: number;
  skyTop: THREE.Color;
  skyMid: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  bounceColor: THREE.Color;
  bounceIntensity: number;
  lanternIntensity: number;
  nightFactor: number;
  envIntensity: number;
}

// Crisp, natural Western BLUE sky keyframes with dense dawn/dusk horizon anchors for silky-smooth 24h transitions!
const SKY_KEYFRAMES: SkyKeyframe[] = [
  {
    hour: 0, // Midnight — genuinely dark atmospheric frontier night with crisp silver moonlight & warm towns
    skyTop: new THREE.Color('#03060f'),
    skyMid: new THREE.Color('#060d1e'),
    skyHorizon: new THREE.Color('#0c1528'),
    fogColor: new THREE.Color('#050812'),
    fogDensity: 0.00148,
    sunColor: new THREE.Color('#7aa4d6'),
    sunIntensity: 0.30,
    hemiSky: new THREE.Color('#1a2b48'),
    hemiGround: new THREE.Color('#070910'),
    hemiIntensity: 0.15,
    bounceColor: new THREE.Color('#132038'),
    bounceIntensity: 0.06,
    lanternIntensity: 4.8,
    nightFactor: 1.0,
    envIntensity: 0.17,
  },
  {
    hour: 4.5, // Pre-Dawn — deep midnight indigo softening slightly toward cool twilight
    skyTop: new THREE.Color('#050b1c'),
    skyMid: new THREE.Color('#10203e'),
    skyHorizon: new THREE.Color('#283654'),
    fogColor: new THREE.Color('#101729'),
    fogDensity: 0.00142,
    sunColor: new THREE.Color('#8eb0d8'),
    sunIntensity: 0.36,
    hemiSky: new THREE.Color('#2b4168'),
    hemiGround: new THREE.Color('#11131b'),
    hemiIntensity: 0.24,
    bounceColor: new THREE.Color('#243554'),
    bounceIntensity: 0.10,
    lanternIntensity: 4.1,
    nightFactor: 0.82,
    envIntensity: 0.19,
  },
  {
    hour: 6.0, // Sunrise Horizon Crossover — gentle pastel rose-amber glow while shadows cross at 0 intensity!
    skyTop: new THREE.Color('#183c75'),
    skyMid: new THREE.Color('#5384ba'),
    skyHorizon: new THREE.Color('#e2bfa0'),
    fogColor: new THREE.Color('#bdaea8'),
    fogDensity: 0.00128,
    sunColor: new THREE.Color('#ffcfa0'),
    sunIntensity: 1.65,
    hemiSky: new THREE.Color('#87add8'),
    hemiGround: new THREE.Color('#4e3c2e'),
    hemiIntensity: 0.82,
    bounceColor: new THREE.Color('#c29874'),
    bounceIntensity: 0.36,
    lanternIntensity: 1.35,
    nightFactor: 0.18,
    envIntensity: 0.31,
  },
  {
    hour: 8.5, // Crisp Morning — deep blue sky & sparkling sun
    skyTop: new THREE.Color('#154c96'),
    skyMid: new THREE.Color('#4d93db'),
    skyHorizon: new THREE.Color('#c4e0f6'),
    fogColor: new THREE.Color('#bad3e7'),
    fogDensity: 0.00095,
    sunColor: new THREE.Color('#fff4de'),
    sunIntensity: 2.9,
    hemiSky: new THREE.Color('#9ec6eb'),
    hemiGround: new THREE.Color('#6b533e'),
    hemiIntensity: 1.05,
    bounceColor: new THREE.Color('#d9b089'),
    bounceIntensity: 0.55,
    lanternIntensity: 0.15,
    nightFactor: 0.0,
    envIntensity: 0.42,
  },
  {
    hour: 13.0, // High Noon — vibrant azure Western sky
    skyTop: new THREE.Color('#114994'),
    skyMid: new THREE.Color('#4a95e0'),
    skyHorizon: new THREE.Color('#cce4f7'),
    fogColor: new THREE.Color('#c4d8e8'),
    fogDensity: 0.00088,
    sunColor: new THREE.Color('#fff8eb'),
    sunIntensity: 3.25,
    hemiSky: new THREE.Color('#add2f2'),
    hemiGround: new THREE.Color('#755b44'),
    hemiIntensity: 1.15,
    bounceColor: new THREE.Color('#e0ba94'),
    bounceIntensity: 0.65,
    lanternIntensity: 0.05,
    nightFactor: 0.0,
    envIntensity: 0.46,
  },
  {
    hour: 17.0, // Late Afternoon / Golden Hour — crisp cobalt zenith with warm sunlit amber horizon
    skyTop: new THREE.Color('#1b4b8c'),
    skyMid: new THREE.Color('#5a8ec4'),
    skyHorizon: new THREE.Color('#e8cfa8'),
    fogColor: new THREE.Color('#cebfa9'),
    fogDensity: 0.00108,
    sunColor: new THREE.Color('#ffd69a'),
    sunIntensity: 2.75,
    hemiSky: new THREE.Color('#98b7d8'),
    hemiGround: new THREE.Color('#614531'),
    hemiIntensity: 0.94,
    bounceColor: new THREE.Color('#daa26e'),
    bounceIntensity: 0.52,
    lanternIntensity: 1.2,
    nightFactor: 0.04,
    envIntensity: 0.37,
  },
  {
    hour: 18.2, // Sunset Horizon Crossover — soft twilight violet & warm amber dusk
    skyTop: new THREE.Color('#143166'),
    skyMid: new THREE.Color('#41699e'),
    skyHorizon: new THREE.Color('#cc9f84'),
    fogColor: new THREE.Color('#8e858c'),
    fogDensity: 0.00126,
    sunColor: new THREE.Color('#ffb884'),
    sunIntensity: 1.45,
    hemiSky: new THREE.Color('#708bb5'),
    hemiGround: new THREE.Color('#3f3028'),
    hemiIntensity: 0.74,
    bounceColor: new THREE.Color('#9e7c66'),
    bounceIntensity: 0.34,
    lanternIntensity: 2.25,
    nightFactor: 0.34,
    envIntensity: 0.27,
  },
  {
    hour: 19.8, // Deep Dusk / Blue Hour — dropping rapidly into dark atmospheric night
    skyTop: new THREE.Color('#050c1e'),
    skyMid: new THREE.Color('#112242'),
    skyHorizon: new THREE.Color('#2c354f'),
    fogColor: new THREE.Color('#111829'),
    fogDensity: 0.00144,
    sunColor: new THREE.Color('#86a9d6'),
    sunIntensity: 0.36,
    hemiSky: new THREE.Color('#283d63'),
    hemiGround: new THREE.Color('#101119'),
    hemiIntensity: 0.23,
    bounceColor: new THREE.Color('#21304d'),
    bounceIntensity: 0.09,
    lanternIntensity: 4.2,
    nightFactor: 0.84,
    envIntensity: 0.19,
  },
  {
    hour: 21.5, // Early Night — deep dark indigo frontier night
    skyTop: new THREE.Color('#040714'),
    skyMid: new THREE.Color('#081024'),
    skyHorizon: new THREE.Color('#0f1a31'),
    fogColor: new THREE.Color('#060a16'),
    fogDensity: 0.00148,
    sunColor: new THREE.Color('#7da6d8'),
    sunIntensity: 0.32,
    hemiSky: new THREE.Color('#1d2f4f'),
    hemiGround: new THREE.Color('#080a12'),
    hemiIntensity: 0.16,
    bounceColor: new THREE.Color('#16233d'),
    bounceIntensity: 0.07,
    lanternIntensity: 4.65,
    nightFactor: 0.97,
    envIntensity: 0.18,
  },
  {
    hour: 24.0, // Midnight wrap (identical to hour 0!)
    skyTop: new THREE.Color('#03060f'),
    skyMid: new THREE.Color('#060d1e'),
    skyHorizon: new THREE.Color('#0c1528'),
    fogColor: new THREE.Color('#050812'),
    fogDensity: 0.00148,
    sunColor: new THREE.Color('#7aa4d6'),
    sunIntensity: 0.30,
    hemiSky: new THREE.Color('#1a2b48'),
    hemiGround: new THREE.Color('#070910'),
    hemiIntensity: 0.15,
    bounceColor: new THREE.Color('#132038'),
    bounceIntensity: 0.06,
    lanternIntensity: 4.8,
    nightFactor: 1.0,
    envIntensity: 0.17,
  },
];

export function presetToHour(tod: TimeOfDay): number {
  if (tod === 'dawn') return 6.2;
  if (tod === 'noon') return 13.0;
  if (tod === 'golden') return 17.4;
  return 21.8; // twilight / moonlit night
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: {
    uTop: { value: THREE.Color };
    uMid: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uNightFactor: { value: number };
  };
} {
  const uniforms = {
    uTop: { value: SKY_KEYFRAMES[2].skyTop.clone() },
    uMid: { value: SKY_KEYFRAMES[2].skyMid.clone() },
    uHorizon: { value: SKY_KEYFRAMES[2].skyHorizon.clone() },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() },
    uSunColor: { value: new THREE.Color('#fff4d8') },
    uNightFactor: { value: 0.0 },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms,
    vertexShader: `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uNightFactor;
      varying vec3 vLocalPos;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      void main() {
        vec3 dir = normalize(vLocalPos);
        float h = clamp(dir.y, 0.0, 1.0);

        // Crisp atmospheric Rayleigh blue sky gradient
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
        col = mix(col, uTop, smoothstep(0.20, 0.76, h));

        // Subtle Mie solar atmospheric scattering glow around the live sun
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float halo = sunDot > 0.0001 ? (pow(sunDot, 10.0) * 0.28 + pow(sunDot, 96.0) * 0.55) : 0.0;
        col += uSunColor * halo * (1.0 - uNightFactor * 0.85);

        // Crisp procedural night starfield gleaming across dark frontier midnight sky
        if (uNightFactor > 0.05 && dir.y > 0.04) {
          vec3 grid = floor(dir * 260.0);
          float s = hash31(grid);
          if (s > 0.9960) {
            float bright = (s - 0.9960) / 0.0040;
            col += vec3(0.90, 0.95, 1.0) * bright * 1.18 * uNightFactor * smoothstep(0.04, 0.22, dir.y);
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(7400, 32, 20), mat);
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

interface TerrainChunk {
  mesh: THREE.Mesh;
  lod0: THREE.BufferGeometry;
  lod1: THREE.BufferGeometry;
  lod2: THREE.BufferGeometry;
  currentLod: 0 | 1 | 2;
  ix0: number;
  iz0: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
  cx: number;
  cy: number;
  cz: number;
  radius: number;
}

interface TerrainLodSpec {
  quads: number;
  vertsPerSide: number;
  sampleOffsets: Uint8Array;
  gridVertCount: number;
  totalVertCount: number;
  skirtDrop: number;
  idxTemplate: Uint16Array;
}

interface TownSlodPartSpec {
  dx: number;
  dy: number;
  dz: number;
  w: number;
  h: number;
  d: number;
  wallHex: number;
  roofHex?: number;
  gable?: boolean;
  ridgeH?: number;
}

interface TownSlod {
  name: string;
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  slodMesh: THREE.Mesh;
  detailObjects: THREE.Object3D[];
}

function buildTerrainMesh(textures: ProceduralTextureSet): {
  terrainGroup: THREE.Group;
  terrainMat: THREE.MeshStandardMaterial;
  chunks: TerrainChunk[];
  gridHeights: Float32Array;
  segs: number;
  stride: number;
  step: number;
  halfWorld: number;
  syncTerrainChunks: () => void;
} {
  // 8x8 spatial grid of 64 seamless Distant-Horizons 3-LOD terrain chunks (550m x 550m each)
  // backed by ONE shared 321x321 grid with identical shared-grid border normals & anti-crack skirts!
  const segs = 320;
  const stride = segs + 1;
  const totalVerts = stride * stride;
  const halfWorld = WORLD_SIZE * 0.5;
  const step = WORLD_SIZE / segs;

  const gridHeights = new Float32Array(totalVerts);
  const gridColors = new Float32Array(totalVerts * 3);
  const gridNormals = new Float32Array(totalVerts * 3);
  const tmp = new THREE.Color();

  for (let iz = 0; iz <= segs; iz++) {
    const z = -halfWorld + iz * step;
    for (let ix = 0; ix <= segs; ix++) {
      const x = -halfWorld + ix * step;
      const idx = iz * stride + ix;
      const h = terrainHeightAt(x, z);
      gridHeights[idx] = h;

      // Estimate local slope for cliff striations
      const hX = terrainHeightAt(x + 3.5, z);
      const hZ = terrainHeightAt(x, z + 3.5);
      const slope = Math.hypot(hX - h, hZ - h) / 3.5;

      computeTerrainColor(x, z, h, slope, tmp);
      gridColors[idx * 3] = tmp.r;
      gridColors[idx * 3 + 1] = tmp.g;
      gridColors[idx * 3 + 2] = tmp.b;
    }
  }

  // Gentle 1-pass Laplacian height smoothing eliminates choppy single-vertex creases/glitches
  // while preserving crisp Redrock Mesa cliffs & flat town plateaus!
  const smoothedH = new Float32Array(gridHeights);
  for (let iz = 1; iz < segs; iz++) {
    for (let ix = 1; ix < segs; ix++) {
      const idx = iz * stride + ix;
      const c = gridHeights[idx];
      const avg4 =
        (gridHeights[idx - 1] +
          gridHeights[idx + 1] +
          gridHeights[idx - stride] +
          gridHeights[idx + stride]) *
        0.25;
      if (Math.abs(avg4 - c) < 8.5) {
        smoothedH[idx] = c * 0.72 + avg4 * 0.28;
      }
    }
  }
  gridHeights.set(smoothedH);

  // Compute smooth shared-grid vertex normals across the ENTIRE 321x321 grid BEFORE writing chunk buffers
  // so every shared border vertex across adjacent chunks gets bit-for-bit identical normals (ZERO visible seams!).
  const computeSharedGridNormals = () => {
    for (let iz = 0; iz <= segs; iz++) {
      const izD = iz > 0 ? iz - 1 : 0;
      const izU = iz < segs ? iz + 1 : segs;
      const invDz = 1 / ((izU - izD) * step);
      for (let ix = 0; ix <= segs; ix++) {
        const ixL = ix > 0 ? ix - 1 : 0;
        const ixR = ix < segs ? ix + 1 : segs;
        const invDx = 1 / ((ixR - ixL) * step);
        const dhdx = (gridHeights[iz * stride + ixR] - gridHeights[iz * stride + ixL]) * invDx;
        const dhdz = (gridHeights[izU * stride + ix] - gridHeights[izD * stride + ix]) * invDz;
        const nx = -dhdx;
        const ny = 1.0;
        const nz = -dhdz;
        const invLen = 1 / Math.hypot(nx, ny, nz);
        const nIdx = (iz * stride + ix) * 3;
        gridNormals[nIdx] = nx * invLen;
        gridNormals[nIdx + 1] = ny * invLen;
        gridNormals[nIdx + 2] = nz * invLen;
      }
    }
  };
  computeSharedGridNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: textures.terrainDetail,
    normalMap: textures.terrainNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.92,
    metalness: 0.03,
  });

  const chunksPerAxis = 8;
  const chunkQuads = segs / chunksPerAxis; // 40 quads (550m x 550m) per chunk

  const makeLodSpec = (quads: number, skirtDrop: number): TerrainLodSpec => {
    const vertsPerSide = quads + 1;
    const sampleOffsets = new Uint8Array(vertsPerSide);
    for (let k = 0; k <= quads; k++) {
      sampleOffsets[k] = Math.round((k * chunkQuads) / quads);
    }
    const gridVertCount = vertsPerSide * vertsPerSide;
    const hasSkirt = skirtDrop > 0;
    const totalVertCount = hasSkirt ? gridVertCount + vertsPerSide * 4 : gridVertCount;
    const idxTemplate = new Uint16Array(quads * quads * 6 + (hasSkirt ? quads * 4 * 6 : 0));

    let ptr = 0;
    for (let lz = 0; lz < quads; lz++) {
      for (let lx = 0; lx < quads; lx++) {
        const a = lz * vertsPerSide + lx;
        const d = a + 1;
        const b = a + vertsPerSide;
        const c = b + 1;
        // Upward +Y winding & B-D diagonal matching setTerrainMeshHeightProvider barycentric interpolation!
        idxTemplate[ptr++] = a;
        idxTemplate[ptr++] = b;
        idxTemplate[ptr++] = d;
        idxTemplate[ptr++] = b;
        idxTemplate[ptr++] = c;
        idxTemplate[ptr++] = d;
      }
    }

    if (hasSkirt) {
      const northBase = gridVertCount;
      const southBase = northBase + vertsPerSide;
      const westBase = southBase + vertsPerSide;
      const eastBase = westBase + vertsPerSide;
      const southRow = quads * vertsPerSide;
      for (let k = 0; k < quads; k++) {
        // North edge (lz = 0, outward -Z)
        const nt0 = k;
        const nt1 = k + 1;
        const ns0 = northBase + k;
        const ns1 = northBase + k + 1;
        idxTemplate[ptr++] = nt0;
        idxTemplate[ptr++] = nt1;
        idxTemplate[ptr++] = ns0;
        idxTemplate[ptr++] = nt1;
        idxTemplate[ptr++] = ns1;
        idxTemplate[ptr++] = ns0;

        // South edge (lz = quads, outward +Z)
        const st0 = southRow + k;
        const st1 = st0 + 1;
        const ss0 = southBase + k;
        const ss1 = southBase + k + 1;
        idxTemplate[ptr++] = st0;
        idxTemplate[ptr++] = ss0;
        idxTemplate[ptr++] = st1;
        idxTemplate[ptr++] = st1;
        idxTemplate[ptr++] = ss0;
        idxTemplate[ptr++] = ss1;

        // West edge (lx = 0, outward -X)
        const wt0 = k * vertsPerSide;
        const wt1 = (k + 1) * vertsPerSide;
        const ws0 = westBase + k;
        const ws1 = westBase + k + 1;
        idxTemplate[ptr++] = wt0;
        idxTemplate[ptr++] = ws0;
        idxTemplate[ptr++] = wt1;
        idxTemplate[ptr++] = wt1;
        idxTemplate[ptr++] = ws0;
        idxTemplate[ptr++] = ws1;

        // East edge (lx = quads, outward +X)
        const et0 = k * vertsPerSide + quads;
        const et1 = (k + 1) * vertsPerSide + quads;
        const es0 = eastBase + k;
        const es1 = eastBase + k + 1;
        idxTemplate[ptr++] = et0;
        idxTemplate[ptr++] = et1;
        idxTemplate[ptr++] = es0;
        idxTemplate[ptr++] = et1;
        idxTemplate[ptr++] = es1;
        idxTemplate[ptr++] = es0;
      }
    }

    return {
      quads,
      vertsPerSide,
      sampleOffsets,
      gridVertCount,
      totalVertCount,
      skirtDrop,
      idxTemplate,
    };
  };

  // LOD0: 40x40 (3,200 tris), LOD1: 16x16 + -4.0m skirt (6.25x fewer grid tris), LOD2: 8x8 + -6.5m skirt (25x fewer grid tris)
  const lod0Spec = makeLodSpec(40, 0);
  const lod1Spec = makeLodSpec(16, 4.0);
  const lod2Spec = makeLodSpec(8, 6.5);

  const buildChunkLodGeometry = (
    ix0: number,
    iz0: number,
    spec: TerrainLodSpec
  ): { geo: THREE.BufferGeometry; minY: number; maxY: number } => {
    const { quads, vertsPerSide, sampleOffsets, gridVertCount, totalVertCount, skirtDrop } = spec;
    const positions = new Float32Array(totalVertCount * 3);
    const normals = new Float32Array(totalVertCount * 3);
    const colors = new Float32Array(totalVertCount * 3);
    const uvs = new Float32Array(totalVertCount * 2);

    let minY = Infinity;
    let maxY = -Infinity;
    let vIdx = 0;
    for (let lz = 0; lz < vertsPerSide; lz++) {
      const gz = iz0 + sampleOffsets[lz];
      const wz = -halfWorld + gz * step;
      const vCoord = 1 - gz / segs;
      const rowOff = gz * stride;
      for (let lx = 0; lx < vertsPerSide; lx++) {
        const gx = ix0 + sampleOffsets[lx];
        const wx = -halfWorld + gx * step;
        const gIdx = rowOff + gx;
        const h = gridHeights[gIdx];
        if (h < minY) minY = h;
        if (h > maxY) maxY = h;

        const p3 = vIdx * 3;
        const g3 = gIdx * 3;
        positions[p3] = wx;
        positions[p3 + 1] = h;
        positions[p3 + 2] = wz;

        normals[p3] = gridNormals[g3];
        normals[p3 + 1] = gridNormals[g3 + 1];
        normals[p3 + 2] = gridNormals[g3 + 2];

        colors[p3] = gridColors[g3];
        colors[p3 + 1] = gridColors[g3 + 1];
        colors[p3 + 2] = gridColors[g3 + 2];

        uvs[vIdx * 2] = gx / segs;
        uvs[vIdx * 2 + 1] = vCoord;
        vIdx++;
      }
    }

    if (skirtDrop > 0) {
      const copySkirtVert = (dstIdx: number, srcIdx: number) => {
        const d3 = dstIdx * 3;
        const s3 = srcIdx * 3;
        positions[d3] = positions[s3];
        positions[d3 + 1] = positions[s3 + 1] - skirtDrop;
        positions[d3 + 2] = positions[s3 + 2];
        normals[d3] = normals[s3];
        normals[d3 + 1] = normals[s3 + 1];
        normals[d3 + 2] = normals[s3 + 2];
        colors[d3] = colors[s3];
        colors[d3 + 1] = colors[s3 + 1];
        colors[d3 + 2] = colors[s3 + 2];
        uvs[dstIdx * 2] = uvs[srcIdx * 2];
        uvs[dstIdx * 2 + 1] = uvs[srcIdx * 2 + 1];
      };
      const northBase = gridVertCount;
      const southBase = northBase + vertsPerSide;
      const westBase = southBase + vertsPerSide;
      const eastBase = westBase + vertsPerSide;
      const southRow = quads * vertsPerSide;
      for (let k = 0; k < vertsPerSide; k++) {
        copySkirtVert(northBase + k, k);
        copySkirtVert(southBase + k, southRow + k);
        copySkirtVert(westBase + k, k * vertsPerSide);
        copySkirtVert(eastBase + k, k * vertsPerSide + quads);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(spec.idxTemplate), 1));
    geo.computeBoundingSphere();
    return { geo, minY, maxY };
  };

  const syncChunkLodGeometry = (
    geo: THREE.BufferGeometry,
    ix0: number,
    iz0: number,
    spec: TerrainLodSpec
  ): { minY: number; maxY: number } => {
    const { quads, vertsPerSide, sampleOffsets, gridVertCount, skirtDrop } = spec;
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const normAttr = geo.attributes.normal as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const normArr = normAttr.array as Float32Array;

    let minY = Infinity;
    let maxY = -Infinity;
    let vIdx = 0;
    for (let lz = 0; lz < vertsPerSide; lz++) {
      const gz = iz0 + sampleOffsets[lz];
      const rowOff = gz * stride;
      for (let lx = 0; lx < vertsPerSide; lx++) {
        const gx = ix0 + sampleOffsets[lx];
        const gIdx = rowOff + gx;
        const h = gridHeights[gIdx];
        if (h < minY) minY = h;
        if (h > maxY) maxY = h;
        const p3 = vIdx * 3;
        const g3 = gIdx * 3;
        posArr[p3 + 1] = h;
        normArr[p3] = gridNormals[g3];
        normArr[p3 + 1] = gridNormals[g3 + 1];
        normArr[p3 + 2] = gridNormals[g3 + 2];
        vIdx++;
      }
    }

    if (skirtDrop > 0) {
      const syncSkirtVert = (dstIdx: number, srcIdx: number) => {
        const d3 = dstIdx * 3;
        const s3 = srcIdx * 3;
        posArr[d3 + 1] = posArr[s3 + 1] - skirtDrop;
        normArr[d3] = normArr[s3];
        normArr[d3 + 1] = normArr[s3 + 1];
        normArr[d3 + 2] = normArr[s3 + 2];
      };
      const northBase = gridVertCount;
      const southBase = northBase + vertsPerSide;
      const westBase = southBase + vertsPerSide;
      const eastBase = westBase + vertsPerSide;
      const southRow = quads * vertsPerSide;
      for (let k = 0; k < vertsPerSide; k++) {
        syncSkirtVert(northBase + k, k);
        syncSkirtVert(southBase + k, southRow + k);
        syncSkirtVert(westBase + k, k * vertsPerSide);
        syncSkirtVert(eastBase + k, k * vertsPerSide + quads);
      }
    }

    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    geo.computeBoundingSphere();
    return { minY, maxY };
  };

  const terrainGroup = new THREE.Group();
  const chunks: TerrainChunk[] = [];

  for (let czIdx = 0; czIdx < chunksPerAxis; czIdx++) {
    const iz0 = czIdx * chunkQuads;
    const minZ = -halfWorld + iz0 * step;
    const maxZ = minZ + chunkQuads * step;
    for (let cxIdx = 0; cxIdx < chunksPerAxis; cxIdx++) {
      const ix0 = cxIdx * chunkQuads;
      const minX = -halfWorld + ix0 * step;
      const maxX = minX + chunkQuads * step;

      const built0 = buildChunkLodGeometry(ix0, iz0, lod0Spec);
      const built1 = buildChunkLodGeometry(ix0, iz0, lod1Spec);
      const built2 = buildChunkLodGeometry(ix0, iz0, lod2Spec);

      const mesh = new THREE.Mesh(built0.geo, terrainMat);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      terrainGroup.add(mesh);

      const minY = built0.minY;
      const maxY = built0.maxY;
      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const radius = Math.hypot((maxX - minX) * 0.5, (maxY - minY) * 0.5, (maxZ - minZ) * 0.5);
      chunks.push({
        mesh,
        lod0: built0.geo,
        lod1: built1.geo,
        lod2: built2.geo,
        currentLod: 0,
        ix0,
        iz0,
        minX,
        maxX,
        minZ,
        maxZ,
        minY,
        maxY,
        cx,
        cy,
        cz,
        radius,
      });
    }
  }
  terrainGroup.matrixAutoUpdate = false;
  terrainGroup.updateMatrix();

  // Re-sync ALL 3 LOD chunk geometries (vertex Y, seamless shared-grid normals, skirts & bounding spheres) after benching!
  const syncTerrainChunks = () => {
    computeSharedGridNormals();
    for (let ci = 0; ci < chunks.length; ci++) {
      const ch = chunks[ci];
      const bounds0 = syncChunkLodGeometry(ch.lod0, ch.ix0, ch.iz0, lod0Spec);
      syncChunkLodGeometry(ch.lod1, ch.ix0, ch.iz0, lod1Spec);
      syncChunkLodGeometry(ch.lod2, ch.ix0, ch.iz0, lod2Spec);
      ch.minY = bounds0.minY;
      ch.maxY = bounds0.maxY;
      ch.cy = (ch.minY + ch.maxY) * 0.5;
      ch.radius = Math.hypot(
        (ch.maxX - ch.minX) * 0.5,
        (ch.maxY - ch.minY) * 0.5,
        (ch.maxZ - ch.minZ) * 0.5
      );
    }
  };

  // Register exact barycentric triangle height sampler matching chunk mesh triangles
  // so legs & hooves stand millimeter-exact on steep mesa cliffs & terraces with ZERO floor clipping!
  setTerrainMeshHeightProvider((wx: number, wz: number) => {
    const gx = (wx + halfWorld) / step;
    const gz = (wz + halfWorld) / step;
    if (gx < 0 || gz < 0 || gx >= segs || gz >= segs) {
      return terrainHeightAt(wx, wz);
    }
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const iA = iz * stride + ix;
    const iD = iA + 1;
    const iB = iA + stride;
    const iC = iB + 1;
    const hA = gridHeights[iA];
    const hB = gridHeights[iB];
    const hC = gridHeights[iC];
    const hD = gridHeights[iD];
    if (fx + fz <= 1) {
      return hA + fx * (hD - hA) + fz * (hB - hA);
    }
    return hC + (1 - fx) * (hB - hC) + (1 - fz) * (hD - hC);
  });

  return { terrainGroup, terrainMat, chunks, gridHeights, segs, stride, step, halfWorld, syncTerrainChunks };
}

function buildWaterMesh(textures: ProceduralTextureSet): {
  mesh: THREE.Mesh;
  uniforms: {
    uWaterTime: { value: number };
    uWaterSunDir: { value: THREE.Vector3 };
    uWaterSunColor: { value: THREE.Color };
    uWaterSkyHorizon: { value: THREE.Color };
    uWaterSkyTop: { value: THREE.Color };
    uWaterDayFactor: { value: number };
    uWaterStormChop: { value: number };
    uRipples: { value: THREE.Vector4[] };
  };
} {
  // Subdivided water surface with turbulent multi-octave capillary micro-ripples, Schlick Fresnel,
  // translucent gravel/silt riverbed, sunlit caustics, wind-broken sky/sun reflections, organic shoreline foam,
  // and an 8-slot GPU interactive expanding-wave ripple ring-buffer!
  const geo = new THREE.PlaneGeometry(WORLD_SIZE * 0.98, WORLD_SIZE * 0.98, 136, 136);
  geo.rotateX(-Math.PI / 2);
  const rippleRing: THREE.Vector4[] = [];
  for (let i = 0; i < 8; i++) {
    rippleRing.push(new THREE.Vector4(0, 0, -100, 0));
  }
  const uniforms = {
    uWaterTime: { value: 0 },
    uWaterSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() },
    uWaterSunColor: { value: new THREE.Color('#fff4d8') },
    uWaterSkyHorizon: { value: new THREE.Color('#c8dff2') },
    uWaterSkyTop: { value: new THREE.Color('#3b78b8') },
    uWaterDayFactor: { value: 1.0 },
    uWaterStormChop: { value: 0.0 },
    uRipples: { value: rippleRing },
  };
  const hcX = -110 + REGION_SHIFT.hollow_creek[0];
  const hcZ = 120 + REGION_SHIFT.hollow_creek[1];
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2d4a46'),
    map: textures.waterColor,
    normalMap: textures.waterNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.34,
    metalness: 0.04,
    envMapIntensity: 0.48,
    transparent: true,
    opacity: 0.92,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = uniforms.uWaterTime;
    shader.uniforms.uWaterSunDir = uniforms.uWaterSunDir;
    shader.uniforms.uWaterSunColor = uniforms.uWaterSunColor;
    shader.uniforms.uWaterSkyHorizon = uniforms.uWaterSkyHorizon;
    shader.uniforms.uWaterSkyTop = uniforms.uWaterSkyTop;
    shader.uniforms.uWaterDayFactor = uniforms.uWaterDayFactor;
    shader.uniforms.uWaterStormChop = uniforms.uWaterStormChop;
    shader.uniforms.uRipples = uniforms.uRipples;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        varying vec3 vWaterWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 wPosTmp = modelMatrix * vec4(transformed, 1.0);
        // Directional river current wave flow along Hollow Creek downstream vector (0.77, 0.64)
        float along = dot(wPosTmp.xz, vec2(0.77, 0.64));
        float across = dot(wPosTmp.xz, vec2(-0.64, 0.77));
        float wave1 = sin(along * 0.16 - uWaterTime * 2.15 + sin(across * 0.13) * 1.4) * 0.038;
        float wave2 = cos(along * 0.31 - uWaterTime * 3.05 - across * 0.19) * 0.022;
        transformed.y += wave1 + wave2;
        vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        uniform vec3 uWaterSunDir;
        uniform vec3 uWaterSunColor;
        uniform vec3 uWaterSkyHorizon;
        uniform vec3 uWaterSkyTop;
        uniform float uWaterDayFactor;
        uniform float uWaterStormChop;
        uniform vec4 uRipples[8];
        varying vec3 vWaterWorldPos;

        float wHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float wNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = wHash21(i);
          float b = wHash21(i + vec2(1.0, 0.0));
          float c = wHash21(i + vec2(0.0, 1.0));
          float d = wHash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float wCapillaryH(vec2 p, float t, float flowSpd, float chop) {
          vec2 fDir = vec2(0.77, 0.64);
          vec2 cDir = vec2(-0.64, 0.77);
          vec2 uv1 = p * 0.28 - fDir * (t * flowSpd * 0.42);
          vec2 uv2 = vec2(dot(p, fDir) * 0.68 - t * flowSpd * 0.74, dot(p, cDir) * 0.85 + sin(t * 0.55) * 0.3);
          vec2 uv3 = p * 1.95 - fDir * (t * (flowSpd * 1.15)) + cDir * (t * 0.42);
          vec2 uv4 = p * 4.45 - fDir * (t * 1.85) - cDir * (t * 0.95);
          float h = wNoise(uv1) * 0.42;
          h += wNoise(uv2) * 0.30;
          h += wNoise(uv3) * (0.18 + chop * 0.12);
          h += wNoise(uv4) * (0.10 + chop * 0.10);
          return h;
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float wMicroRough = wNoise(vWaterWorldPos.xz * 1.45 - vec2(0.77, 0.64) * (uWaterTime * 1.35));
        roughnessFactor = clamp(roughnessFactor + (wMicroRough - 0.5) * 0.26, 0.16, 0.56);`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec2 hcDelta = vWaterWorldPos.xz - vec2(${hcX.toFixed(1)}, ${hcZ.toFixed(1)});
          float fAlong = dot(hcDelta, vec2(0.77, 0.64));
          float fAcrossRaw = dot(hcDelta, vec2(-0.64, 0.77));
          float fMeander = sin(fAlong * 0.0052) * 58.0 + cos(fAlong * 0.012 + 0.7) * 22.0;
          float fAcross = fAcrossRaw - fMeander;
          float absAcross = abs(fAcross);

          // Channel depth profile: 1.0 in deep center, 0.0 near gravelly shallow banks
          float deepMask = 1.0 - smoothstep(6.5, 22.5, absAcross);
          float flowSpd = mix(1.55, 2.75, deepMask);

          // Multi-octave turbulent capillary micro-ripple normal via finite differences
          float eps = 0.22;
          float hC = wCapillaryH(vWaterWorldPos.xz, uWaterTime, flowSpd, uWaterStormChop);
          float hX = wCapillaryH(vWaterWorldPos.xz + vec2(eps, 0.0), uWaterTime, flowSpd, uWaterStormChop);
          float hZ = wCapillaryH(vWaterWorldPos.xz + vec2(0.0, eps), uWaterTime, flowSpd, uWaterStormChop);
          float fineX = wNoise(vWaterWorldPos.xz * 8.2 - vec2(0.77, 0.64) * (uWaterTime * 2.4)) - 0.5;
          float fineZ = wNoise(vWaterWorldPos.xz * 8.2 + vec2(17.3, -9.1) - vec2(0.77, 0.64) * (uWaterTime * 2.1)) - 0.5;
          float normalAmp = mix(0.92, 1.38, uWaterStormChop);

          // Interactive GPU 8-slot dispersive expanding ripple waves (gunshots, splashes, swimming & wading!)
          vec2 rippleNormalOff = vec2(0.0);
          float rippleFoam = 0.0;
          for (int i = 0; i < 8; i++) {
            vec4 rp = uRipples[i];
            float age = uWaterTime - rp.z;
            if (rp.w > 0.01 && age >= 0.0 && age < 4.5) {
              vec2 rVec = vWaterWorldPos.xz - rp.xy;
              float d = length(rVec);
              if (d < 26.0) {
                float waveR = age * 4.6;
                float delta = d - waveR;
                float packetW = 1.45 + age * 0.58;
                float env = exp(-(delta * delta) / (packetW * packetW));
                float timeFade = (1.0 - age / 4.5) * smoothstep(0.0, 0.06, age + 0.02);
                float distFade = 1.0 / (1.0 + d * 0.14);
                float amp = rp.w * env * timeFade * distFade;
                float phase = delta * 5.2;
                float waveSlope = (sin(phase) * 0.72 + cos(phase * 1.65 - 0.8) * 0.28) * amp * 0.82;
                vec2 rDir = d > 0.02 ? (rVec / d) : vec2(0.0);
                rippleNormalOff += rDir * waveSlope;
                float crestPeak = smoothstep(0.28, 0.92, cos(phase)) * amp * 0.74;
                float impactBurst = exp(-(d * d) / 1.45) * exp(-age * 5.2) * rp.w * 0.68;
                rippleFoam += crestPeak + impactBurst;
              }
            }
          }

          vec3 wN = normalize(vec3(
            (hC - hX) * normalAmp + fineX * 0.14 + rippleNormalOff.x,
            1.0,
            (hC - hZ) * normalAmp + fineZ * 0.14 + rippleNormalOff.y
          ));

          vec3 wView = normalize(cameraPosition - vWaterWorldPos);
          float NdotV = max(dot(wN, wView), 0.0);
          // Physically grounded Schlick Fresnel: translucent riverbed steeply down, natural reflections at grazing angles
          float fresnel = clamp(0.028 + 0.972 * pow(1.0 - NdotV, 4.0), 0.0, 0.92);

          // Refracted riverbed gravel/pebbles, earthy shallow silt & deeper olive-teal river water
          vec2 bedCoord = vWaterWorldPos.xz + wN.xz * mix(0.35, 0.85, deepMask);
          float pebbleMacro = wNoise(bedCoord * 0.85);
          float pebbleFine = wNoise(bedCoord * 3.8 + vec2(11.4, 5.2));
          float pebbleGrain = pebbleMacro * 0.55 + pebbleFine * 0.45;
          vec3 shallowBedCol = mix(vec3(0.16, 0.135, 0.085), vec3(0.28, 0.225, 0.135), pebbleGrain);
          vec3 deepRiverCol = mix(vec3(0.032, 0.068, 0.064), vec3(0.065, 0.105, 0.095), hC);

          // Organic dark current eddy swirls twisting through the main channel
          float eddyNoise = wNoise(vec2(fAlong * 0.09 - uWaterTime * 0.45, fAcross * 0.16 + sin(fAlong * 0.07) * 1.4));
          float eddyDark = smoothstep(0.56, 0.88, eddyNoise) * deepMask * 0.32;
          vec3 waterBodyCol = mix(shallowBedCol, deepRiverCol, smoothstep(0.06, 0.86, deepMask)) * (1.0 - eddyDark);

          // Soft sunlit shallow caustics dancing over riverbed sand & pebbles
          float cA = wNoise(bedCoord * 1.35 - vec2(0.77, 0.64) * (uWaterTime * 1.3));
          float cB = wNoise(bedCoord * 1.75 + vec2(-0.64, 0.77) * (uWaterTime * 0.95) + vec2(4.1, 7.7));
          float causticNet = pow(clamp(1.0 - abs(cA - cB) * 3.4, 0.0, 1.0), 3.0);
          float sunUp = smoothstep(0.04, 0.24, uWaterSunDir.y);
          waterBodyCol += uWaterSunColor * causticNet * (1.0 - deepMask * 0.82) * sunUp * uWaterDayFactor * 0.22;

          // Keep Three.js real-time bridge, cliff & tree shadow modulation from PBR diffuse pass
          float pbrLum = clamp(dot(totalDiffuse, vec3(0.299, 0.587, 0.114)) * 2.1, 0.16, 1.45);
          vec3 litBody = waterBodyCol * pbrLum;

          // Broken sky & sun reflections at grazing Fresnel angles (micro-ripples break up uniform plastic sheen)
          vec3 reflDir = reflect(-wView, wN);
          float reflElev = clamp(reflDir.y, 0.0, 1.0);
          vec3 skyRefl = mix(uWaterSkyHorizon, uWaterSkyTop, smoothstep(0.0, 0.58, reflElev));
          skyRefl *= mix(0.76, 1.0, hC);

          // Wind-broken sunlit ripple path + sparkling capillary glints
          vec3 sunDirN = normalize(uWaterSunDir);
          float RdotL = max(dot(reflDir, sunDirN), 0.0);
          float broadGlint = pow(RdotL, 36.0) * 0.22 * sunUp;
          float sparkleBreak = smoothstep(0.46, 0.82, wNoise(vWaterWorldPos.xz * 4.9 - vec2(0.77, 0.64) * (uWaterTime * 2.3)));
          float crispSparkle = pow(RdotL, 190.0) * 1.35 * sparkleBreak * sunUp;
          vec3 sunGlint = uWaterSunColor * (broadGlint + crispSparkle) * (0.28 + 0.72 * pbrLum);

          vec3 finalWater = mix(litBody, skyRefl, fresnel * 0.78) + sunGlint;

          // Fine broken shoreline lapping foam & subtle current-crest froth (never uniform plastic bands)
          float foamCell1 = wNoise(vec2(fAlong * 0.42 - uWaterTime * 1.45, fAcross * 0.65));
          float foamCell2 = wNoise(vec2(fAlong * 1.35 - uWaterTime * 2.25, fAcross * 1.85 + 3.2));
          float brokenFoamTex = smoothstep(0.36, 0.76, foamCell1 * 0.58 + foamCell2 * 0.42);
          float bankBand = smoothstep(13.5, 21.5, absAcross) * (1.0 - smoothstep(25.5, 34.5, absAcross));
          float lapWave = sin(fAlong * 0.28 - uWaterTime * 1.9 + fAcross * 0.48 + foamCell1 * 2.4) * 0.5 + 0.5;
          float shoreFoam = bankBand * brokenFoamTex * smoothstep(0.38, 0.86, lapWave) * 0.42;

          float crestFoam = smoothstep(0.66, 0.88, hC) * brokenFoamTex * (0.14 + uWaterStormChop * 0.14) * deepMask;
          float totalFoam = clamp(shoreFoam + crestFoam + rippleFoam * (0.65 + 0.35 * brokenFoamTex), 0.0, 0.88);
          vec3 foamCol = mix(vec3(0.55, 0.60, 0.62), vec3(0.84, 0.86, 0.84), uWaterDayFactor) * clamp(pbrLum, 0.35, 1.15);
          finalWater = mix(finalWater, foamCol, totalFoam);

          outgoingLight = finalWater;

          // Translucent shallow viewing angle -> richer opaque grazing Fresnel -> softly feathered shoreline edge
          float baseAlpha = mix(0.76, 0.91, deepMask);
          float edgeFade = 1.0 - smoothstep(23.5, 37.5, absAcross) * 0.46;
          diffuseColor.a = clamp(mix(baseAlpha, 0.98, fresnel * 0.82) + totalFoam * 0.32, 0.0, 0.99) * edgeFade;
        }
        #include <opaque_fragment>`
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_LEVEL;
  mesh.receiveShadow = true;
  return { mesh, uniforms };
}

function createRiverSparkleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.28, 'rgba(232, 248, 252, 0.84)');
  g.addColorStop(0.65, 'rgba(180, 224, 234, 0.30)');
  g.addColorStop(1, 'rgba(160, 210, 222, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRiverRippleStreakTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 32);
  ctx.save();
  ctx.translate(64, 16);
  ctx.scale(1.0, 0.24);
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 60);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  g.addColorStop(0.42, 'rgba(225, 246, 252, 0.62)');
  g.addColorStop(0.78, 'rgba(182, 224, 234, 0.18)');
  g.addColorStop(1, 'rgba(165, 212, 224, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface RiverWaterParticleSystem {
  group: THREE.Group;
  setQuality: (quality: LodQuality) => void;
  update: (dt: number, elapsed: number, cameraPos: THREE.Vector3, dayFactor: number, maxDrawDist: number) => void;
  dispose: () => void;
}

/**
 * Simulated Flowing Hollow Creek Water Particle Layer:
 * Pre-allocated GPU point sparkles/whitewater foam + oriented instanced current-ripple ribbons flowing smoothly
 * downstream along the creek spline with bridge pier wake eddies, bend whitewater & zero per-frame allocations!
 */
function buildRiverWaterParticles(): RiverWaterParticleSystem {
  const hcX = -110 + REGION_SHIFT.hollow_creek[0];
  const hcZ = 120 + REGION_SHIFT.hollow_creek[1];
  const invBasisDet = 1 / (0.77 * 0.77 + 0.64 * 0.64);
  const creekMeander = (along: number) => Math.sin(along * 0.0052) * 58 + Math.cos(along * 0.012 + 0.7) * 22;
  const creekMeanderSlope = (along: number) =>
    Math.cos(along * 0.0052) * (58 * 0.0052) - Math.sin(along * 0.012 + 0.7) * (22 * 0.012);
  const creekMeanderCurv = (along: number) =>
    -Math.sin(along * 0.0052) * (58 * 0.0052 * 0.0052) - Math.cos(along * 0.012 + 0.7) * (22 * 0.012 * 0.012);

  // Precompute bridge pier locations in Hollow Creek (along, offsetAcross) coordinates for whitewater wake eddies!
  const pierCoords: { along: number; across: number }[] = [];
  for (let bi = 0; bi < RIVER_BRIDGES.length; bi++) {
    const b = RIVER_BRIDGES[bi];
    const bRotY = -b.angle;
    const bCos = Math.cos(bRotY);
    const bSin = Math.sin(bRotY);
    const sideZ = b.halfW + 0.14;
    const pierFracOffsets = [-0.55, 0.55];
    for (let pi = 0; pi < pierFracOffsets.length; pi++) {
      const lx = pierFracOffsets[pi] * b.halfLen;
      for (const lz of [-sideZ, sideZ]) {
        const wx = b.x + lx * bCos + lz * bSin;
        const wz = b.z - lx * bSin + lz * bCos;
        const dx = wx - hcX;
        const dz = wz - hcZ;
        const along = dx * 0.77 + dz * 0.64;
        const across = -dx * 0.64 + dz * 0.77 - creekMeander(along);
        if (Math.abs(across) < 26) {
          pierCoords.push({ along, across });
        }
      }
    }
  }

  const waterFxGroup = new THREE.Group();
  const maxSparkles = 1400;
  const maxRipples = 420;
  let activeSparkles = 1100;
  let activeRipples = 320;
  const maxWindowHalfAlong = 480;
  const maxWindowSpanAlong = maxWindowHalfAlong * 2;

  // 1. GPU Point Pool: Sunlit water-crest sparkles, bend foam & bridge pier whitewater bubbles
  const sparkleTex = createRiverSparkleTexture();
  const spPositions = new Float32Array(maxSparkles * 3);
  const spColors = new Float32Array(maxSparkles * 3);
  const spAlongOff = new Float32Array(maxSparkles);
  const spAcross = new Float32Array(maxSparkles);
  const spSpeed = new Float32Array(maxSparkles);
  const spPhase = new Float32Array(maxSparkles);
  const spKind = new Uint8Array(maxSparkles); // 0 = sunlit sparkle, 1 = bank/bend foam, 2 = fast current crest

  const rng = seededRandom(18990777);
  for (let i = 0; i < maxSparkles; i++) {
    spAlongOff[i] = (rng() - 0.5) * maxWindowSpanAlong;
    const rKind = rng();
    if (rKind < 0.38) {
      spKind[i] = 0; // sunlit center & mid-channel crest sparkle
      spAcross[i] = (rng() - 0.5) * 32;
      spSpeed[i] = 3.8 + rng() * 2.6;
    } else if (rKind < 0.72) {
      spKind[i] = 1; // bank & bend whitewater foam
      const side = rng() < 0.5 ? -1 : 1;
      spAcross[i] = side * (11.5 + rng() * 11.5);
      spSpeed[i] = 1.7 + rng() * 1.9;
    } else {
      spKind[i] = 2; // swift central current aerated whitewater flecks
      spAcross[i] = (rng() - 0.5) * 20;
      spSpeed[i] = 4.6 + rng() * 2.8;
    }
    spPhase[i] = rng() * Math.PI * 2;
    spColors[i * 3] = 0.85;
    spColors[i * 3 + 1] = 0.94;
    spColors[i * 3 + 2] = 0.97;
  }

  const spGeo = new THREE.BufferGeometry();
  spGeo.setAttribute('position', new THREE.BufferAttribute(spPositions, 3));
  spGeo.setAttribute('color', new THREE.BufferAttribute(spColors, 3));
  const spMat = new THREE.PointsMaterial({
    color: '#ffffff',
    map: sparkleTex,
    vertexColors: true,
    size: 1.05,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const sparklePoints = new THREE.Points(spGeo, spMat);
  sparklePoints.frustumCulled = false;
  waterFxGroup.add(sparklePoints);

  // 2. Instanced Flowing Water Current Ripples & Foam Trails aligned tangentially to the creek spline!
  const rippleTex = createRiverRippleStreakTexture();
  const rippleGeo = new THREE.PlaneGeometry(1.0, 1.0);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleMat = new THREE.MeshBasicMaterial({
    map: rippleTex,
    color: '#ffffff',
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, maxRipples);
  rippleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rippleMesh.frustumCulled = false;

  const rpAlongOff = new Float32Array(maxRipples);
  const rpAcross = new Float32Array(maxRipples);
  const rpSpeed = new Float32Array(maxRipples);
  const rpLen = new Float32Array(maxRipples);
  const rpWidth = new Float32Array(maxRipples);
  const rpPhase = new Float32Array(maxRipples);

  const rpDummy = new THREE.Object3D();
  const rpColor = new THREE.Color('#d8eef4');
  const zeroMat4 = new THREE.Matrix4().makeScale(0, 0, 0);

  for (let i = 0; i < maxRipples; i++) {
    rpAlongOff[i] = (rng() - 0.5) * maxWindowSpanAlong;
    rpAcross[i] = (rng() - 0.5) * 38;
    const centerFactor = Math.max(0, 1 - Math.abs(rpAcross[i]) / 24);
    rpSpeed[i] = 2.2 + centerFactor * 3.8 + rng() * 1.4;
    rpLen[i] = 3.2 + centerFactor * 4.4 + rng() * 2.4;
    rpWidth[i] = 0.55 + rng() * 0.75;
    rpPhase[i] = rng() * Math.PI * 2;
    rippleMesh.setMatrixAt(i, zeroMat4);
    rippleMesh.setColorAt(i, rpColor);
  }
  waterFxGroup.add(rippleMesh);

  const setQuality = (quality: LodQuality) => {
    activeSparkles =
      quality === 'low' ? 380 : quality === 'medium' ? 700 : quality === 'high' ? 1100 : maxSparkles;
    activeRipples =
      quality === 'low' ? 110 : quality === 'medium' ? 200 : quality === 'high' ? 320 : maxRipples;
    spMat.size =
      quality === 'low' ? 1.2 : quality === 'medium' ? 1.12 : quality === 'high' ? 1.05 : 0.98;
    spGeo.setDrawRange(0, activeSparkles);
    rippleMesh.count = activeRipples;
  };
  setQuality('high');

  const update = (
    dt: number,
    elapsed: number,
    cameraPos: THREE.Vector3,
    dayFactor: number,
    maxDrawDist: number
  ) => {
    const camDx = cameraPos.x - hcX;
    const camDz = cameraPos.z - hcZ;
    const camAlong = camDx * 0.77 + camDz * 0.64;
    const camAcrossDist = Math.abs(-camDx * 0.64 + camDz * 0.77 - creekMeander(camAlong));

    // O(1) distance cull scaled across full unified Draw Distance so river particles never pop out early!
    const effRiverCullDist = Math.min(680, Math.max(160, maxDrawDist));
    if (camAcrossDist > effRiverCullDist) {
      waterFxGroup.visible = false;
      return;
    }
    waterFxGroup.visible = true;

    const effWindowHalf = Math.min(maxWindowHalfAlong, Math.max(135, maxDrawDist * 0.55));
    const effWindowSpan = effWindowHalf * 2;

    const litBase = 0.24 + 0.76 * dayFactor;
    const sunSparkleBoost = 0.22 + 0.78 * dayFactor;
    const spPosAttr = spGeo.attributes.position as THREE.BufferAttribute;
    const spColAttr = spGeo.attributes.color as THREE.BufferAttribute;

    // 1. Update flowing sparkles, bend foam & bridge pier whitewater trails
    for (let i = 0; i < activeSparkles; i++) {
      const kind = spKind[i];
      const phase = spPhase[i];
      let relAlong = spAlongOff[i] + spSpeed[i] * dt;
      if (relAlong > effWindowHalf || relAlong < -effWindowHalf) {
        relAlong = ((((relAlong + effWindowHalf) % effWindowSpan) + effWindowSpan) % effWindowSpan) - effWindowHalf;
      }
      spAlongOff[i] = relAlong;

      const along = camAlong + relAlong;
      const meander = creekMeander(along);
      const curv = Math.abs(creekMeanderCurv(along));
      let offAcross = spAcross[i] + Math.sin(elapsed * 1.45 + phase + along * 0.04) * 0.55;

      // Check proximity to bridge piers for downstream churning whitewater wake!
      let pierWake = 0;
      for (let pi = 0; pi < pierCoords.length; pi++) {
        const pc = pierCoords[pi];
        const da = along - pc.along;
        if (da > -3.5 && da < 24.0) {
          const dc = offAcross - pc.across;
          const wakeSpread = 2.0 + Math.max(0, da) * 0.18;
          if (Math.abs(dc) < wakeSpread * 1.8) {
            const wakeT = (1 - Math.max(0, da) / 24.0) * Math.max(0, 1 - Math.abs(dc) / (wakeSpread * 1.8));
            if (wakeT > pierWake) pierWake = wakeT;
            offAcross += Math.sin(da * 0.65 - elapsed * 5.2 + phase) * 0.35 * wakeT;
          }
        }
      }

      const acrossTotal = meander + offAcross;
      let wx = hcX + (along * 0.77 - acrossTotal * 0.64) * invBasisDet;
      let wz = hcZ + (along * 0.64 + acrossTotal * 0.77) * invBasisDet;
      let gH = renderedTerrainHeightAt(wx, wz);

      // Keep every water particle strictly inside the submerged channel (zero dry-land clipping!)
      if (gH > WATER_LEVEL - 0.06) {
        const pulledAcross = meander + offAcross * 0.42;
        wx = hcX + (along * 0.77 - pulledAcross * 0.64) * invBasisDet;
        wz = hcZ + (along * 0.64 + pulledAcross * 0.77) * invBasisDet;
        gH = renderedTerrainHeightAt(wx, wz);
      }

      const idx = i * 3;
      if (gH > WATER_LEVEL - 0.03) {
        // Tuck cleanly below surface if riverbed isn't carved at extreme map ends
        spPositions[idx] = wx;
        spPositions[idx + 1] = WATER_LEVEL - 4.0;
        spPositions[idx + 2] = wz;
        continue;
      }

      const waveY =
        Math.sin(along * 0.16 - elapsed * 2.25) * 0.048 +
        Math.cos(along * 0.29 - elapsed * 3.15) * 0.026;
      spPositions[idx] = wx;
      spPositions[idx + 1] = WATER_LEVEL + 0.07 + waveY + pierWake * 0.14;
      spPositions[idx + 2] = wz;

      // Color & glint modulation: sunlit sparkles vs frothy bend/pier whitewater
      const bendFoam = Math.min(1, curv * 260);
      if (kind === 0) {
        const glint = Math.pow(Math.max(0, Math.sin(elapsed * 4.4 + phase + along * 0.18)), 3);
        const bright = (0.48 + glint * 0.52 * sunSparkleBoost + pierWake * 0.35) * litBase;
        spColors[idx] = Math.min(1, bright * 1.02);
        spColors[idx + 1] = Math.min(1, bright * 1.04);
        spColors[idx + 2] = Math.min(1, bright * 0.98);
      } else if (kind === 1) {
        const foamB = (0.62 + bendFoam * 0.28 + pierWake * 0.32) * litBase;
        spColors[idx] = Math.min(1, foamB * 0.95);
        spColors[idx + 1] = Math.min(1, foamB * 1.0);
        spColors[idx + 2] = Math.min(1, foamB * 1.02);
      } else {
        const crestB = (0.56 + Math.sin(elapsed * 3.2 + phase) * 0.2 + pierWake * 0.4) * litBase;
        spColors[idx] = Math.min(1, crestB * 0.88);
        spColors[idx + 1] = Math.min(1, crestB * 0.98);
        spColors[idx + 2] = Math.min(1, crestB * 1.04);
      }
    }
    spPosAttr.needsUpdate = true;
    spColAttr.needsUpdate = true;

    // 2. Update curved spline-aligned flowing water current ripple streaks
    for (let i = 0; i < activeRipples; i++) {
      let relAlong = rpAlongOff[i] + rpSpeed[i] * dt;
      if (relAlong > effWindowHalf || relAlong < -effWindowHalf) {
        relAlong = ((((relAlong + effWindowHalf) % effWindowSpan) + effWindowSpan) % effWindowSpan) - effWindowHalf;
      }
      rpAlongOff[i] = relAlong;

      const along = camAlong + relAlong;
      const meander = creekMeander(along);
      const dMeander = creekMeanderSlope(along);
      const offAcross = rpAcross[i];
      const acrossTotal = meander + offAcross;

      const wx = hcX + (along * 0.77 - acrossTotal * 0.64) * invBasisDet;
      const wz = hcZ + (along * 0.64 + acrossTotal * 0.77) * invBasisDet;
      const gH = renderedTerrainHeightAt(wx, wz);

      if (gH > WATER_LEVEL - 0.08) {
        rippleMesh.setMatrixAt(i, zeroMat4);
        continue;
      }

      // Compute exact river tangent angle along curved meander
      const tanX = (0.77 - dMeander * 0.64) * invBasisDet;
      const tanZ = (0.64 + dMeander * 0.77) * invBasisDet;
      const yaw = Math.atan2(-tanZ, tanX);

      let pierBoost = 0;
      for (let pi = 0; pi < pierCoords.length; pi++) {
        const pc = pierCoords[pi];
        const da = along - pc.along;
        if (da > -2.5 && da < 22.0 && Math.abs(offAcross - pc.across) < 5.5) {
          const w = 1 - Math.max(0, da) / 22.0;
          if (w > pierBoost) pierBoost = w;
        }
      }

      const pulse = 0.72 + Math.sin(elapsed * 2.4 + rpPhase[i]) * 0.28;
      const waveY = Math.sin(along * 0.16 - elapsed * 2.25) * 0.045;
      rpDummy.position.set(wx, WATER_LEVEL + 0.065 + waveY, wz);
      rpDummy.rotation.set(0, yaw, 0);
      rpDummy.scale.set(rpLen[i] * (1 + pierBoost * 0.45), 1, rpWidth[i] * (1 + pierBoost * 0.55));
      rpDummy.updateMatrix();
      rippleMesh.setMatrixAt(i, rpDummy.matrix);

      const cFade = (0.58 + pulse * 0.28 + pierBoost * 0.34) * litBase;
      rpColor.setRGB(
        Math.min(1, cFade * 0.88),
        Math.min(1, cFade * 0.98),
        Math.min(1, cFade * 1.03)
      );
      rippleMesh.setColorAt(i, rpColor);
    }
    rippleMesh.count = activeRipples;
    rippleMesh.instanceMatrix.needsUpdate = true;
    if (rippleMesh.instanceColor) rippleMesh.instanceColor.needsUpdate = true;
  };

  const dispose = () => {
    spGeo.dispose();
    spMat.dispose();
    sparkleTex.dispose();
    rippleGeo.dispose();
    rippleMat.dispose();
    rippleTex.dispose();
  };

  return { group: waterFxGroup, setQuality, update, dispose };
}

function createHitchingPost(
  woodDarkMat: THREE.Material,
  x: number,
  z: number,
  rotY: number,
  colliders: ColliderRegistry
): THREE.Group {
  const g = new THREE.Group();
  const y = groundHeightAt(x, z);
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const postGeo = new THREE.CylinderGeometry(0.08, 0.1, 1.35, 20);
  const left = new THREE.Mesh(postGeo, woodDarkMat);
  left.position.set(-1.35, 0.65, 0);
  left.castShadow = true;
  const right = new THREE.Mesh(postGeo, woodDarkMat);
  right.position.set(1.35, 0.65, 0);
  right.castShadow = true;

  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 3.0, 20), woodDarkMat);
  rail.rotation.z = Math.PI / 2;
  rail.position.set(0, 1.12, 0);
  rail.castShadow = true;

  g.add(left, right, rail);
  colliders.addBox(x, z, 3.0, 0.45, rotY, 'hitch');
  return g;
}

function buildWesternBuilding(
  opts: {
    width: number;
    depth: number;
    height: number;
    falseFrontExtra: number;
    hasPorch: boolean;
    twoStory?: boolean;
    signTexture?: THREE.Texture;
    woodMat: THREE.Material;
    woodDarkMat: THREE.Material;
    roofMat: THREE.Material;
    windowMat: THREE.Material;
  }
): THREE.Group {
  const g = new THREE.Group();
  const { width, depth, height, falseFrontExtra, hasPorch, twoStory, signTexture, woodMat, woodDarkMat, roofMat, windowMat } = opts;

  // Main timber body
  const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), woodMat);
  body.position.y = height * 0.5;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Sloped roof
  const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 0.5, 0.35, depth + 0.6), roofMat);
  roof.position.set(0, height + 0.15, 0);
  roof.rotation.x = 0.06;
  roof.castShadow = true;
  g.add(roof);

  // Iconic Western false front parapet
  const facadeH = height + falseFrontExtra;
  const facade = new THREE.Mesh(new THREE.BoxGeometry(width + 0.25, facadeH, 0.38), woodMat);
  facade.position.set(0, facadeH * 0.5, depth * 0.5 + 0.1);
  facade.castShadow = true;
  facade.receiveShadow = true;
  g.add(facade);

  // Cornice trim at top of false front
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(width + 0.65, 0.38, 0.65), woodDarkMat);
  cornice.position.set(0, facadeH + 0.1, depth * 0.5 + 0.18);
  cornice.castShadow = true;
  g.add(cornice);

  // Painted signboard
  if (signTexture) {
    const signMat = new THREE.MeshStandardMaterial({ map: signTexture, roughness: 0.78 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.72, 1.35), signMat);
    sign.position.set(0, height + falseFrontExtra * 0.45, depth * 0.5 + 0.32);
    g.add(sign);
  }

  // Front doorway
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.55, 0.22), woodDarkMat);
  door.position.set(0, 1.3, depth * 0.5 + 0.24);
  g.add(door);

  // Warm glowing frontier windows with dark timber window frames & muntin bars
  const winGeo = new THREE.PlaneGeometry(1.4, 1.5);
  const frameTopGeo = new THREE.BoxGeometry(1.56, 0.1, 0.12);
  const frameSideGeo = new THREE.BoxGeometry(0.1, 1.6, 0.12);
  const muntinVGeo = new THREE.BoxGeometry(0.05, 1.5, 0.06);
  const muntinHGeo = new THREE.BoxGeometry(1.4, 0.05, 0.06);
  const addFramedWindow = (wx: number, wy: number) => {
    const wz = depth * 0.5 + 0.31;
    const pane = new THREE.Mesh(winGeo, windowMat);
    pane.position.set(wx, wy, wz);
    const fTop = new THREE.Mesh(frameTopGeo, woodDarkMat);
    fTop.position.set(wx, wy + 0.78, wz + 0.02);
    const fBot = new THREE.Mesh(frameTopGeo, woodDarkMat);
    fBot.position.set(wx, wy - 0.78, wz + 0.02);
    const fL = new THREE.Mesh(frameSideGeo, woodDarkMat);
    fL.position.set(wx - 0.73, wy, wz + 0.02);
    const fR = new THREE.Mesh(frameSideGeo, woodDarkMat);
    fR.position.set(wx + 0.73, wy, wz + 0.02);
    const mV = new THREE.Mesh(muntinVGeo, woodDarkMat);
    mV.position.set(wx, wy, wz + 0.02);
    const mH = new THREE.Mesh(muntinHGeo, woodDarkMat);
    mH.position.set(wx, wy, wz + 0.02);
    g.add(pane, fTop, fBot, fL, fR, mV, mH);
  };
  const winOffsets = [-width * 0.29, width * 0.29];
  for (const wx of winOffsets) {
    addFramedWindow(wx, 2.1);
    if (twoStory) {
      addFramedWindow(wx, height - 1.55);
    }
  }

  // Boardwalk porch + awning + posts
  if (hasPorch) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width + 0.8, 0.36, 2.7), woodDarkMat);
    deck.position.set(0, 0.18, depth * 0.5 + 1.45);
    deck.receiveShadow = true;
    g.add(deck);

    const awningY = twoStory ? 3.55 : height - 0.55;
    const awning = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 0.22, 2.65), roofMat);
    awning.position.set(0, awningY, depth * 0.5 + 1.45);
    awning.rotation.x = 0.14;
    awning.castShadow = true;
    g.add(awning);

    const postGeo = new THREE.BoxGeometry(0.18, awningY - 0.2, 0.18);
    const postCount = 4;
    for (let i = 0; i < postCount; i++) {
      const t = i / (postCount - 1) - 0.5;
      const post = new THREE.Mesh(postGeo, woodDarkMat);
      post.position.set(t * (width - 0.4), awningY * 0.5, depth * 0.5 + 2.55);
      g.add(post);
    }

    if (twoStory) {
      // Upper balcony railing
      const rail = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.12, 0.12), woodDarkMat);
      rail.position.set(0, awningY + 0.95, depth * 0.5 + 2.5);
      g.add(rail);
    }
  }

  // Merge ~45 static building meshes into ~4 draw calls (10x fewer draw calls!)
  mergeStaticGroupByMaterial(g);
  const stdWall = woodMat as THREE.MeshStandardMaterial;
  const wallHex = stdWall.color ? stdWall.color.getHex() : 0x7b563c;
  const isDark = stdWall.map?.name?.includes('dark');
  g.userData.lodMeta = {
    width,
    depth,
    height: height + falseFrontExtra * 0.4,
    wallHex: wallHex !== 0xffffff ? wallHex : isDark ? 0x523929 : 0x865d41,
    roofHex: 0x34271f,
  };
  return g;
}

/**
 * Rockstar RAGE-Style Town Super-LOD (SLOD) Skyline Proxy Builder:
 * Merges every static building, roof gable, and iconic town landmark (water tower, headframes,
 * mission belfries, gazebo, railhead arch) into ONE single vertex-colored BufferGeometry & ONE draw call per town!
 */
function buildTownSlod(
  name: string,
  townParent: THREE.Group,
  slodMat: THREE.MeshLambertMaterial
): TownSlod {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const tmpCol = new THREE.Color();
  let vertCount = 0;

  const pushVert = (
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    r: number,
    g: number,
    b: number
  ): number => {
    positions.push(px, py, pz);
    normals.push(nx, ny, nz);
    colors.push(r, g, b);
    return vertCount++;
  };

  const emitBoxAndGable = (
    cx: number,
    cy: number,
    cz: number,
    rotY: number,
    w: number,
    h: number,
    d: number,
    wallHex: number,
    roofHex: number,
    withGable: boolean,
    ridgeH: number
  ) => {
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const hw = w * 0.5;
    const hd = d * 0.5;

    const toWorldX = (lx: number, lz: number) => cx + lx * cosY + lz * sinY;
    const toWorldZ = (lx: number, lz: number) => cz - lx * sinY + lz * cosY;
    const rotNX = (nx: number, nz: number) => nx * cosY + nz * sinY;
    const rotNZ = (nx: number, nz: number) => -nx * sinY + nz * cosY;

    const pushQuad = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      x2: number,
      y2: number,
      z2: number,
      x3: number,
      y3: number,
      z3: number,
      lnx: number,
      lny: number,
      lnz: number,
      r: number,
      g: number,
      b: number
    ) => {
      const wnx = rotNX(lnx, lnz);
      const wnz = rotNZ(lnx, lnz);
      const i0 = pushVert(toWorldX(x0, z0), cy + y0, toWorldZ(x0, z0), wnx, lny, wnz, r, g, b);
      const i1 = pushVert(toWorldX(x1, z1), cy + y1, toWorldZ(x1, z1), wnx, lny, wnz, r, g, b);
      const i2 = pushVert(toWorldX(x2, z2), cy + y2, toWorldZ(x2, z2), wnx, lny, wnz, r, g, b);
      const i3 = pushVert(toWorldX(x3, z3), cy + y3, toWorldZ(x3, z3), wnx, lny, wnz, r, g, b);
      indices.push(i0, i1, i2, i0, i2, i3);
    };

    const pushTri = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      x2: number,
      y2: number,
      z2: number,
      lnx: number,
      lny: number,
      lnz: number,
      r: number,
      g: number,
      b: number
    ) => {
      const wnx = rotNX(lnx, lnz);
      const wnz = rotNZ(lnx, lnz);
      const i0 = pushVert(toWorldX(x0, z0), cy + y0, toWorldZ(x0, z0), wnx, lny, wnz, r, g, b);
      const i1 = pushVert(toWorldX(x1, z1), cy + y1, toWorldZ(x1, z1), wnx, lny, wnz, r, g, b);
      const i2 = pushVert(toWorldX(x2, z2), cy + y2, toWorldZ(x2, z2), wnx, lny, wnz, r, g, b);
      indices.push(i0, i1, i2);
    };

    tmpCol.setHex(wallHex);
    const wr = tmpCol.r;
    const wg = tmpCol.g;
    const wb = tmpCol.b;

    // 4 exterior walls (skip unseen bottom face!)
    pushQuad(-hw, 0, hd, hw, 0, hd, hw, h, hd, -hw, h, hd, 0, 0, 1, wr, wg, wb); // +Z front
    pushQuad(hw, 0, -hd, -hw, 0, -hd, -hw, h, -hd, hw, h, -hd, 0, 0, -1, wr, wg, wb); // -Z back
    pushQuad(hw, 0, hd, hw, 0, -hd, hw, h, -hd, hw, h, hd, 1, 0, 0, wr, wg, wb); // +X right
    pushQuad(-hw, 0, -hd, -hw, 0, hd, -hw, h, hd, -hw, h, -hd, -1, 0, 0, wr, wg, wb); // -X left

    tmpCol.setHex(roofHex);
    const rr = tmpCol.r;
    const rg = tmpCol.g;
    const rb = tmpCol.b;

    if (withGable && ridgeH > 0.05) {
      const rw = hw + 0.24;
      const rd = hd + 0.28;
      const yPeak = h + ridgeH;
      const nLen = Math.hypot(ridgeH, rd);
      const snY = rd / nLen;
      const snZ = ridgeH / nLen;
      // Pitched gable roof slopes (+Z & -Z) + gable end triangles (+X & -X)
      pushQuad(-rw, h, rd, rw, h, rd, rw, yPeak, 0, -rw, yPeak, 0, 0, snY, snZ, rr, rg, rb);
      pushQuad(rw, h, -rd, -rw, h, -rd, -rw, yPeak, 0, rw, yPeak, 0, 0, snY, -snZ, rr, rg, rb);
      pushTri(rw, h, rd, rw, h, -rd, rw, yPeak, 0, 1, 0, 0, wr, wg, wb);
      pushTri(-rw, h, -rd, -rw, h, rd, -rw, yPeak, 0, -1, 0, 0, wr, wg, wb);
    } else {
      // Flat roof cap
      pushQuad(-hw, h, hd, hw, h, hd, hw, h, -hd, -hw, h, -hd, 0, 1, 0, rr, rg, rb);
    }
  };

  for (let i = 0; i < townParent.children.length; i++) {
    const child = townParent.children[i];
    const lm = child.userData?.lodMeta as
      | { width: number; depth: number; height: number; wallHex: number; roofHex: number }
      | undefined;
    if (lm) {
      const ridgeH = Math.min(1.65, Math.max(0.85, lm.depth * 0.14));
      emitBoxAndGable(
        child.position.x,
        child.position.y,
        child.position.z,
        child.rotation.y,
        lm.width,
        lm.height,
        lm.depth,
        lm.wallHex,
        lm.roofHex,
        true,
        ridgeH
      );
      continue;
    }

    const parts = child.userData?.slodParts as TownSlodPartSpec[] | undefined;
    if (parts) {
      const cosY = Math.cos(child.rotation.y);
      const sinY = Math.sin(child.rotation.y);
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        const px = child.position.x + part.dx * cosY + part.dz * sinY;
        const py = child.position.y + part.dy;
        const pz = child.position.z - part.dx * sinY + part.dz * cosY;
        emitBoxAndGable(
          px,
          py,
          pz,
          child.rotation.y,
          part.w,
          part.h,
          part.d,
          part.wallHex,
          part.roofHex ?? part.wallHex,
          Boolean(part.gable),
          part.ridgeH ?? 1.2
        );
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(
    vertCount > 65535
      ? new THREE.BufferAttribute(new Uint32Array(indices), 1)
      : new THREE.BufferAttribute(new Uint16Array(indices), 1)
  );
  geo.computeBoundingSphere();

  const slodMesh = new THREE.Mesh(geo, slodMat);
  slodMesh.name = `${name}_SLOD`;
  slodMesh.castShadow = false;
  slodMesh.receiveShadow = false;
  slodMesh.matrixAutoUpdate = false;
  slodMesh.updateMatrix();
  slodMesh.visible = false;

  const bs = geo.boundingSphere;
  return {
    name,
    cx: bs ? bs.center.x : 0,
    cy: bs ? bs.center.y : 0,
    cz: bs ? bs.center.z : 0,
    radius: bs ? Math.max(25, bs.radius) : 90,
    slodMesh,
    detailObjects: [townParent],
  };
}

export function createFrontierWorld(
  scene: THREE.Scene,
  textures: ProceduralTextureSet
): FrontierWorld {
  const group = new THREE.Group();
  const colliders = new ColliderRegistry();
  const hitchPoints: HitchPoint[] = [];
  const indoorZones: IndoorZone[] = [];
  const designatedShops: DesignatedShopInfo[] = [];
  const cardTables: CardTableSpot[] = [];

  // Crisp painted wooden exterior signboard texture for Designated Livery Stables
  const createLiverySignTexture = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#382416';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#c89b5a';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.fillStyle = '#f2dec0';
    ctx.font = 'bold 42px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LIVERY STABLE', 256, 52);
    ctx.fillStyle = '#d4a664';
    ctx.font = 'bold 20px Georgia, serif';
    ctx.fillText('HORSES · TACK · SADDLERY', 256, 94);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  const liverySignTex = createLiverySignTexture();

  const registerDesignatedShop = (
    id: string,
    town: string,
    shopKind: DesignatedShopKind,
    shopName: string,
    x: number,
    z: number,
    rotY: number,
    depth: number
  ) => {
    const doorOff = depth * 0.5;
    const doorX = Number((x + doorOff * Math.sin(rotY)).toFixed(2));
    const doorZ = Number((z + doorOff * Math.cos(rotY)).toFixed(2));
    designatedShops.push({ id, town, shopKind, shopName, x, z, doorX, doorZ });
  };
  const barberPoles: THREE.Mesh[] = [];
  const relics: FrontierRelic[] = [];
  const virtualLights: VirtualPointLight[] = [];
  const lightRig = new PooledPointLightRig(group, 4);
  const culler = new BehindCameraCuller();

  // Sky, Sun, Moon & Advanced Multi-Light Rig
  const { mesh: skyDome, uniforms: skyUniforms } = createSkyDome();
  group.add(skyDome);

  const sunDiscMat = new THREE.MeshBasicMaterial({
    color: '#fff2cc',
    fog: false,
    depthWrite: false,
    depthTest: false,
    transparent: true,
    opacity: 1,
  });
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(36, 16, 12), sunDiscMat);
  sunDisc.renderOrder = -999;
  sunDisc.frustumCulled = false;
  group.add(sunDisc);

  const moonDiscMat = new THREE.MeshBasicMaterial({
    color: '#dce8fa',
    fog: false,
    depthWrite: false,
    depthTest: false,
    transparent: true,
    opacity: 0,
  });
  const moonDisc = new THREE.Mesh(new THREE.SphereGeometry(29, 16, 12), moonDiscMat);
  moonDisc.renderOrder = -999;
  moonDisc.frustumCulled = false;
  group.add(moonDisc);

  const sunLight = new THREE.DirectionalLight('#fff5e0', 3.0);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 520;
  sunLight.shadow.camera.left = -95;
  sunLight.shadow.camera.right = 95;
  sunLight.shadow.camera.top = 95;
  sunLight.shadow.camera.bottom = -95;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  group.add(sunLight);
  group.add(sunLight.target);

  // Secondary Desert-Floor Radiosity Bounce Light (gives dimensional photorealistic fill in shadows!)
  const bounceLight = new THREE.DirectionalLight('#d9b089', 0.55);
  group.add(bounceLight);
  group.add(bounceLight.target);

  const hemiLight = new THREE.HemisphereLight('#9ec6eb', '#6b533e', 1.05);
  group.add(hemiLight);

  const ambientLight = new THREE.AmbientLight('#495970', 0.24);
  group.add(ambientLight);

  scene.fog = new THREE.FogExp2(0xb8d2e6, 0.00095);

  const weatherSystem = new FrontierWeather(scene);

  // Terrain (8x8 = 64 Seamless Chunks) + Hollow Creek Water + Simulated Flowing River Water Particles
  const {
    terrainGroup,
    terrainMat,
    chunks: terrainChunks,
    gridHeights: terrainGridHeights,
    segs: terrainSegs,
    stride: terrainStride,
    step: terrainStep,
    halfWorld: terrainHalfWorld,
    syncTerrainChunks,
  } = buildTerrainMesh(textures);
  const distTexLodUniforms = createDistanceTextureLodUniforms();
  applyDistanceTextureLod(terrainMat, distTexLodUniforms);

  // Zero-Overlap Road Bridge Terrain Benching: smoothly lower any coarse terrain mesh vertex poking through
  // bridge decks or abutment approaches across EVERY river crossing (keeps terrainGridHeights & groundHeightAt in lockstep!)
  {
    let bridgeBenched = false;
    for (let iz = 0; iz <= terrainSegs; iz++) {
      const vz = -terrainHalfWorld + iz * terrainStep;
      const rowOff = iz * terrainStride;
      for (let ix = 0; ix <= terrainSegs; ix++) {
        const vx = -terrainHalfWorld + ix * terrainStep;
        const i = rowOff + ix;
        let maxAllowedY = Infinity;
        for (let bi = 0; bi < RIVER_BRIDGES.length; bi++) {
          const b = RIVER_BRIDGES[bi];
          const dx = vx - b.x;
          const dz = vz - b.z;
          const maxR = b.halfLen + 11.5;
          if (dx * dx + dz * dz > maxR * maxR) continue;
          const localX = dx * b.cosNeg - dz * b.sinNeg;
          const localZ = dx * b.sinNeg + dz * b.cosNeg;
          const absX = Math.abs(localX);
          const absZ = Math.abs(localZ);
          if (absX > b.halfLen + 8.5 || absZ > b.halfW + 10.5) continue;
          const clampedX = Math.min(b.halfLen, absX);
          const deckY = b.baseY + Math.cos((clampedX / b.halfLen) * Math.PI * 0.5) * b.archH;
          const sideTaper = THREE.MathUtils.smoothstep(absZ, b.halfW + 1.8, b.halfW + 10.5) * 4.2;
          if (absX <= b.halfLen - 1.5) {
            // Underneath interior bridge span: keep terrain well below timber deck & stringers
            const limit = deckY - 0.55 + sideTaper;
            if (limit < maxAllowedY) maxAllowedY = limit;
          } else {
            // At abutment ends & approach lips: keep dirt smoothly flush just below wooden approach ramps (zero clipping!)
            const endTaper = THREE.MathUtils.smoothstep(absX, b.halfLen + 2.2, b.halfLen + 8.5) * 2.4;
            const limit = b.baseY - 0.1 + sideTaper + endTaper;
            if (limit < maxAllowedY) maxAllowedY = limit;
          }
        }
        if (maxAllowedY < Infinity && terrainGridHeights[i] > maxAllowedY) {
          terrainGridHeights[i] = maxAllowedY;
          bridgeBenched = true;
        }
      }
    }
    if (bridgeBenched) {
      syncTerrainChunks();
    }
  }
  group.add(terrainGroup);

  const { mesh: waterMesh, uniforms: waterUniforms } = buildWaterMesh(textures);
  group.add(waterMesh);
  let waterRippleCursor = 0;
  const addWaterRipple = (x: number, z: number, strength = 1.0) => {
    const slot = waterUniforms.uRipples.value[waterRippleCursor];
    waterRippleCursor = (waterRippleCursor + 1) & 7;
    slot.set(x, z, waterUniforms.uWaterTime.value, Math.max(0.05, Math.min(2.5, strength)));
  };

  const riverWaterFx = buildRiverWaterParticles();
  group.add(riverWaterFx.group);

  // Shared hyper-realistic PBR materials (with distance-based texture mipmap LOD & normal fade!)
  const woodMat = applyDistanceTextureLod(
    new THREE.MeshStandardMaterial({
      map: textures.woodPlank,
      normalMap: textures.woodPlankNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.84,
    }),
    distTexLodUniforms
  );
  const woodDarkMat = applyDistanceTextureLod(
    new THREE.MeshStandardMaterial({
      map: textures.woodDark,
      normalMap: textures.woodPlankNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.88,
    }),
    distTexLodUniforms
  );
  const roofMat = applyDistanceTextureLod(
    new THREE.MeshStandardMaterial({
      color: '#34271f',
      normalMap: textures.woodPlankNormal,
      roughness: 0.9,
    }),
    distTexLodUniforms
  );
  const sandstoneMat = applyDistanceTextureLod(
    new THREE.MeshStandardMaterial({
      map: textures.sandstone,
      normalMap: textures.sandstoneNormal,
      normalScale: new THREE.Vector2(1.45, 1.45),
      roughness: 0.9,
    }),
    distTexLodUniforms
  );
  const tentMat = new THREE.MeshStandardMaterial({
    map: textures.canvasTent,
    roughness: 0.88,
    side: THREE.DoubleSide,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    map: textures.rustIron,
    roughness: 0.48,
    metalness: 0.78,
  });
  const windowGlowMat = new THREE.MeshStandardMaterial({
    color: '#ffd592',
    emissive: new THREE.Color('#e08b36'),
    emissiveIntensity: 0.95,
    roughness: 0.25,
  });
  const crateMat = new THREE.MeshStandardMaterial({
    map: textures.woodPlank,
    color: '#b08b66',
    roughness: 0.86,
  });

  // =========================================================================
  // LANDMARK 1: CINDER RIDGE CAMP (-680, 560)
  // =========================================================================
  const campGroup = new THREE.Group();
  const campX = -340 + REGION_SHIFT.cinder_ridge[0];
  const campZ = 290 + REGION_SHIFT.cinder_ridge[1];
  const campY = groundHeightAt(campX, campZ);

  // Campfire high-poly stone ring + bark logs + sculpted flame
  const campfirePos = new THREE.Vector3(campX, campY, campZ);
  const stoneGeo = createSculptedBoulder(0.24, 2, 1.8);
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#58514b', roughness: 0.95 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const st = new THREE.Mesh(stoneGeo, stoneMat);
    st.position.set(campX + Math.cos(a) * 0.84, campY + 0.14, campZ + Math.sin(a) * 0.84);
    st.rotation.y = a * 1.7;
    st.scale.set(1.1, 0.72, 1.0);
    campGroup.add(st);
  }
  const logGeo = new THREE.CylinderGeometry(0.08, 0.095, 1.2, 18);
  for (let i = 0; i < 4; i++) {
    const log = new THREE.Mesh(logGeo, woodDarkMat);
    log.position.set(campX, campY + 0.18, campZ);
    log.rotation.z = Math.PI / 2 - 0.2;
    log.rotation.y = (i * Math.PI) / 4;
    campGroup.add(log);
  }
  const campfireFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.84, 20, 6),
    new THREE.MeshBasicMaterial({ color: '#ff8a2b' })
  );
  campfireFlame.position.set(campX, campY + 0.48, campZ);
  campGroup.add(campfireFlame);

  const campfireLight = new THREE.PointLight('#ff8432', 5.2, 22, 1.6);
  campfireLight.position.set(campX, campY + 1.05, campZ);
  campGroup.add(campfireLight);
  colliders.addCircle(campX, campZ, 1.15, 'campfire');

  // Canvas A-Frame Tent
  const tentGroup = new THREE.Group();
  const tx = campX - 5.4;
  const tz = campZ + 3.2;
  tentGroup.position.set(tx, groundHeightAt(tx, tz), tz);
  tentGroup.rotation.y = 0.65;
  const tentShape = new THREE.ConeGeometry(2.6, 2.5, 4);
  tentShape.rotateY(Math.PI / 4);
  const tentMesh = new THREE.Mesh(tentShape, tentMat);
  tentMesh.scale.set(1.05, 1.0, 1.45);
  tentMesh.position.y = 1.25;
  tentMesh.castShadow = true;
  tentMesh.receiveShadow = true;
  tentGroup.add(tentMesh);
  const ridgePole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.1, 6), woodDarkMat);
  ridgePole.rotation.x = Math.PI / 2;
  ridgePole.position.set(0, 2.32, 0);
  tentGroup.add(ridgePole);
  campGroup.add(tentGroup);
  colliders.addCircle(tx, tz, 2.5, 'tent');

  // Log seating & supply crates
  const bench = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 2.6, 8), woodDarkMat);
  bench.rotation.z = Math.PI / 2;
  bench.rotation.y = -0.5;
  bench.position.set(campX + 2.4, groundHeightAt(campX + 2.4, campZ + 1.8) + 0.22, campZ + 1.8);
  bench.castShadow = true;
  campGroup.add(bench);

  const crate1 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.78, 0.95), crateMat);
  crate1.position.set(campX - 2.6, groundHeightAt(campX - 2.6, campZ - 2.8) + 0.38, campZ - 2.8);
  crate1.rotation.y = 0.4;
  crate1.castShadow = true;
  campGroup.add(crate1);

  // Camp Hitching Post
  campGroup.add(createHitchingPost(woodDarkMat, campX + 6.5, campZ - 4.5, -0.45, colliders));
  hitchPoints.push({ x: campX + 6.5, z: campZ - 4.5, label: 'Cinder Ridge Hitching Post' });
  group.add(campGroup);

  // =========================================================================
  // LANDMARK 2: HOLLOW CREEK CROSSING & ALL FRONTIER RIVER ROAD BRIDGES!
  // =========================================================================
  const creekGroup = new THREE.Group();
  for (let bi = 0; bi < RIVER_BRIDGES.length; bi++) {
    const bDef = RIVER_BRIDGES[bi];
    const bridgeGroup = new THREE.Group();
    const bRotY = -bDef.angle;
    bridgeGroup.position.set(bDef.x, 0, bDef.z);
    bridgeGroup.rotation.y = bRotY;

    const bridgeLen = bDef.halfLen * 2;
    const deckW = bDef.halfW * 2; // Full walkable/rideable deck width matching bridgeDeckHeightAt!
    const railVisualZ = bDef.halfW + 0.14; // Strictly outside the full road deck width!
    const plankCount = Math.max(26, Math.round(bridgeLen / 1.38));
    const plankStep = bridgeLen / plankCount;
    const archHeightAt = (lx: number) =>
      bDef.baseY + Math.cos((Math.min(bDef.halfLen, Math.abs(lx)) / bDef.halfLen) * Math.PI * 0.5) * bDef.archH;

    // 1. Smoothly tilted arched timber plank deck spanning cleanly bank-to-bank (top surface +0.03m proud of bridgeDeckHeightAt)
    for (let i = 0; i < plankCount; i++) {
      const t = i / (plankCount - 1) - 0.5;
      const lx = t * bridgeLen;
      const deckY = archHeightAt(lx);
      const yPrev = archHeightAt(lx - 0.65);
      const yNext = archHeightAt(lx + 0.65);
      const slopeAng = Math.atan2(yNext - yPrev, 1.3);
      const plank = new THREE.Mesh(new THREE.BoxGeometry(plankStep * 0.98, 0.28, deckW), woodMat);
      plank.position.set(lx, deckY - 0.11, 0);
      plank.rotation.z = slopeAng;
      plank.receiveShadow = true;
      plank.castShadow = true;
      bridgeGroup.add(plank);
    }

    // 2. Smooth sloped timber approach ramps & solid end abutment sills at BOTH ends (zero dirt floor clipping!)
    const rampLen = 3.4;
    const rampDrop = 0.36;
    const rampPitch = Math.atan2(rampDrop, rampLen);
    for (const endSign of [-1, 1]) {
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(rampLen, 0.26, deckW + 0.16), woodMat);
      ramp.position.set(endSign * (bDef.halfLen + rampLen * 0.46), bDef.baseY - 0.11 - rampDrop * 0.48, 0);
      ramp.rotation.z = -endSign * rampPitch;
      ramp.receiveShadow = true;
      ramp.castShadow = true;
      bridgeGroup.add(ramp);

      // Sturdy timber abutment sill beam tucked cleanly beneath the approach seam
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.35, deckW + 0.7), woodDarkMat);
      sill.position.set(endSign * (bDef.halfLen + 0.15), bDef.baseY - 0.78, 0);
      sill.castShadow = true;
      sill.receiveShadow = true;
      bridgeGroup.add(sill);
    }

    // 3. Twin longitudinal deck support stringers & continuous arch-following side railings along OUTER edges
    const railSegs = 8;
    const railSegLen = bridgeLen / railSegs;
    for (const side of [-railVisualZ, railVisualZ]) {
      for (let s = 0; s < railSegs; s++) {
        const x0 = -bDef.halfLen + s * railSegLen;
        const x1 = x0 + railSegLen;
        const y0 = archHeightAt(x0);
        const y1 = archHeightAt(x1);
        const segLen = Math.hypot(x1 - x0, y1 - y0) + 0.16;
        const segAng = Math.atan2(y1 - y0, x1 - x0);

        // Top handrail
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.18, 0.18), woodDarkMat);
        topRail.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 1.12, side);
        topRail.rotation.z = segAng;
        topRail.castShadow = true;
        bridgeGroup.add(topRail);

        // Mid safety rail
        const midRail = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.12, 0.14), woodDarkMat);
        midRail.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 0.58, side);
        midRail.rotation.z = segAng;
        bridgeGroup.add(midRail);

        // Structural under-deck stringer beam
        const stringer = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.36, 0.32), woodDarkMat);
        stringer.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 - 0.34, side * 0.96);
        stringer.rotation.z = segAng;
        stringer.castShadow = true;
        bridgeGroup.add(stringer);
      }
    }

    // 4. Railing vertical posts above deck + wide-spaced riverbed piers leaving a generous central swim channel!
    const postHalfCount = Math.max(4, Math.round(bDef.halfLen / 5.2));
    for (let i = -postHalfCount; i <= postHalfCount; i++) {
      const lx = (i / postHalfCount) * (bDef.halfLen - 0.35);
      const topY = archHeightAt(lx);
      for (const side of [-railVisualZ, railVisualZ]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.38, 0.22), woodDarkMat);
        post.position.set(lx, topY + 0.58, side);
        post.castShadow = true;
        bridgeGroup.add(post);
      }
    }

    // Structural underwater support pilings ONLY at outer banks & +/-0.55 halfLen (wide open center bay for swimming!)
    const pierFracs = [-0.94, -0.55, 0.55, 0.94];
    for (let pi = 0; pi < pierFracs.length; pi++) {
      const lx = pierFracs[pi] * bDef.halfLen;
      const topY = archHeightAt(lx);
      const pilingH = topY + 1.8;
      for (const side of [-railVisualZ, railVisualZ]) {
        const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, pilingH, 10), woodDarkMat);
        piling.position.set(lx, pilingH * 0.5 - 1.9, side);
        piling.castShadow = true;
        bridgeGroup.add(piling);
      }
    }

    mergeStaticGroupByMaterial(bridgeGroup);
    creekGroup.add(bridgeGroup);

    // 5. Audited oriented colliders:
    // - Side rail colliders sit STRICTLY along the OUTER railing edges (+/-(halfW + 0.35)), leaving the ENTIRE road deck width
    //   cleanly walkable/rideable with ZERO invisible blocking boxes across the deck!
    // - Vertical bounds [baseY - 0.25 .. baseY + archH + 2.4] keep riders safely on deck while letting players & horses
    //   swim cleanly underneath the bridge span in Hollow Creek!
    const bCos = Math.cos(bRotY);
    const bSin = Math.sin(bRotY);
    const outerColliderZ = bDef.halfW + 0.35;
    for (const side of [-outerColliderZ, outerColliderZ]) {
      const rx = bDef.x + side * bSin;
      const rz = bDef.z + side * bCos;
      colliders.addBox(
        rx,
        rz,
        bridgeLen - 0.8,
        0.36,
        bRotY,
        'bridge_railing',
        bDef.baseY + bDef.archH + 2.4,
        bDef.baseY - 0.25
      );
    }
    // Underwater pier colliders strictly on the outer edges at the wide-spaced river piers (never above deck!)
    for (const frac of [-0.55, 0.55]) {
      const lx = frac * bDef.halfLen;
      for (const lz of [-outerColliderZ, outerColliderZ]) {
        const px = bDef.x + lx * bCos + lz * bSin;
        const pz = bDef.z - lx * bSin + lz * bCos;
        colliders.addBox(px, pz, 0.48, 0.48, bRotY, 'bridge_piling', bDef.baseY - 0.65);
      }
    }
  }

  // Stranded / Broken Homesteader Stagecoach on NE creek bank
  const coachGroup = new THREE.Group();
  const scX = -82 + REGION_SHIFT.hollow_creek[0];
  const scZ = 95 + REGION_SHIFT.hollow_creek[1];
  coachGroup.position.set(scX, groundHeightAt(scX, scZ), scZ);
  coachGroup.rotation.y = 0.72;
  coachGroup.rotation.z = 0.22; // tilted with broken axle!
  const coachBody = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 2.1, 2.0),
    new THREE.MeshStandardMaterial({ color: '#6b291e', roughness: 0.76 })
  );
  coachBody.position.set(0, 1.85, 0);
  coachBody.castShadow = true;
  coachGroup.add(coachBody);
  const coachRoof = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.2, 2.2), woodDarkMat);
  coachRoof.position.set(0, 2.95, 0);
  coachGroup.add(coachRoof);
  // Detailed 14-spoke high-poly frontier stagecoach wheels
  const coachBrassMat = new THREE.MeshStandardMaterial({ color: '#d4a359', roughness: 0.3, metalness: 0.85 });
  const makeSpokedWheel = () =>
    buildHighPolySpokedWheel(0.75, 0.055, 14, woodDarkMat, ironMat, coachBrassMat);
  for (const [wx, wz] of [
    [-1.4, -1.1],
    [1.4, -1.1],
    [-1.4, 1.1],
  ]) {
    const w = makeSpokedWheel();
    w.position.set(wx, 0.78, wz);
    coachGroup.add(w);
  }
  // Detached broken spoked wheel lying on the dirt
  const brokenWheel = makeSpokedWheel();
  brokenWheel.rotation.x = Math.PI / 2;
  brokenWheel.position.set(2.8, 0.12, 2.1);
  coachGroup.add(brokenWheel);
  creekGroup.add(coachGroup);
  colliders.addBox(scX, scZ, 4.2, 2.6, 0.72, 'stagecoach');

  // High-Poly Homesteader NPCs (Elena & Mateo Morales) beside the stagecoach (with full legs & boots!)
  const makeSettler = (sx: number, sz: number, coatColor: string) => {
    const p = new THREE.Group();
    p.position.set(sx, groundHeightAt(sx, sz), sz);
    const cMat = new THREE.MeshStandardMaterial({ color: coatColor, roughness: 0.86 });
    const legMat = new THREE.MeshStandardMaterial({ color: '#332e2c', roughness: 0.88 });
    const bootMat = new THREE.MeshStandardMaterial({ color: '#1d140e', roughness: 0.6 });
    for (const lx of [-0.11, 0.11]) {
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.44, 10, 16), legMat);
      thigh.position.set(lx, 0.62, 0);
      thigh.castShadow = true;
      const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.064, 0.36, 16), bootMat);
      boot.position.set(lx, 0.18, 0);
      boot.castShadow = true;
      p.add(thigh, boot);
    }
    const torso = new THREE.Mesh(createSculptedTorso(0.22, 0.18, 0.24, 0.66, 28), cMat);
    torso.position.y = 0.9;
    torso.castShadow = true;
    const head = new THREE.Mesh(
      createSculptedHumanHead(0.145, 26),
      new THREE.MeshStandardMaterial({ color: '#c89b78', roughness: 0.72 })
    );
    head.position.y = 1.66;
    const { brimGeo, crownGeo } = createPinchedStetsonHat(0.32, 0.15, 0.16, 32);
    const brim = new THREE.Mesh(brimGeo, woodDarkMat);
    brim.position.y = 1.77;
    const crown = new THREE.Mesh(crownGeo, woodDarkMat);
    crown.position.y = 1.77;
    p.add(torso, head, brim, crown);
    return p;
  };
  creekGroup.add(makeSettler(scX - 2.6, scZ + 2.4, '#4e5f58'));
  creekGroup.add(makeSettler(scX - 3.6, scZ + 1.5, '#7a5743'));
  group.add(creekGroup);

  // =========================================================================
  // LANDMARK 3: DRYBONE GULCH (115, -35)
  // =========================================================================
  const townGroup = new THREE.Group();
  const townBaseY = groundHeightAt(115, -35);

  const addTownBuilding = (
    x: number,
    z: number,
    rotY: number,
    opts: Parameters<typeof buildWesternBuilding>[0],
    lantern = true
  ) => {
    const b = buildWesternBuilding(opts);
    const y = groundHeightAt(x, z);
    b.position.set(x, y - 0.1, z);
    b.rotation.y = rotY;
    townGroup.add(b);
    colliders.addBox(x, z, opts.width + 0.6, opts.depth + (opts.hasPorch ? 2.6 : 0.4), rotY, 'building');

    if (lantern) {
      const fx = Math.sin(rotY) * (opts.depth * 0.5 + 2.4);
      const fz = Math.cos(rotY) * (opts.depth * 0.5 + 2.4);
      virtualLights.push({
        x: x + fx,
        y: y + 3.1,
        z: z + fz,
        color: 0xffaa4c,
        baseIntensity: 1.4,
        distance: 18,
        decay: 1.7,
        isNightLantern: true,
        phase: virtualLights.length * 2.1,
      });
    }
  };

  // West side of Main Street: WALKABLE INDOOR RED MESA SALOON (with Card Table & Piano!)
  townGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Red Mesa Saloon',
      kind: 'saloon',
      x: 98.5,
      z: -31,
      rotY: Math.PI / 2,
      width: 14,
      depth: 10.5,
      height: 5.4,
      falseFrontExtra: 2.3,
      twoStory: true,
      signTexture: textures.signSaloon,
      textures,
      colliders,
      indoorZones,
      virtualLights,
      cardTables,
    })
  );
  // Walkable Gilded Razor Hair Saloon & Barber (West-South of Main Street!)
  townGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Gilded Razor Hair Saloon',
      kind: 'barber',
      x: 98.5,
      z: -12,
      rotY: Math.PI / 2,
      width: 10.5,
      depth: 8.8,
      height: 4.6,
      falseFrontExtra: 1.7,
      signTexture: textures.signBarber,
      textures,
      colliders,
      indoorZones,
      virtualLights,
      barberPoles,
    })
  );
  addTownBuilding(
    99,
    -52,
    Math.PI / 2,
    {
      width: 9.5,
      depth: 8,
      height: 4.4,
      falseFrontExtra: 1.7,
      hasPorch: true,
      signTexture: textures.signSheriff,
      woodMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    },
    true
  );
  // Territory Bank (North-West of Drybone Main Street)
  addTownBuilding(
    99,
    -70,
    Math.PI / 2,
    {
      width: 11.5,
      depth: 9.0,
      height: 5.4,
      falseFrontExtra: 2.0,
      hasPorch: true,
      twoStory: true,
      signTexture: textures.signBank,
      woodMat: new THREE.MeshStandardMaterial({
        map: textures.stoneMasonry,
        normalMap: textures.stoneMasonryNormal,
        roughness: 0.88,
      }),
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    },
    true
  );
  // DESIGNATED SHOP #1: Drybone Gunsmith (Walkable Safe-Zone Interior, South-West Main Street)
  townGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Drybone Gunsmith',
      kind: 'gunsmith',
      x: 99,
      z: 6,
      rotY: Math.PI / 2,
      width: 10.2,
      depth: 8.4,
      height: 4.6,
      falseFrontExtra: 1.6,
      isShop: true,
      shopKind: 'gunsmith',
      shopName: 'Drybone Gunsmith',
      signTexture: textures.signGunsmith,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );
  registerDesignatedShop('shop_drybone_gunsmith', 'Drybone Gulch', 'gunsmith', 'Drybone Gunsmith', 99, 6, Math.PI / 2, 8.4);

  // East side of Main Street: WALKABLE INDOOR DUSTY TRAILS INN (facing West, rotY = -PI/2)
  townGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Dusty Trails Inn',
      kind: 'inn',
      x: 131.5,
      z: -36,
      rotY: -Math.PI / 2,
      width: 12.5,
      depth: 10.2,
      height: 5.0,
      falseFrontExtra: 2.0,
      twoStory: true,
      signTexture: textures.signInn,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );
  // DESIGNATED SHOP #2: Drybone General Store (Walkable Safe-Zone Interior, East Main Street)
  townGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Drybone General Store',
      kind: 'general',
      x: 132,
      z: -55,
      rotY: -Math.PI / 2,
      width: 10.6,
      depth: 8.4,
      height: 4.6,
      falseFrontExtra: 1.6,
      isShop: true,
      shopKind: 'general',
      shopName: 'Drybone General Store',
      signTexture: textures.signStore,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );
  registerDesignatedShop('shop_drybone_general', 'Drybone Gulch', 'general', 'Drybone General Store', 132, -55, -Math.PI / 2, 8.4);
  // Drybone Blacksmith Forge (North-East block)
  addTownBuilding(
    132,
    -72,
    -Math.PI / 2,
    {
      width: 9.2,
      depth: 8.0,
      height: 4.3,
      falseFrontExtra: 1.3,
      hasPorch: true,
      signTexture: textures.signBlacksmith,
      woodMat: woodDarkMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    },
    true
  );
  // Stables barn (East-south)
  addTownBuilding(
    132,
    -14,
    -Math.PI / 2,
    {
      width: 10.5,
      depth: 8.5,
      height: 5.0,
      falseFrontExtra: 1.1,
      hasPorch: false,
      woodMat: woodDarkMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    },
    false
  );
  // Second Rancher Boarding Cabin (South-East)
  addTownBuilding(
    132,
    6,
    -Math.PI / 2,
    {
      width: 9.8,
      depth: 7.8,
      height: 4.5,
      falseFrontExtra: 1.4,
      hasPorch: true,
      woodMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    },
    false
  );

  // Drybone Water Tower (North-East corner)
  const wtX = 134;
  const wtZ = -58;
  const wtY = groundHeightAt(wtX, wtZ);
  const wtGroup = new THREE.Group();
  wtGroup.position.set(wtX, wtY, wtZ);
  for (const [lx, lz] of [
    [-1.7, -1.7],
    [1.7, -1.7],
    [-1.7, 1.7],
    [1.7, 1.7],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.32, 7.2, 0.32), woodDarkMat);
    leg.position.set(lx, 3.6, lz);
    leg.castShadow = true;
    wtGroup.add(leg);
  }
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.75, 4.2, 36), woodMat);
  tank.position.y = 9.0;
  tank.castShadow = true;
  wtGroup.add(tank);
  for (let h = 0; h < 4; h++) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(2.74 - h * 0.02, 0.045, 12, 40), ironMat);
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = 7.4 + h * 1.05;
    wtGroup.add(hoop);
  }
  const tankRoof = new THREE.Mesh(new THREE.ConeGeometry(3.02, 1.95, 36), roofMat);
  tankRoof.position.y = 12.0;
  tankRoof.castShadow = true;
  wtGroup.add(tankRoof);
  wtGroup.userData.slodParts = [
    { dx: 0, dy: 0, dz: 0, w: 3.6, h: 7.0, d: 3.6, wallHex: 0x4f3625, roofHex: 0x4f3625 },
    {
      dx: 0,
      dy: 6.9,
      dz: 0,
      w: 5.5,
      h: 4.3,
      d: 5.5,
      wallHex: 0x865d41,
      roofHex: 0x34271f,
      gable: true,
      ridgeH: 1.9,
    },
  ] satisfies TownSlodPartSpec[];
  townGroup.add(wtGroup);
  colliders.addCircle(wtX, wtZ, 2.9, 'water_tower');

  // Town Hitching Posts (Saloon front & Stables)
  townGroup.add(createHitchingPost(woodDarkMat, 107.6, -29, Math.PI / 2, colliders));
  hitchPoints.push({ x: 107.6, z: -29, label: 'Red Mesa Saloon Hitching Rail' });
  townGroup.add(createHitchingPost(woodDarkMat, 124.2, -16, Math.PI / 2, colliders));
  hitchPoints.push({ x: 124.2, z: -16, label: 'Drybone Stables Hitching Rail' });

  // Corral split-rail fence near stables
  for (let i = 0; i < 4; i++) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.14, 0.14), woodDarkMat);
    rail.position.set(130 + i * 3.8, townBaseY + 1.0, -5);
    townGroup.add(rail);
  }

  // =========================================================================
  // DRYBONE GULCH 5x EXPANSION: WEST MARKET AVE, TOWN SQUARE, NORTH/SOUTH BLOCKS & RAIL AVE
  // =========================================================================
  // Second Walkable Saloon ("Iron Spur Saloon") & Walkable "Western Star Inn" on West Market Ave!
  townGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Iron Spur Saloon',
      kind: 'saloon',
      x: 46,
      z: -32,
      rotY: Math.PI / 2,
      width: 13.5,
      depth: 10.2,
      height: 5.2,
      falseFrontExtra: 2.1,
      twoStory: true,
      signTexture: textures.signSaloon,
      textures,
      colliders,
      indoorZones,
      virtualLights,
      cardTables,
    })
  );
  townGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Western Star Inn',
      kind: 'inn',
      x: 46,
      z: -12,
      rotY: Math.PI / 2,
      width: 12.2,
      depth: 9.8,
      height: 5.0,
      falseFrontExtra: 1.9,
      twoStory: true,
      signTexture: textures.signInn,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );

  const dryboneExtraBuildings: [number, number, number, number, number, boolean, THREE.Texture | undefined, boolean][] = [
    // North Main Street Extension
    [99, -92, Math.PI / 2, 10.5, 8.2, true, textures.signInn, false],
    [99, -110, Math.PI / 2, 10.0, 8.0, false, textures.signStore, true],
    [132, -92, -Math.PI / 2, 10.8, 8.4, false, textures.signBlacksmith, true],
    [132, -110, -Math.PI / 2, 10.0, 8.0, true, textures.signDepot, false],
    // South Main Street Extension
    [99, 26, Math.PI / 2, 10.2, 8.2, false, textures.signStore, false],
    [99, 44, Math.PI / 2, 10.6, 8.4, true, textures.signBank, false],
    [132, 26, -Math.PI / 2, 10.4, 8.0, false, textures.signGunsmith, true],
    [132, 44, -Math.PI / 2, 10.2, 8.2, false, textures.signBlacksmith, false],
    // West Market Avenue (West side, facing East)
    [46, -92, Math.PI / 2, 10.4, 8.2, true, textures.signStore, false],
    [46, -72, Math.PI / 2, 10.0, 8.0, false, textures.signGunsmith, true],
    [46, -52, Math.PI / 2, 10.8, 8.4, true, textures.signBank, false],
    [46, 12, Math.PI / 2, 10.2, 8.0, false, textures.signBlacksmith, true],
    [46, 32, Math.PI / 2, 10.6, 8.4, true, textures.signStore, false],
    [46, 52, Math.PI / 2, 10.0, 8.0, false, undefined, false],
    // West Market Avenue (East side flanking Town Square, facing West)
    [76, -92, -Math.PI / 2, 10.2, 8.0, false, textures.signAssay, false],
    [76, -72, -Math.PI / 2, 10.4, 8.2, true, textures.signStore, true],
    [76, 12, -Math.PI / 2, 10.0, 8.0, false, textures.signGunsmith, false],
    [76, 32, -Math.PI / 2, 10.5, 8.2, true, textures.signInn, false],
    [76, 52, -Math.PI / 2, 10.0, 8.0, false, undefined, true],
    // East Rail Avenue facing West toward Main Street & connecting to Drybone Station
    [160, -70, -Math.PI / 2, 10.2, 8.0, false, textures.signDepot, true],
    [160, -48, -Math.PI / 2, 10.8, 8.2, false, textures.signStore, false],
    [160, -18, -Math.PI / 2, 10.4, 8.0, false, textures.signBlacksmith, true],
    [160, 8, -Math.PI / 2, 10.2, 8.0, false, textures.signStore, false],
    [160, 32, -Math.PI / 2, 10.6, 8.4, false, undefined, true],
  ];
  for (let i = 0; i < dryboneExtraBuildings.length; i++) {
    const [bx, bz, brot, bw, bd, twoSt, bsign, dark] = dryboneExtraBuildings[i];
    addTownBuilding(
      bx,
      bz,
      brot,
      {
        width: bw,
        depth: bd,
        height: twoSt ? 5.2 : 4.5,
        falseFrontExtra: twoSt ? 1.9 : 1.5,
        hasPorch: true,
        twoStory: twoSt,
        signTexture: bsign,
        woodMat: dark ? woodDarkMat : woodMat,
        woodDarkMat,
        roofMat,
        windowMat: windowGlowMat,
      },
      i % 3 === 0
    );
  }

  // Drybone Central Town Square Octagonal Gazebo & Gathering Benches at (74, -30)
  const sqX = 74;
  const sqZ = -30;
  const sqY = groundHeightAt(sqX, sqZ);
  const gazebo = new THREE.Group();
  gazebo.position.set(sqX, sqY, sqZ);
  const gazFloor = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.7, 0.55, 8), woodDarkMat);
  gazFloor.position.y = 0.28;
  gazFloor.receiveShadow = true;
  const gazRoof = new THREE.Mesh(new THREE.ConeGeometry(5.1, 2.2, 8), roofMat);
  gazRoof.position.y = 4.65;
  gazRoof.castShadow = true;
  gazebo.add(gazFloor, gazRoof);
  for (let p = 0; p < 8; p++) {
    const a = (p / 8) * Math.PI * 2;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 3.4, 14), woodMat);
    col.position.set(Math.cos(a) * 3.9, 2.1, Math.sin(a) * 3.9);
    col.castShadow = true;
    gazebo.add(col);
  }
  gazebo.userData.slodParts = [
    {
      dx: 0,
      dy: 0.2,
      dz: 0,
      w: 8.2,
      h: 3.8,
      d: 8.2,
      wallHex: 0x7a563b,
      roofHex: 0x34271f,
      gable: true,
      ridgeH: 2.0,
    },
  ] satisfies TownSlodPartSpec[];
  townGroup.add(gazebo);
  colliders.addCircle(sqX, sqZ, 4.3, 'gazebo');
  townGroup.add(createHitchingPost(woodDarkMat, 56, -30, Math.PI / 2, colliders));
  hitchPoints.push({ x: 56, z: -30, label: 'Iron Spur Saloon Hitching Rail' });

  // =========================================================================
  // ORGANIC NON-GRID TOWN DRESSING: COVERED WAGONS, ANGLED HOMESTEADS, BARRELS, TROUGHS & LAMPS!
  // =========================================================================
  const lampGlobeMat = new THREE.MeshStandardMaterial({
    color: '#ffe09c',
    emissive: new THREE.Color('#ffaa44'),
    emissiveIntensity: 1.4,
  });
  const waterTroughMat = new THREE.MeshStandardMaterial({ color: '#385d63', roughness: 0.18, metalness: 0.35 });
  const barrelGeo = createLatheProfile(
    [
      [0.32, 0.0],
      [0.38, 0.28],
      [0.39, 0.48],
      [0.38, 0.68],
      [0.32, 0.95],
    ],
    20
  );

  const addConestogaWagon = (parent: THREE.Group, wx: number, wz: number, wrot: number) => {
    const wg = new THREE.Group();
    const wy = groundHeightAt(wx, wz);
    wg.position.set(wx, wy, wz);
    wg.rotation.y = wrot;
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.72, 4.2), woodDarkMat);
    bed.position.y = 1.15;
    bed.castShadow = true;
    const canopy = new THREE.Mesh(
      new THREE.CylinderGeometry(1.12, 1.15, 4.1, 24, 1, true, -Math.PI * 0.5, Math.PI),
      tentMat
    );
    canopy.rotation.x = Math.PI / 2;
    canopy.position.y = 1.55;
    canopy.castShadow = true;
    wg.add(bed, canopy);
    for (const [ox, oz] of [
      [-1.12, -1.35],
      [1.12, -1.35],
      [-1.12, 1.35],
      [1.12, 1.35],
    ]) {
      const wheel = buildHighPolySpokedWheel(0.68, 0.048, 12, woodDarkMat, ironMat, coachBrassMat);
      wheel.rotation.y = Math.PI / 2;
      wheel.position.set(ox, 0.7, oz);
      wg.add(wheel);
    }
    mergeStaticGroupByMaterial(wg);
    parent.add(wg);
    colliders.addBox(wx, wz, 2.5, 4.5, wrot, 'wagon');
  };

  const addTownPropCluster = (parent: THREE.Group, px: number, pz: number, rot: number, withLamp = true) => {
    const pg = new THREE.Group();
    const py = groundHeightAt(px, pz);
    pg.position.set(px, py, pz);
    pg.rotation.y = rot;
    // Wooden horse water trough
    const trough = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.62, 0.78), woodDarkMat);
    trough.position.set(0, 0.31, 0);
    trough.castShadow = true;
    const tWater = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.62), waterTroughMat);
    tWater.rotation.x = -Math.PI / 2;
    tWater.position.set(0, 0.58, 0);
    pg.add(trough, tWater);
    // Stacked whiskey barrels & crate
    for (const [bx, bz] of [
      [-1.55, 0.15],
      [-1.15, -0.45],
    ]) {
      const bar = new THREE.Mesh(barrelGeo, woodMat);
      bar.position.set(bx, 0, bz);
      bar.castShadow = true;
      pg.add(bar);
    }
    const cr = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.76, 0.82), crateMat);
    cr.position.set(1.5, 0.38, -0.1);
    cr.rotation.y = 0.35;
    cr.castShadow = true;
    pg.add(cr);
    if (withLamp) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 3.6, 14), ironMat);
      post.position.set(1.85, 1.8, 0.45);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12), lampGlobeMat);
      globe.position.set(1.85, 3.7, 0.45);
      pg.add(post, globe);
    }
    mergeStaticGroupByMaterial(pg);
    parent.add(pg);
  };

  // Organic Canted & Diagonal Homestead Cabins filling Drybone Gulch's corners, plazas & outer curves!
  const dryboneOrganicHouses: [number, number, number, number, number, boolean][] = [
    [82, -116, 0.42, 8.8, 7.2, false],
    [35, -108, 1.18, 9.2, 7.6, true],
    [32, -62, 1.85, 8.6, 7.0, false],
    [33, -18, 1.32, 9.0, 7.4, true],
    [35, 38, 0.88, 8.8, 7.2, false],
    [72, 66, -0.35, 9.6, 7.8, false],
    [96, 62, 0.28, 8.6, 7.0, true],
    [146, 58, -0.52, 9.2, 7.5, false],
    [164, -92, -1.15, 8.8, 7.2, true],
    [86, -54, -0.45, 7.8, 6.6, false], // diagonal square corner shop!
    [86, -8, 0.48, 8.0, 6.8, true],   // angled corner cottage facing Town Square!
  ];
  for (const [hx, hz, hrot, hw, hd, dark] of dryboneOrganicHouses) {
    addTownBuilding(
      hx,
      hz,
      hrot,
      {
        width: hw,
        depth: hd,
        height: 4.2,
        falseFrontExtra: 1.2,
        hasPorch: true,
        woodMat: dark ? woodDarkMat : woodMat,
        woodDarkMat,
        roofMat,
        windowMat: windowGlowMat,
      },
      false
    );
  }
  addConestogaWagon(townGroup, 84, -36, 0.55);
  addConestogaWagon(townGroup, 108, 36, -0.35);
  addConestogaWagon(townGroup, 148, -12, 0.18);
  addConestogaWagon(townGroup, 58, -82, 0.72);
  addTownPropCluster(townGroup, 107, -42, Math.PI / 2, true);
  addTownPropCluster(townGroup, 123, -24, -Math.PI / 2, true);
  addTownPropCluster(townGroup, 64, -22, 0.3, true);
  addTownPropCluster(townGroup, 114, 24, 0.1, true);
  addTownPropCluster(townGroup, 146, -52, -0.2, true);

  group.add(townGroup);

  // =========================================================================
  // EXPANDED TOWN 2: COPPER WELLS ALPINE MINING TOWN (shifted NW!)
  // =========================================================================
  const [CW_DX, CW_DZ] = REGION_SHIFT.copper_wells;
  const copperGroup = new THREE.Group();
  // Walkable Indoor Copperhead Tavern (Card Table + Animated Pianist!)
  copperGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Copperhead Tavern',
      kind: 'saloon',
      x: -256 + CW_DX,
      z: -154 + CW_DZ,
      rotY: Math.PI / 2,
      width: 13.0,
      depth: 10.0,
      height: 5.0,
      falseFrontExtra: 1.9,
      signTexture: textures.signCopperTavern,
      textures,
      colliders,
      indoorZones,
      virtualLights,
      cardTables,
    })
  );
  // Walkable Pine Ridge Boarding Inn
  copperGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Pine Ridge Inn',
      kind: 'inn',
      x: -256 + CW_DX,
      z: -135 + CW_DZ,
      rotY: Math.PI / 2,
      width: 11.8,
      depth: 9.6,
      height: 4.8,
      falseFrontExtra: 1.8,
      signTexture: textures.signInn,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );
  // Walkable Mountain Hair Saloon & Barber
  copperGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Copper Wells Hair Saloon',
      kind: 'barber',
      x: -222 + CW_DX,
      z: -135 + CW_DZ,
      rotY: -Math.PI / 2,
      width: 10.2,
      depth: 8.6,
      height: 4.5,
      falseFrontExtra: 1.6,
      signTexture: textures.signBarber,
      textures,
      colliders,
      indoorZones,
      virtualLights,
      barberPoles,
    })
  );

  // DESIGNATED SHOP #3: Copper Wells Livery Stable (Walkable Safe-Zone Interior)
  copperGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Copper Wells Livery Stable',
      kind: 'stable',
      x: -222 + CW_DX,
      z: -116 + CW_DZ,
      rotY: -Math.PI / 2,
      width: 11.0,
      depth: 8.6,
      height: 4.6,
      falseFrontExtra: 1.6,
      isShop: true,
      shopKind: 'stable',
      shopName: 'Copper Wells Livery Stable',
      signTexture: liverySignTex,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );
  registerDesignatedShop(
    'shop_copper_stable',
    'Copper Wells',
    'stable',
    'Copper Wells Livery Stable',
    -222 + CW_DX,
    -116 + CW_DZ,
    -Math.PI / 2,
    8.6
  );

  // DESIGNATED SHOP #4: Copper Wells General Provisions (Walkable Safe-Zone Interior)
  copperGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Copper Wells General Provisions',
      kind: 'general',
      x: -222 + CW_DX,
      z: -173 + CW_DZ,
      rotY: -Math.PI / 2,
      width: 10.6,
      depth: 8.4,
      height: 4.6,
      falseFrontExtra: 1.6,
      isShop: true,
      shopKind: 'general',
      shopName: 'Copper Wells General Provisions',
      signTexture: textures.signStore,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );
  registerDesignatedShop(
    'shop_copper_general',
    'Copper Wells',
    'general',
    'Copper Wells General Provisions',
    -222 + CW_DX,
    -173 + CW_DZ,
    -Math.PI / 2,
    8.4
  );

  // Assay Office & Blacksmith Forge
  const copperExtras: [number, number, number, THREE.Texture | undefined, boolean][] = [
    [-222, -154, -Math.PI / 2, textures.signAssay, true],
    [-256, -116, Math.PI / 2, textures.signBlacksmith, false],
  ];
  for (const [rcx, rcz, crot, csign, dark] of copperExtras) {
    const cx = rcx + CW_DX;
    const cz = rcz + CW_DZ;
    const b = buildWesternBuilding({
      width: 10.2,
      depth: 8.0,
      height: 4.5,
      falseFrontExtra: 1.6,
      hasPorch: true,
      signTexture: csign,
      woodMat: dark ? woodDarkMat : woodMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    });
    b.position.set(cx, groundHeightAt(cx, cz) - 0.1, cz);
    b.rotation.y = crot;
    copperGroup.add(b);
    colliders.addBox(cx, cz, 10.6, 10.5, crot, 'building');
  }

  // Timber Sawmill Log Stacks
  for (let l = 0; l < 5; l++) {
    const log = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.34, 6.2, 8),
      new THREE.MeshStandardMaterial({ map: textures.pineBark, roughness: 0.92 })
    );
    log.rotation.z = Math.PI / 2;
    const lx = -241 + CW_DX;
    const lz = -184 + CW_DZ;
    log.position.set(lx, groundHeightAt(lx, lz) + 0.32 + Math.floor(l / 3) * 0.55, lz + (l % 3) * 0.68);
    log.castShadow = true;
    copperGroup.add(log);
  }

  // Dual Timber Mining Headframe Towers
  for (const [rhfX, rhfZ] of [
    [-264, -178],
    [-248, -192],
  ]) {
    const hfX = rhfX + CW_DX;
    const hfZ = rhfZ + CW_DZ;
    const hfY = groundHeightAt(hfX, hfZ);
    const headframe = new THREE.Group();
    headframe.position.set(hfX, hfY, hfZ);
    for (const [lx, lz] of [
      [-2.0, -2.0],
      [2.0, -2.0],
      [-2.0, 2.0],
      [2.0, 2.0],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, 11.5, 0.35), woodDarkMat);
      leg.position.set(lx * 0.72, 5.6, lz * 0.72);
      leg.rotation.x = lz > 0 ? -0.14 : 0.14;
      leg.rotation.z = lx > 0 ? 0.14 : -0.14;
      leg.castShadow = true;
      headframe.add(leg);
    }
    const pulleyWheel = buildHighPolySpokedWheel(1.1, 0.1, 10, ironMat, ironMat, woodDarkMat);
    pulleyWheel.position.set(0, 10.8, 0);
    headframe.add(pulleyWheel);
    headframe.userData.slodParts = [
      { dx: 0, dy: 0, dz: 0, w: 3.4, h: 11.4, d: 3.4, wallHex: 0x523929, roofHex: 0x34271f },
    ] satisfies TownSlodPartSpec[];
    copperGroup.add(headframe);
    colliders.addCircle(hfX, hfZ, 3.1, 'headframe');
  }

  copperGroup.add(createHitchingPost(woodDarkMat, -246 + CW_DX, -150 + CW_DZ, Math.PI / 2, colliders));
  hitchPoints.push({ x: -246 + CW_DX, z: -150 + CW_DZ, label: 'Copperhead Tavern Hitching Rail' });

  // =========================================================================
  // COPPER WELLS 5x EXPANSION: EAST TIMBER BLVD, SMELTER QUARTER & SOUTH MINERS' PLAZA
  // =========================================================================
  copperGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Timberline Saloon',
      kind: 'saloon',
      x: -152 + CW_DX,
      z: -138 + CW_DZ,
      rotY: -Math.PI / 2,
      width: 13.0,
      depth: 10.0,
      height: 5.0,
      falseFrontExtra: 1.9,
      signTexture: textures.signCopperTavern,
      textures,
      colliders,
      indoorZones,
      virtualLights,
      cardTables,
    })
  );
  copperGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Mountain View Inn',
      kind: 'inn',
      x: -152 + CW_DX,
      z: -116 + CW_DZ,
      rotY: -Math.PI / 2,
      width: 11.8,
      depth: 9.6,
      height: 4.8,
      falseFrontExtra: 1.8,
      signTexture: textures.signInn,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );

  const copperExpanded: [number, number, number, THREE.Texture | undefined, boolean, boolean][] = [
    // South Mine Row Extension
    [-256, -96, Math.PI / 2, textures.signStore, true, false],
    [-256, -76, Math.PI / 2, textures.signBlacksmith, false, false],
    [-256, -56, Math.PI / 2, textures.signInn, true, true],
    [-222, -96, -Math.PI / 2, textures.signAssay, false, false],
    [-222, -76, -Math.PI / 2, textures.signGunsmith, true, false],
    [-222, -56, -Math.PI / 2, textures.signStore, false, true],
    // East Timber & Smelter Boulevard
    [-152, -162, -Math.PI / 2, textures.signAssay, true, false],
    [-152, -94, -Math.PI / 2, textures.signBlacksmith, false, false],
    [-152, -72, -Math.PI / 2, textures.signStore, true, true],
    [-152, -52, -Math.PI / 2, undefined, false, false],
    [-190, -162, Math.PI / 2, textures.signStore, false, false],
    [-190, -138, Math.PI / 2, textures.signGunsmith, true, true],
    [-190, -94, Math.PI / 2, textures.signBlacksmith, true, false],
    [-190, -72, Math.PI / 2, textures.signAssay, false, false],
    [-190, -52, Math.PI / 2, undefined, true, false],
    // West Foothill Miner Cabins
    [-290, -158, Math.PI / 2, undefined, true, false],
    [-290, -134, Math.PI / 2, textures.signStore, false, false],
    [-290, -110, Math.PI / 2, undefined, true, false],
    [-290, -86, Math.PI / 2, textures.signBlacksmith, false, false],
    [-290, -64, Math.PI / 2, undefined, true, false],
  ];
  for (const [rcx, rcz, crot, csign, dark, twoSt] of copperExpanded) {
    const cx = rcx + CW_DX;
    const cz = rcz + CW_DZ;
    const b = buildWesternBuilding({
      width: 10.2,
      depth: 8.0,
      height: twoSt ? 5.1 : 4.5,
      falseFrontExtra: twoSt ? 1.8 : 1.5,
      hasPorch: true,
      twoStory: twoSt,
      signTexture: csign,
      woodMat: dark ? woodDarkMat : woodMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    });
    b.position.set(cx, groundHeightAt(cx, cz) - 0.1, cz);
    b.rotation.y = crot;
    copperGroup.add(b);
    colliders.addBox(cx, cz, 10.6, 10.5, crot, 'building');
  }
  copperGroup.add(createHitchingPost(woodDarkMat, -162 + CW_DX, -136 + CW_DZ, Math.PI / 2, colliders));
  hitchPoints.push({ x: -162 + CW_DX, z: -136 + CW_DZ, label: 'Timberline Saloon Hitching Rail' });

  // Organic Angled Alpine Cabins, Covered Wagons & Logging Props around Copper Wells!
  const copperOrganicCabins: [number, number, number, boolean][] = [
    [-208, -180, 0.46, true],
    [-176, -182, -0.38, false],
    [-138, -148, -1.25, true],
    [-138, -96, -1.85, false],
    [-172, -38, 2.85, true],
    [-212, -40, -2.7, false],
    [-264, -42, 2.55, true],
    [-304, -98, 1.18, false],
    [-206, -118, -0.52, true], // angled central cross-lane timber cabin!
  ];
  for (const [rhx, rhz, hrot, dark] of copperOrganicCabins) {
    const hx = rhx + CW_DX;
    const hz = rhz + CW_DZ;
    const cab = buildWesternBuilding({
      width: 8.6,
      depth: 7.0,
      height: 4.1,
      falseFrontExtra: 1.0,
      hasPorch: true,
      woodMat: dark ? woodDarkMat : woodMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    });
    const hy = groundHeightAt(hx, hz);
    cab.position.set(hx, hy - 0.1, hz);
    cab.rotation.y = hrot;
    copperGroup.add(cab);
    colliders.addBox(hx, hz, 9.0, 9.2, hrot, 'building');
  }
  addConestogaWagon(copperGroup, -206 + CW_DX, -150 + CW_DZ, 0.62);
  addConestogaWagon(copperGroup, -172 + CW_DX, -82 + CW_DZ, -0.44);
  addConestogaWagon(copperGroup, -242 + CW_DX, -62 + CW_DZ, 0.35);
  addTownPropCluster(copperGroup, -234 + CW_DX, -144 + CW_DZ, 0.2, true);
  addTownPropCluster(copperGroup, -168 + CW_DX, -128 + CW_DZ, -0.35, true);
  addTownPropCluster(copperGroup, -242 + CW_DX, -92 + CW_DZ, 0.15, true);

  group.add(copperGroup);

  // =========================================================================
  // EXPANDED TOWN 3: SILVER SPUR ADOBE DESERT PUEBLO & PLAZA (shifted SE!)
  // =========================================================================
  const [SS_DX, SS_DZ] = REGION_SHIFT.silver_spur;
  const silverGroup = new THREE.Group();
  const adobeMat = applyDistanceTextureLod(
    new THREE.MeshStandardMaterial({
      map: textures.adobePlaster,
      normalMap: textures.adobePlasterNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.9,
    }),
    distTexLodUniforms
  );
  const masonryMat = applyDistanceTextureLod(
    new THREE.MeshStandardMaterial({
      map: textures.stoneMasonry,
      normalMap: textures.stoneMasonryNormal,
      roughness: 0.92,
    }),
    distTexLodUniforms
  );

  // Walkable Indoor Adobe Silver Spur Inn
  silverGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Silver Spur Inn',
      kind: 'inn',
      x: 226 + SS_DX,
      z: 214 + SS_DZ,
      rotY: Math.PI / 2,
      width: 13.5,
      depth: 10.5,
      height: 5.0,
      falseFrontExtra: 1.8,
      adobeStyle: true,
      signTexture: textures.signSilverCantina,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );

  // Walkable Adobe El Sol Cantina (Card Table + Animated Pianist!)
  silverGroup.add(
    buildWalkableInteriorBuilding({
      name: 'El Sol Cantina',
      kind: 'saloon',
      x: 266 + SS_DX,
      z: 214 + SS_DZ,
      rotY: -Math.PI / 2,
      width: 13.2,
      depth: 10.0,
      height: 5.0,
      falseFrontExtra: 1.8,
      adobeStyle: true,
      signTexture: textures.signSaloon,
      textures,
      colliders,
      indoorZones,
      virtualLights,
      cardTables,
    })
  );

  // DESIGNATED SHOP #6: Silver Spur Barber & Bathhouse (Walkable Adobe Safe-Zone Interior!)
  silverGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Silver Spur Barber & Bathhouse',
      kind: 'barber',
      x: 226 + SS_DX,
      z: 233 + SS_DZ,
      rotY: Math.PI / 2,
      width: 10.5,
      depth: 8.8,
      height: 4.6,
      falseFrontExtra: 1.5,
      adobeStyle: true,
      isShop: true,
      shopKind: 'barber',
      shopName: 'Silver Spur Barber & Bathhouse',
      signTexture: textures.signBarber,
      textures,
      colliders,
      indoorZones,
      virtualLights,
      barberPoles,
    })
  );
  registerDesignatedShop(
    'shop_silver_barber',
    'Silver Spur',
    'barber',
    'Silver Spur Barber & Bathhouse',
    226 + SS_DX,
    233 + SS_DZ,
    Math.PI / 2,
    8.8
  );

  // DESIGNATED SHOP #5: Silver Spur Gunsmith (Walkable Adobe Safe-Zone Interior!)
  silverGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Silver Spur Gunsmith',
      kind: 'gunsmith',
      x: 266 + SS_DX,
      z: 195 + SS_DZ,
      rotY: -Math.PI / 2,
      width: 10.8,
      depth: 8.6,
      height: 4.6,
      falseFrontExtra: 1.5,
      adobeStyle: true,
      isShop: true,
      shopKind: 'gunsmith',
      shopName: 'Silver Spur Gunsmith',
      signTexture: textures.signGunsmith,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );
  registerDesignatedShop(
    'shop_silver_gunsmith',
    'Silver Spur',
    'gunsmith',
    'Silver Spur Gunsmith',
    266 + SS_DX,
    195 + SS_DZ,
    -Math.PI / 2,
    8.6
  );

  // Adobe Ranchero Store & Bank expanding the Pueblo Plaza
  for (const [rsx, rsz, srot, ssign] of [
    [266, 233, -Math.PI / 2, textures.signStore],
    [226, 195, Math.PI / 2, textures.signBank],
  ] as [number, number, number, THREE.Texture][]) {
    const sx = rsx + SS_DX;
    const sz = rsz + SS_DZ;
    const ab = buildWesternBuilding({
      width: 10.6,
      depth: 8.4,
      height: 4.6,
      falseFrontExtra: 1.4,
      hasPorch: true,
      signTexture: ssign,
      woodMat: adobeMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    });
    ab.position.set(sx, groundHeightAt(sx, sz) - 0.1, sz);
    ab.rotation.y = srot;
    silverGroup.add(ab);
    colliders.addBox(sx, sz, 11.0, 10.8, srot, 'building');
  }

  // Colorful Woven Market Canopy Stalls lining Silver Spur Plaza
  const stallColors = ['#a63a28', '#d4a359', '#31656b'];
  for (let m = 0; m < 3; m++) {
    const mx = 237 + m * 9 + SS_DX;
    const mz = 242 + SS_DZ;
    const my = groundHeightAt(mx, mz);
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.14, 2.8),
      new THREE.MeshStandardMaterial({ color: stallColors[m], roughness: 0.9 })
    );
    canopy.position.set(mx, my + 2.65, mz);
    canopy.rotation.x = 0.12;
    const table = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.95, 1.2), woodMat);
    table.position.set(mx, my + 0.48, mz);
    silverGroup.add(canopy, table);
    colliders.addBox(mx, mz, 3.5, 1.4, 0, 'stall');
  }

  // Twin-Bell Adobe Mission Church at north edge of Silver Spur Plaza
  const bellX = 246 + SS_DX;
  const bellZ = 180 + SS_DZ;
  const bellY = groundHeightAt(bellX, bellZ);
  const mission = new THREE.Group();
  mission.position.set(bellX, bellY, bellZ);
  const chapel = new THREE.Mesh(new THREE.BoxGeometry(11.0, 5.6, 12.5), adobeMat);
  chapel.position.y = 2.8;
  chapel.castShadow = true;
  chapel.receiveShadow = true;
  mission.add(chapel);
  for (const bx of [-3.4, 3.4]) {
    const belfry = new THREE.Mesh(new THREE.BoxGeometry(2.8, 5.2, 2.8), adobeMat);
    belfry.position.set(bx, 7.8, 4.2);
    belfry.castShadow = true;
    const bellGeo = createLatheProfile(
      [
        [0.58, 0.0],
        [0.44, 0.2],
        [0.34, 0.62],
        [0.18, 0.85],
        [0.06, 0.96],
      ],
      32
    );
    const brassBell = new THREE.Mesh(
      bellGeo,
      new THREE.MeshStandardMaterial({ color: '#cfa054', roughness: 0.3, metalness: 0.86 })
    );
    brassBell.position.set(bx, 7.6, 4.2);
    mission.add(belfry, brassBell);
  }
  mission.userData.slodParts = [
    {
      dx: 0,
      dy: 0,
      dz: 0,
      w: 11.0,
      h: 5.6,
      d: 12.5,
      wallHex: 0xc7a37e,
      roofHex: 0x5e3c29,
      gable: true,
      ridgeH: 1.1,
    },
    { dx: -3.4, dy: 5.2, dz: 4.2, w: 2.8, h: 5.2, d: 2.8, wallHex: 0xc7a37e, roofHex: 0xa6815c },
    { dx: 3.4, dy: 5.2, dz: 4.2, w: 2.8, h: 5.2, d: 2.8, wallHex: 0xc7a37e, roofHex: 0xa6815c },
  ] satisfies TownSlodPartSpec[];
  silverGroup.add(mission);
  colliders.addBox(bellX, bellZ, 11.4, 13.0, 0, 'mission');

  // High-Poly Stone Plaza Well in Center of Silver Spur
  const wellX = 246 + SS_DX;
  const wellZ = 215 + SS_DZ;
  const wellY = groundHeightAt(wellX, wellZ);
  const wellBase = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.28, 1.15, 32), masonryMat);
  wellBase.position.set(wellX, wellY + 0.56, wellZ);
  wellBase.castShadow = true;
  const wellRim = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.11, 14, 36), masonryMat);
  wellRim.rotation.x = Math.PI / 2;
  wellRim.position.set(wellX, wellY + 1.14, wellZ);
  const wellRoof = new THREE.Mesh(new THREE.ConeGeometry(1.68, 1.12, 32), roofMat);
  wellRoof.position.set(wellX, wellY + 2.9, wellZ);
  for (const px of [-1.05, 1.05]) {
    const wp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.75, 14), woodDarkMat);
    wp.position.set(wellX + px, wellY + 1.9, wellZ);
    silverGroup.add(wp);
  }
  const windlass = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.25, 16), woodDarkMat);
  windlass.rotation.z = Math.PI / 2;
  windlass.position.set(wellX, wellY + 1.72, wellZ);
  silverGroup.add(wellBase, wellRim, wellRoof, windlass);
  colliders.addCircle(wellX, wellZ, 1.35, 'well');

  silverGroup.add(createHitchingPost(woodDarkMat, 237 + SS_DX, 219 + SS_DZ, Math.PI / 2, colliders));
  hitchPoints.push({ x: 237 + SS_DX, z: 219 + SS_DZ, label: 'Silver Spur Inn Hitching Rail' });

  // =========================================================================
  // SILVER SPUR 5x EXPANSION: WEST GRAND MERCADO & NORTH HACIENDA BOULEVARD
  // =========================================================================
  silverGroup.add(
    buildWalkableInteriorBuilding({
      name: 'La Paloma Cantina',
      kind: 'saloon',
      x: 160 + SS_DX,
      z: 196 + SS_DZ,
      rotY: Math.PI / 2,
      width: 13.0,
      depth: 10.0,
      height: 5.0,
      falseFrontExtra: 1.8,
      adobeStyle: true,
      signTexture: textures.signSilverCantina,
      textures,
      colliders,
      indoorZones,
      virtualLights,
      cardTables,
    })
  );
  silverGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Posada del Sol Inn',
      kind: 'inn',
      x: 160 + SS_DX,
      z: 218 + SS_DZ,
      rotY: Math.PI / 2,
      width: 12.2,
      depth: 9.8,
      height: 4.9,
      falseFrontExtra: 1.7,
      adobeStyle: true,
      signTexture: textures.signInn,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );

  const silverExpanded: [number, number, number, THREE.Texture | undefined, boolean][] = [
    // West Mercado Avenue
    [160, 132, Math.PI / 2, textures.signStore, false],
    [160, 154, Math.PI / 2, textures.signBank, true],
    [160, 174, Math.PI / 2, textures.signGunsmith, false],
    [160, 238, Math.PI / 2, textures.signBlacksmith, false],
    [198, 132, -Math.PI / 2, textures.signStore, true],
    [198, 154, -Math.PI / 2, textures.signAssay, false],
    [198, 236, -Math.PI / 2, textures.signStore, false],
    // North Hacienda Boulevard
    [226, 154, Math.PI / 2, textures.signInn, true],
    [226, 130, Math.PI / 2, textures.signStore, false],
    [266, 154, -Math.PI / 2, textures.signBank, true],
    [266, 130, -Math.PI / 2, textures.signGunsmith, false],
    // East Pueblo Quarter
    [300, 142, -Math.PI / 2, textures.signStore, false],
    [300, 168, -Math.PI / 2, textures.signBlacksmith, false],
    [300, 195, -Math.PI / 2, textures.signInn, true],
    [300, 218, -Math.PI / 2, textures.signStore, false],
  ];
  for (const [rsx, rsz, srot, ssign, twoSt] of silverExpanded) {
    const sx = rsx + SS_DX;
    const sz = rsz + SS_DZ;
    const ab = buildWesternBuilding({
      width: 10.6,
      depth: 8.4,
      height: twoSt ? 5.2 : 4.6,
      falseFrontExtra: 1.4,
      hasPorch: true,
      twoStory: twoSt,
      signTexture: ssign,
      woodMat: adobeMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    });
    ab.position.set(sx, groundHeightAt(sx, sz) - 0.1, sz);
    ab.rotation.y = srot;
    silverGroup.add(ab);
    colliders.addBox(sx, sz, 11.0, 10.8, srot, 'building');
  }

  // Grand West Mercado Woven Market Stalls & Fountain Plaza
  for (let m = 0; m < 6; m++) {
    const row = Math.floor(m / 3);
    const col = m % 3;
    const mx = 178 + col * 9 + SS_DX;
    const mz = 174 + row * 16 + SS_DZ;
    const my = groundHeightAt(mx, mz);
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.14, 2.8),
      new THREE.MeshStandardMaterial({ color: stallColors[m % 3], roughness: 0.9 })
    );
    canopy.position.set(mx, my + 2.65, mz);
    canopy.rotation.x = 0.12;
    const table = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.95, 1.2), woodMat);
    table.position.set(mx, my + 0.48, mz);
    silverGroup.add(canopy, table);
    colliders.addBox(mx, mz, 3.5, 1.4, 0, 'stall');
  }
  silverGroup.add(createHitchingPost(woodDarkMat, 170 + SS_DX, 196 + SS_DZ, Math.PI / 2, colliders));
  hitchPoints.push({ x: 170 + SS_DX, z: 196 + SS_DZ, label: 'La Paloma Cantina Hitching Rail' });

  // Organic Angled Adobe Casitas, Desert Wagons & Plaza Props around Silver Spur!
  const silverOrganicCasitas: [number, number, number][] = [
    [150, 118, 0.62],
    [188, 116, -0.34],
    [246, 114, 0.25],
    [288, 120, -0.58],
    [312, 162, -1.28],
    [310, 232, -1.92],
    [212, 174, 0.48], // angled adobe courtyard house between plazas!
    [210, 206, -0.42],
    [152, 250, 1.15],
  ];
  for (const [rax, raz, arot] of silverOrganicCasitas) {
    const ax = rax + SS_DX;
    const az = raz + SS_DZ;
    const casita = buildWesternBuilding({
      width: 8.8,
      depth: 7.2,
      height: 4.2,
      falseFrontExtra: 1.0,
      hasPorch: true,
      woodMat: adobeMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    });
    const ay = groundHeightAt(ax, az);
    casita.position.set(ax, ay - 0.1, az);
    casita.rotation.y = arot;
    silverGroup.add(casita);
    colliders.addBox(ax, az, 9.2, 9.4, arot, 'building');
  }
  addConestogaWagon(silverGroup, 206 + SS_DX, 188 + SS_DZ, 0.45);
  addConestogaWagon(silverGroup, 278 + SS_DX, 182 + SS_DZ, -0.52);
  addConestogaWagon(silverGroup, 244 + SS_DX, 152 + SS_DZ, 0.22);
  addTownPropCluster(silverGroup, 236 + SS_DX, 202 + SS_DZ, 0.2, true);
  addTownPropCluster(silverGroup, 174 + SS_DX, 186 + SS_DZ, -0.4, true);
  addTownPropCluster(silverGroup, 254 + SS_DX, 228 + SS_DZ, 0.3, true);

  group.add(silverGroup);

  // =========================================================================
  // LANDMARK 4: GIANT 2x REDROCK CANYON & MESA (520, -430) — ZERO FLOATING ROCKS!
  // =========================================================================
  const [RR_DX, RR_DZ] = REGION_SHIFT.redrock_canyon;
  const canyonGroup = new THREE.Group();

  // Sample minimum terrain elevation across a rock formation's full flared base perimeter
  // so ZERO mesa buttes, arches, or boulders can EVER float over steep canyon slopes!
  const minTerrainAround = (cx: number, cz: number, rx: number, rz: number): number => {
    let minY = terrainHeightAt(cx, cz);
    for (const ring of [0.65, 1.15, 1.5]) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const h = terrainHeightAt(cx + Math.cos(a) * rx * ring, cz + Math.sin(a) * rz * ring);
        if (h < minY) minY = h;
      }
    }
    return minY;
  };

  // Monumental Towering Fluted Sandstone Mesa Buttes framing the 2x WIDER Redrock Canyon (center 980, -800)!
  // Placed well clear of both the wide canyon floor & the twin-track eastern rail sweep!
  const buttes: [number, number, number, number, number][] = [
    [825, -915, 42, 92, 36],
    [1155, -675, 46, 104, 40],
    [860, -610, 36, 74, 34],
    [1140, -965, 44, 96, 38],
    [710, -760, 40, 82, 36],
    [1005, -1085, 46, 108, 40],
    [1255, -815, 42, 88, 38],
    [785, -1040, 38, 78, 34],
    [645, -625, 34, 68, 32],
    [1235, -1095, 40, 86, 36],
  ];
  for (let bi = 0; bi < buttes.length; bi++) {
    const [bx, bz, rx, visH, rz] = buttes[bi];
    const centerY = terrainHeightAt(bx, bz);
    const minBaseY = minTerrainAround(bx, bz, rx, rz) - 28.0; // Deep 28m subterranean root (zero floating!)
    const topY = centerY + visH;
    const totalH = Math.max(visH + 30, topY - minBaseY);
    const butte = new THREE.Mesh(
      createFlutedMesaButte(rx * 0.72, rx, totalH, bi * 1.9 + 0.7),
      sandstoneMat
    );
    butte.position.set(bx, minBaseY + totalH * 0.5, bz);
    butte.scale.set(1, 1, rz / rx);
    butte.castShadow = true;
    butte.receiveShadow = true;
    canyonGroup.add(butte);
    colliders.addCircle(bx, bz, Math.max(rx, rz) * 1.24, 'mesa_butte');
  }

  // Dramatic 2x WIDER Sculpted Natural Redrock Canyon Arch spanning over the wide canyon floor near (973, -793)
  const archGroup = new THREE.Group();
  const archX = 288 + RR_DX;
  const archZ = -238 + RR_DZ;
  const archY = terrainHeightAt(archX, archZ);
  archGroup.position.set(archX, archY, archZ);
  archGroup.rotation.y = -Math.PI / 4;
  // Wide +-46m span with pillars plunging -40m underground so downhill slopes NEVER expose floating feet!
  const archCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-48.0, -40.0, 0),
    new THREE.Vector3(-45.5, -2.0, 0.4),
    new THREE.Vector3(-39.5, 28.0, 0.8),
    new THREE.Vector3(-20.5, 41.5, -0.5),
    new THREE.Vector3(0, 45.5, 0),
    new THREE.Vector3(20.5, 41.5, 0.5),
    new THREE.Vector3(39.5, 28.0, -0.8),
    new THREE.Vector3(45.5, -2.0, -0.4),
    new THREE.Vector3(48.0, -40.0, 0),
  ]);
  const archSpanGeo = new THREE.TubeGeometry(archCurve, 64, 6.4, 22, false);
  const aPos = archSpanGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < aPos.count; i++) {
    const ax = aPos.getX(i);
    const ay = aPos.getY(i);
    const az = aPos.getZ(i);
    const crag = 1 + Math.sin(ay * 0.45 + ax * 0.2) * 0.1 + Math.cos(az * 0.7 - ay * 0.4) * 0.08;
    aPos.setXYZ(i, ax, ay, az * crag * 1.18);
  }
  archSpanGeo.computeVertexNormals();
  const archMesh = new THREE.Mesh(archSpanGeo, sandstoneMat);
  archMesh.castShadow = true;
  archMesh.receiveShadow = true;
  archGroup.add(archMesh);
  canyonGroup.add(archGroup);
  // Exact rotated 2x-wider arch pillar colliders (+-45.5 * SQRT1_2 = +-32.17)
  colliders.addCircle(archX - 32.17, archZ - 32.17, 7.6, 'arch_pillar');
  colliders.addCircle(archX + 32.17, archZ + 32.17, 7.6, 'arch_pillar');

  // High-poly sculpted canyon cover boulders — deeply grounded on steep slopes (ZERO floating!)
  const ambushRocks: [number, number, number][] = [
    [282 + RR_DX, -252 + RR_DZ, 2.5],
    [308 + RR_DX, -236 + RR_DZ, 2.9],
    [302 + RR_DX, -260 + RR_DZ, 2.4],
    [291 + RR_DX, -225 + RR_DZ, 2.2],
    [1018, -834, 3.6],
    [945, -762, 3.3],
  ];
  for (let ri = 0; ri < ambushRocks.length; ri++) {
    const [rx, rz, rad] = ambushRocks[ri];
    const rock = new THREE.Mesh(createSculptedBoulder(rad, 4, ri * 2.3 + 1.1), sandstoneMat);
    const baseMinY = minTerrainAround(rx, rz, rad * 1.1, rad * 1.1);
    rock.position.set(rx, baseMinY + rad * 0.34, rz);
    rock.scale.set(1.25, 0.92, 1.05);
    rock.castShadow = true;
    rock.receiveShadow = true;
    canyonGroup.add(rock);
    colliders.addCircle(rx, rz, rad * 1.02, 'canyon_rock');
  }
  group.add(canyonGroup);

  // =========================================================================
  // LANDMARK 5: IRONWOOD RAIL DEPOT (810, -790) + TWIN-TRACK FRONTIER RAILWAY
  // =========================================================================
  const [IW_DX, IW_DZ] = REGION_SHIFT.ironwood_depot;
  const depotGroup = new THREE.Group();
  const depotCx = 420 + IW_DX;
  const depotCz = -420 + IW_DZ;
  const depotY = groundHeightAt(depotCx, depotCz);

  // Depot Station House seated right beside the grounded frontier rail loop
  const depotStation = buildWesternBuilding({
    width: 14,
    depth: 7.5,
    height: 4.8,
    falseFrontExtra: 1.5,
    hasPorch: true,
    signTexture: textures.signDepot,
    woodMat,
    woodDarkMat,
    roofMat,
    windowMat: windowGlowMat,
  });
  const dsX = 428 + IW_DX;
  const dsZ = -432 + IW_DZ;
  depotStation.position.set(dsX, groundHeightAt(dsX, dsZ) - 0.1, dsZ);
  depotStation.rotation.y = -0.35;
  depotGroup.add(depotStation);
  colliders.addBox(dsX, dsZ, 14.5, 10.2, -0.35, 'depot_station');

  virtualLights.push({
    x: 425 + IW_DX,
    y: depotY + 3.4,
    z: -426 + IW_DZ,
    color: 0xffaa4c,
    baseIntensity: 1.8,
    distance: 22,
    decay: 1.5,
    isNightLantern: true,
    phase: virtualLights.length * 2.1,
  });

  // Grounded Twin-Track Frontier Railway, Two Opposite-Direction 9-Car Express Trains & Giant Wrap-Around Stations!
  const railway = new FrontierRailway(scene, textures, colliders, virtualLights);

  // Zero-Overlap Railway Terrain Benching: smoothly lower any terrain vertex poking above the twin railway tracks
  // across +/-19m so hillside dirt NEVER clips across sleepers, rails, or gravel ballast anywhere on the 4.4km loop!
  {
    let modified = false;
    for (let iz = 0; iz <= terrainSegs; iz++) {
      const vz = -terrainHalfWorld + iz * terrainStep;
      const rowOff = iz * terrainStride;
      for (let ix = 0; ix <= terrainSegs; ix++) {
        const vx = -terrainHalfWorld + ix * terrainStep;
        const hit = railway.sampleTrackCenterY(vx, vz, 20.5);
        if (!hit || hit.isRiver) continue;
        const i = rowOff + ix;
        // Keep terrain cleanly below rail ballast across +/-12m, tapering smoothly out to 20.5m
        const shoulderAllowance = THREE.MathUtils.smoothstep(hit.dist, 12.0, 20.5) * 3.8;
        const maxGroundY = hit.railY - 0.16 + shoulderAllowance;
        if (terrainGridHeights[i] > maxGroundY) {
          terrainGridHeights[i] = maxGroundY;
          modified = true;
        }
      }
    }
    if (modified) {
      syncTerrainChunks();
    }
  }

  // Telegraph poles along depot approach
  for (let i = 0; i < 6; i++) {
    const px = 385 + IW_DX + i * 16;
    const pz = -395 + IW_DZ - i * 10;
    const py = groundHeightAt(px, pz);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 7.2, 6), woodDarkMat);
    pole.position.set(px, py + 3.6, pz);
    pole.castShadow = true;
    const cross = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 0.14), woodDarkMat);
    cross.position.set(px, py + 6.7, pz);
    depotGroup.add(pole, cross);
  }

  // Depot Hitching Post
  depotGroup.add(createHitchingPost(woodDarkMat, 412 + IW_DX, -424 + IW_DZ, 0.4, colliders));
  hitchPoints.push({ x: 412 + IW_DX, z: -424 + IW_DZ, label: 'Ironwood Depot Hitching Post' });
  group.add(depotGroup);

  // =========================================================================
  // IRONWOOD TOWN — SMALL RAILHEAD FRONTIER TOWN ON THE 36.0m PLATEAU NORTH OF IRONWOOD DEPOT!
  // =========================================================================
  const ironwoodTownGroup = new THREE.Group();
  const createIronwoodWelcomeSignTex = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#3a2518';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#c89b5a';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.fillStyle = '#f2dec0';
    ctx.font = 'bold 42px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('IRONWOOD TOWN', 256, 52);
    ctx.fillStyle = '#d4a664';
    ctx.font = 'bold 20px Georgia, serif';
    ctx.fillText('RAILHEAD SETTLEMENT  ·  EST. 1882', 256, 94);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  const ironwoodWelcomeTex = createIronwoodWelcomeSignTex();

  const addIronwoodBuilding = (
    bx: number,
    bz: number,
    rotY: number,
    width: number,
    depth: number,
    twoStory: boolean,
    darkWood: boolean,
    signTexture?: THREE.Texture,
    lantern = true
  ) => {
    const b = buildWesternBuilding({
      width,
      depth,
      height: twoStory ? 5.3 : 4.4,
      falseFrontExtra: twoStory ? 2.0 : 1.4,
      hasPorch: true,
      twoStory,
      signTexture,
      woodMat: darkWood ? woodDarkMat : woodMat,
      woodDarkMat,
      roofMat,
      windowMat: windowGlowMat,
    });
    const by = groundHeightAt(bx, bz);
    b.position.set(bx, by - 0.08, bz);
    b.rotation.y = rotY;
    ironwoodTownGroup.add(b);
    colliders.addBox(bx, bz, width + 0.5, depth + 2.5, rotY, 'building');

    if (lantern) {
      const fx = Math.sin(rotY) * (depth * 0.5 + 2.3);
      const fz = Math.cos(rotY) * (depth * 0.5 + 2.3);
      virtualLights.push({
        x: bx + fx,
        y: by + 3.15,
        z: bz + fz,
        color: 0xffaa4c,
        baseIntensity: 1.5,
        distance: 19,
        decay: 1.65,
        isNightLantern: true,
        phase: virtualLights.length * 1.9,
      });
    }
  };

  // North side of Ironwood Main Street (z = -1542), facing South (rotY = 0)
  addIronwoodBuilding(1424, -1566, 0, 9.0, 7.2, false, true, undefined, false); // Railworker Timber Cottage NW
  addIronwoodBuilding(1454, -1567, 0, 11.2, 8.4, false, true, textures.signDepot, true); // Timber & Freight Office
  addIronwoodBuilding(1484, -1568, 0, 14.5, 10.2, true, false, textures.signSaloon, true); // Ironwood Railroad Hotel & Saloon
  addIronwoodBuilding(1516, -1586, 0, 9.6, 7.6, false, false, undefined, true); // Railworker Timber Cottage N
  // DESIGNATED SHOP #7: Ironwood General Provisions (Walkable Safe-Zone Interior!)
  ironwoodTownGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Ironwood General Provisions',
      kind: 'general',
      x: 1546,
      z: -1567,
      rotY: 0,
      width: 11.6,
      depth: 8.6,
      height: 4.6,
      falseFrontExtra: 1.5,
      isShop: true,
      shopKind: 'general',
      shopName: 'Ironwood General Provisions',
      signTexture: textures.signStore,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );
  registerDesignatedShop(
    'shop_ironwood_general',
    'Ironwood Town',
    'general',
    'Ironwood General Provisions',
    1546,
    -1567,
    0,
    8.6
  );
  addIronwoodBuilding(1574, -1567, 0, 10.4, 8.2, false, true, textures.signSheriff, true); // Railroad Sheriff Outpost

  // South side of Ironwood Main Street, facing North (rotY = Math.PI), framing the x = 1520 Depot Connector Avenue!
  addIronwoodBuilding(1422, -1518, Math.PI, 8.8, 7.2, false, false, undefined, false); // Railworker Timber Cottage SW
  // DESIGNATED SHOP #8: Ironwood Livery Stable (Walkable Safe-Zone Interior!)
  ironwoodTownGroup.add(
    buildWalkableInteriorBuilding({
      name: 'Ironwood Livery Stable',
      kind: 'stable',
      x: 1450,
      z: -1517,
      rotY: Math.PI,
      width: 11.2,
      depth: 8.6,
      height: 4.6,
      falseFrontExtra: 1.5,
      isShop: true,
      shopKind: 'stable',
      shopName: 'Ironwood Livery Stable',
      signTexture: liverySignTex,
      textures,
      colliders,
      indoorZones,
      virtualLights,
    })
  );
  registerDesignatedShop(
    'shop_ironwood_stable',
    'Ironwood Town',
    'stable',
    'Ironwood Livery Stable',
    1450,
    -1517,
    Math.PI,
    8.6
  );
  addIronwoodBuilding(1480, -1516, Math.PI, 11.0, 8.4, false, true, textures.signBlacksmith, true); // Blacksmith & Wheelwright Forge
  addIronwoodBuilding(1546, -1516, Math.PI, 10.6, 8.4, true, false, textures.signInn, true); // Railworker Boarding House SE

  // Raised wooden boardwalks & stacked freight lumber yard (merged statically for minimal draw calls!)
  const iwDressing = new THREE.Group();
  const iwBaseY = groundHeightAt(1520, -1542);
  const iwBoardwalks: [number, number, number][] = [
    [1460, -1556.5, 86], // North West boardwalk
    [1560, -1556.5, 48], // North East boardwalk
    [1454, -1527.5, 78], // South West boardwalk
    [1546, -1527.5, 18], // South East boardwalk
  ];
  for (const [bwx, bwz, bwLen] of iwBoardwalks) {
    const walk = new THREE.Mesh(new THREE.BoxGeometry(bwLen, 0.24, 2.3), woodDarkMat);
    walk.position.set(bwx, iwBaseY + 0.12, bwz);
    walk.receiveShadow = true;
    iwDressing.add(walk);
  }
  // Stacked railhead pine timber & supply crates beside Freight Office (1436, -1553)
  const iwBarkMat = new THREE.MeshStandardMaterial({ map: textures.pineBark, roughness: 0.92 });
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 5.8, 8), iwBarkMat);
      log.rotation.z = Math.PI / 2;
      log.position.set(1436, iwBaseY + 0.26 + row * 0.44, -1553.8 + col * 0.56);
      log.castShadow = true;
      iwDressing.add(log);
    }
  }
  colliders.addBox(1436, -1553, 6.2, 2.5, 0, 'lumber_stack');
  for (const [cx, cz, s] of [
    [1441.5, -1554.5, 0.95],
    [1442.8, -1553.8, 0.82],
    [1487.5, -1526.2, 0.9],
  ]) {
    const cr = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.85, s), crateMat);
    cr.position.set(cx, iwBaseY + s * 0.42, cz);
    cr.rotation.y = cx * 0.3;
    cr.castShadow = true;
    iwDressing.add(cr);
  }
  mergeStaticGroupByMaterial(iwDressing);
  ironwoodTownGroup.add(iwDressing);

  // Overhead "IRONWOOD TOWN" Welcome Arch spanning cleanly outside the Depot Connector Road (x = 1512..1528)
  const iwArch = new THREE.Group();
  const archBaseY = groundHeightAt(1520, -1502);
  iwArch.position.set(1520, archBaseY, -1502);
  for (const px of [-8.0, 8.0]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 6.4, 10), woodDarkMat);
    post.position.set(px, 3.2, 0);
    post.castShadow = true;
    iwArch.add(post);
    colliders.addCircle(1520 + px, -1502, 0.35, 'welcome_arch');
  }
  const archBeam = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.36, 0.36), woodDarkMat);
  archBeam.position.set(0, 6.05, 0);
  archBeam.castShadow = true;
  iwArch.add(archBeam);
  const welcomeSignMat = new THREE.MeshStandardMaterial({ map: ironwoodWelcomeTex, roughness: 0.78 });
  const signFront = new THREE.Mesh(new THREE.BoxGeometry(8.8, 1.9, 0.16), welcomeSignMat);
  signFront.position.set(0, 5.2, 0);
  signFront.castShadow = true;
  iwArch.add(signFront);
  mergeStaticGroupByMaterial(iwArch);
  iwArch.userData.slodParts = [
    { dx: 0, dy: 4.3, dz: 0, w: 15.6, h: 2.1, d: 1.0, wallHex: 0x4b3324, roofHex: 0x34271f },
  ] satisfies TownSlodPartSpec[];
  ironwoodTownGroup.add(iwArch);
  virtualLights.push({
    x: 1520,
    y: archBaseY + 4.3,
    z: -1502,
    color: 0xffb357,
    baseIntensity: 1.5,
    distance: 18,
    decay: 1.6,
    isNightLantern: true,
    phase: virtualLights.length * 1.7,
  });

  // Ironwood Town Hitching Posts, Street Props & Parked Conestoga Supply Wagon
  ironwoodTownGroup.add(createHitchingPost(woodDarkMat, 1484, -1553, 0, colliders));
  hitchPoints.push({ x: 1484, z: -1553, label: 'Ironwood Railroad Hotel Hitching Rail' });
  ironwoodTownGroup.add(createHitchingPost(woodDarkMat, 1546, -1553, 0, colliders));
  hitchPoints.push({ x: 1546, z: -1553, label: 'Ironwood General Store Hitching Rail' });
  addTownPropCluster(ironwoodTownGroup, 1466, -1553.5, 0, true);
  addTownPropCluster(ironwoodTownGroup, 1532, -1553.5, 0, true);
  addTownPropCluster(ironwoodTownGroup, 1466, -1529.5, Math.PI, true);
  addConestogaWagon(ironwoodTownGroup, 1406, -1534, 0.22);

  group.add(ironwoodTownGroup);

  // =========================================================================
  // INSTANCED NATURE: PINE FORESTS, SAGEBRUSH & FRONTIER BOULDERS
  // =========================================================================
  const rand = seededRandom(18990412);
  const dummy = new THREE.Object3D();

  // 1. Instanced Organic Ponderosa Pines — 10x Denser Timberwolf & Mountain Forests (16,500 trees, >=58% high-quality transparent!)
  const inAnyTown = (x: number, z: number): boolean =>
    (x > 26 && x < 176 && z > -126 && z < 70) || // Drybone Gulch
    (x > -312 + CW_DX && x < -134 + CW_DX && z > -202 + CW_DZ && z < -36 + CW_DZ) || // Copper Wells
    (x > 142 + SS_DX && x < 318 + SS_DX && z > 112 + SS_DZ && z < 256 + SS_DZ) || // Silver Spur
    (x > 1392 && x < 1658 && z > -1612 && z < -1482); // Ironwood Town

  type PineRec = { x: number; y: number; z: number; s: number; rot: number; isTransparent: boolean; shade: number };
  const pinePositions: PineRec[] = [];

  // Reject unnaturally steep rocky cliffs (slope > 0.58) and sharp/jagged peaks so trees sit naturally on smooth slopes!
  const isSteepOrJaggedForTree = (x: number, z: number, h: number): boolean => {
    const hXp = terrainHeightAt(x + 3, z);
    const hXm = terrainHeightAt(x - 3, z);
    const hZp = terrainHeightAt(x, z + 3);
    const hZm = terrainHeightAt(x, z - 3);
    const slopeFwd = Math.hypot(hXp - h, hZp - h) / 3.0;
    const slopeBack = Math.hypot(h - hXm, h - hZm) / 3.0;
    if (slopeFwd > 0.58 || slopeBack > 0.58) return true;
    const peakCurvature = h - (hXp + hXm + hZp + hZm) * 0.25;
    return peakCurvature > 0.92;
  };

  // Pass A: Ultra-dense Timberwolf Forest, Cinder Ridge, Copper Wells Alpine Slopes & Northern Pine Timberline (14,500 forest trees!)
  for (let attempt = 0; attempt < 64000 && pinePositions.length < 14500; attempt++) {
    // Bias sampling toward the western/northern forest & mountain biomes so forests are genuinely 10x thicker!
    const pickZone = rand();
    let x: number;
    let z: number;
    if (pickZone < 0.68) {
      // Great Timberwolf Forest & Mountain Range (West / NW / SW pine wilderness)
      x = -1940 + rand() * 1820;
      z = -1880 + rand() * 3760;
    } else if (pickZone < 0.88) {
      // Northern Timberwolf & Copper Wells alpine foothills stretching east toward Ironwood
      x = -1200 + rand() * 2350;
      z = -1920 + rand() * 1160;
    } else {
      // Cinder Ridge & Hollow Creek wooded river valley groves
      x = -1600 + rand() * 1650;
      z = 120 + rand() * 1720;
    }
    if (trailDistanceAt(x, z) < 13.5) continue;
    if (creekDistanceAt(x, z) < 13.0) continue;
    if (railway.isNearTrack(x, z, 27.0)) continue;
    if (Math.hypot(x - campX, z - campZ) < 28) continue;
    if (inAnyTown(x, z)) continue;
    if (Math.hypot(x - depotCx, z - depotCz) < 62) continue;
    if (Math.hypot(x - scX, z - scZ) < 26) continue;

    const h = terrainHeightAt(x, z);
    // Grow dense timberline forests high up the enlarged Timberwolf mountain slopes (below alpine snow line ~148m!)
    if (h < WATER_LEVEL + 0.7 || h > 148) continue;
    if (isSteepOrJaggedForTree(x, z, h)) continue;

    const dMesa = Math.hypot(x - (295 + RR_DX), z - (-245 + RR_DZ));
    if (dMesa < 520 && rand() > 0.06) continue;

    const groundedY = Math.min(h, renderedTerrainHeightAt(x, z)) - 0.14;
    pinePositions.push({
      x,
      y: groundedY,
      z,
      s: 0.78 + rand() * 0.96,
      rot: rand() * Math.PI * 2,
      // Keep >= 58% of forest trees as high-quality transparent alpha-cutout canopies so forests feel airy & natural!
      isTransparent: rand() < 0.58,
      shade: 0.82 + rand() * 0.34,
    });
  }

  // Pass B: Scattered frontier foothills & valley groves across the rest of the 4.4km map (2,000 trees)
  for (let attempt = 0; attempt < 13000 && pinePositions.length < 16500; attempt++) {
    const x = (rand() - 0.5) * 3880;
    const z = (rand() - 0.5) * 3880;
    if (trailDistanceAt(x, z) < 15.0) continue;
    if (creekDistanceAt(x, z) < 14) continue;
    if (railway.isNearTrack(x, z, 28.0)) continue;
    if (Math.hypot(x - campX, z - campZ) < 28) continue;
    if (inAnyTown(x, z)) continue;
    if (Math.hypot(x - depotCx, z - depotCz) < 62) continue;
    if (Math.hypot(x - scX, z - scZ) < 26) continue;
    const h = terrainHeightAt(x, z);
    if (h < WATER_LEVEL + 0.8 || h > 104) continue;
    if (isSteepOrJaggedForTree(x, z, h)) continue;
    const dMesa = Math.hypot(x - (295 + RR_DX), z - (-245 + RR_DZ));
    if (dMesa < 680 && rand() > 0.05) continue;

    const groundedY = Math.min(h, renderedTerrainHeightAt(x, z)) - 0.14;
    pinePositions.push({
      x,
      y: groundedY,
      z,
      s: 0.8 + rand() * 0.9,
      rot: rand() * Math.PI * 2,
      isTransparent: rand() < 0.58,
      shade: 0.84 + rand() * 0.32,
    });
  }

  // Helper: Builds star-crossed multi-plane geometry for 3D see-through alpha-cutout trees & bushes!
  const createCrossedFoliageGeo = (w: number, h: number, planes: number) => {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vOff = 0;

    for (let i = 0; i < planes; i++) {
      const a = (i / planes) * Math.PI;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const hw = w * 0.5;
      const hh = h * 0.5;
      const nx = -sin;
      const nz = cos;

      positions.push(
        -hw * cos, -hh, -hw * sin,
         hw * cos, -hh,  hw * sin,
         hw * cos,  hh,  hw * sin,
        -hw * cos,  hh, -hw * sin
      );
      for (let k = 0; k < 4; k++) normals.push(nx, 0.2, nz);
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      indices.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);
      vOff += 4;
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    return g;
  };

  // Standard 3-tier High-Poly Jagged Needle Bough Cones (Medium/High) + Ultra Transparent-Leaf Star-Crossed Pine Canopies!
  const makeJaggedBoughGeo = (radius: number, height: number, seed: number) => {
    const g = new THREE.ConeGeometry(radius, height, 22, 6);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const rad = Math.hypot(vx, vz);
      if (rad > 0.15) {
        const ang = Math.atan2(vz, vx);
        const jag =
          1 +
          Math.sin(ang * 7 + seed) * 0.16 +
          Math.cos(ang * 4 - seed * 1.4) * 0.1 +
          Math.sin(ang * 11 + vy * 1.2) * 0.05;
        const droop = (rad / radius) * 0.34;
        p.setXYZ(i, vx * jag, vy - droop, vz * jag);
      }
    }
    g.computeVertexNormals();
    return g;
  };

  const trunkGeo = createFlaredPineTrunk(0.15, 0.38, 5.2);
  const trunkMat = new THREE.MeshStandardMaterial({
    map: textures.pineBark,
    normalMap: textures.pineBarkNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.92,
  });
  const crownGeo1 = makeJaggedBoughGeo(2.65, 4.4, 1.1);
  const crownGeo2 = makeJaggedBoughGeo(2.15, 4.0, 2.7);
  const crownGeo3 = makeJaggedBoughGeo(1.5, 3.6, 4.3);
  const crownMat1 = new THREE.MeshStandardMaterial({ color: '#213621', roughness: 0.9 });
  const crownMat2 = new THREE.MeshStandardMaterial({ color: '#2a4326', roughness: 0.88 });

  const ultraPineGeo = createCrossedFoliageGeo(6.8, 9.2, 4);
  const ultraPineMat = new THREE.MeshStandardMaterial({
    map: textures.pineLeafAlpha,
    alphaTest: 0.3,
    side: THREE.DoubleSide,
    roughness: 0.86,
  });

  // Helper to map (x, z) into spatial foliage grids across the 4.4km frontier for fast culling!
  const GRID_N = 7;
  const GRID_MIN = -1980;
  const GRID_STEP = 3960 / GRID_N;
  const cellIndex = (x: number, z: number): number => {
    const gx = Math.max(0, Math.min(GRID_N - 1, Math.floor((x - GRID_MIN) / GRID_STEP)));
    const gz = Math.max(0, Math.min(GRID_N - 1, Math.floor((z - GRID_MIN) / GRID_STEP)));
    return gz * GRID_N + gx;
  };
  const PINE_GRID_N = 10;
  const PINE_GRID_STEP = 3960 / PINE_GRID_N;
  const pineCellIndex = (x: number, z: number): number => {
    const gx = Math.max(0, Math.min(PINE_GRID_N - 1, Math.floor((x - GRID_MIN) / PINE_GRID_STEP)));
    const gz = Math.max(0, Math.min(PINE_GRID_N - 1, Math.floor((z - GRID_MIN) / PINE_GRID_STEP)));
    return gz * PINE_GRID_N + gx;
  };
  const registerFoliageCell = (
    cellObj: THREE.Object3D,
    pts: { x: number; y: number; z: number }[],
    padRadius: number,
    maxDist: number,
    category: CullCategory = 'props'
  ) => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const rad = Math.hypot(maxX - cx, maxY - cy, maxZ - cz) + padRadius;
    culler.registerExplicit(cellObj, cx, cy, cz, rad, maxDist, 12, false, undefined, category);
  };

  // 2D Billboard Tree Impostor using user's `assets/LOD Tree.png` (exact 3:4 aspect ratio, 2 tris per tree!)
  const lodTreeGeo = new THREE.PlaneGeometry(7.95, 10.6);
  const lodTreeMat = createLodTreeBillboardMaterial(textures.lodTreeBillboard);

  // Partition 16,500 Instanced Pines into 10x10 Spatial Cells (100 cells) with >=58% High-Quality Transparent 3D Pines + 2D `LOD Tree.png` Far Swap!
  const pineCells: PineRec[][] = Array.from({ length: PINE_GRID_N * PINE_GRID_N }, () => []);
  for (const p of pinePositions) {
    pineCells[pineCellIndex(p.x, p.z)].push(p);
  }
  interface PineCellLod {
    list: PineRec[];
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    allFarPacked: boolean;
    trunkInst: THREE.InstancedMesh;
    crown1Inst: THREE.InstancedMesh;
    crown2Inst: THREE.InstancedMesh;
    crown3Inst: THREE.InstancedMesh;
    ultraPineInst: THREE.InstancedMesh;
    lodTreeInst: THREE.InstancedMesh;
  }
  const pineCellLods: PineCellLod[] = [];
  let ultraFoliageAllTransparent = false;
  const pineColorTmp = new THREE.Color();

  for (let q = 0; q < pineCells.length; q++) {
    const list = pineCells[q];
    if (list.length === 0) continue;
    const cellGrp = new THREE.Group();
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    const crown1Inst = new THREE.InstancedMesh(crownGeo1, crownMat1, list.length);
    const crown2Inst = new THREE.InstancedMesh(crownGeo2, crownMat2, list.length);
    const crown3Inst = new THREE.InstancedMesh(crownGeo3, crownMat2, list.length);
    const ultraPineInst = new THREE.InstancedMesh(ultraPineGeo, ultraPineMat, list.length);
    const lodTreeInst = new THREE.InstancedMesh(lodTreeGeo, lodTreeMat, list.length);

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;

      dummy.position.set(p.x, p.y + 2.4 * p.s, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 4.4 * p.s, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.updateMatrix();
      crown1Inst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 6.5 * p.s, p.z);
      dummy.rotation.set(0, p.rot + 0.7, 0);
      dummy.updateMatrix();
      crown2Inst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 8.4 * p.s, p.z);
      dummy.rotation.set(0, p.rot + 1.4, 0);
      dummy.updateMatrix();
      crown3Inst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 6.2 * p.s, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      ultraPineInst.setMatrixAt(i, dummy.matrix);
      pineColorTmp.setRGB(p.shade * 0.92, p.shade * 1.0, p.shade * 0.88);
      ultraPineInst.setColorAt(i, pineColorTmp);

      // Initial billboard matrix for VRAM warm-up
      dummy.position.set(p.x, p.y + 5.15 * p.s, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      lodTreeInst.setMatrixAt(i, dummy.matrix);

      // Keep forest rideable while preserving realistic trunk collisions (~1 in 5 trees in valley terrain)
      if (i % 5 === 0 && p.y < 76) {
        colliders.addCircle(p.x, p.z, 0.42 * p.s, 'pine');
      }
    }
    if (ultraPineInst.instanceColor) ultraPineInst.instanceColor.needsUpdate = true;

    for (const inst of [trunkInst, crown1Inst, crown2Inst, crown3Inst, ultraPineInst]) {
      inst.castShadow = inst === trunkInst || inst === crown1Inst || inst === ultraPineInst;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
    }
    lodTreeInst.castShadow = false;
    lodTreeInst.receiveShadow = false;
    lodTreeInst.frustumCulled = false;
    lodTreeInst.matrixAutoUpdate = false;
    lodTreeInst.updateMatrix();

    // BOTH ultraPineInst (high-quality transparent canopy) AND sculpted bough crowns stay visible simultaneously!
    ultraPineInst.visible = true;
    cellGrp.add(trunkInst, crown1Inst, crown2Inst, crown3Inst, ultraPineInst, lodTreeInst);
    cellGrp.matrixAutoUpdate = false;
    cellGrp.updateMatrix();
    group.add(cellGrp);
    registerFoliageCell(cellGrp, list, 12, 860, 'trees');
    pineCellLods.push({
      list,
      minX,
      maxX,
      minZ,
      maxZ,
      allFarPacked: false,
      trunkInst,
      crown1Inst,
      crown2Inst,
      crown3Inst,
      ultraPineInst,
      lodTreeInst,
    });
  }

  const setUltraFoliage = (enabled: boolean) => {
    if (ultraFoliageAllTransparent === enabled) return;
    ultraFoliageAllTransparent = enabled;
    // Force immediate LOD repack so Ultra upgrades remaining bough trees to transparent star-crossed canopies too
    lastLodCamX = 1e9;
    lastLodCamZ = 1e9;
  };

  // 2. Instanced See-Through Transparent-Leaf Desert Bushes (3x3 spatial cells, no shadow spam!)
  const scrubGeo = createCrossedFoliageGeo(2.3, 1.85, 3);
  const scrubMat = new THREE.MeshStandardMaterial({
    map: textures.bushLeafAlpha,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.88,
  });
  const scrubCount = 1350;
  const scrubCells: { x: number; y: number; z: number; s: number; rot: number }[][] = Array.from(
    { length: GRID_N * GRID_N },
    () => []
  );
  let placedScrub = 0;
  for (let attempt = 0; attempt < 5800 && placedScrub < scrubCount; attempt++) {
    const x = (rand() - 0.5) * 3780;
    const z = (rand() - 0.5) * 3780;
    if (trailDistanceAt(x, z) < 8.5) continue;
    if (railway.isNearTrack(x, z, 24.0)) continue;
    if (inAnyTown(x, z)) continue;
    const h = terrainHeightAt(x, z);
    if (h < WATER_LEVEL + 0.4 || h > 72) continue;
    const s = 0.65 + rand() * 0.9;
    scrubCells[cellIndex(x, z)].push({ x, y: h, z, s, rot: rand() * Math.PI * 2 });
    placedScrub++;
  }
  for (const list of scrubCells) {
    if (list.length === 0) continue;
    const inst = new THREE.InstancedMesh(scrubGeo, scrubMat, list.length);
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y + 0.78 * p.s, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.s * 1.15, p.s, p.s * 1.15);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.matrixAutoUpdate = false;
    inst.updateMatrix();
    group.add(inst);
    registerFoliageCell(inst, list, 4, 340);
  }

  // 3. Instanced Craggy Stratified Sandstone Boulders with Distant Low-Poly Icosahedron LOD!
  const rockGeo = createSculptedBoulder(1.4, 2, 2.7);
  const rockLowGeo = new THREE.IcosahedronGeometry(1.38, 0);
  const rockLowMat = new THREE.MeshLambertMaterial({ color: '#a86544' });
  const rockCount = 640;
  type RockRec = { x: number; y: number; z: number; s: number; rx: number; ry: number; rz: number };
  const rockCells: RockRec[][] = Array.from({ length: GRID_N * GRID_N }, () => []);
  let placedRocks = 0;
  for (let attempt = 0; attempt < 4200 && placedRocks < rockCount; attempt++) {
    const x = (rand() - 0.5) * 3780;
    const z = (rand() - 0.5) * 3780;
    if (trailDistanceAt(x, z) < 12) continue;
    if (railway.isNearTrack(x, z, 25.0)) continue;
    if (inAnyTown(x, z)) continue;
    if (Math.hypot(x - campX, z - campZ) < 28) continue;
    if (Math.hypot(x - depotCx, z - depotCz) < 52) continue;
    const h = terrainHeightAt(x, z);
    if (h < WATER_LEVEL - 0.2) continue;
    const s = 0.65 + rand() * 1.55;
    // Sample minimum terrain around rock footprint so ZERO boulders ever float on steep mesa cliffs!
    const rockFootR = s * 1.35;
    const hMin = Math.min(
      h,
      terrainHeightAt(x + rockFootR, z),
      terrainHeightAt(x - rockFootR, z),
      terrainHeightAt(x, z + rockFootR),
      terrainHeightAt(x, z - rockFootR)
    );
    rockCells[cellIndex(x, z)].push({
      x,
      y: hMin,
      z,
      s,
      rx: rand() * 0.5,
      ry: rand() * Math.PI * 2,
      rz: rand() * 0.5,
    });
    if (s > 1.2) {
      colliders.addCircle(x, z, s * 1.15, 'boulder');
    }
    placedRocks++;
  }
  const rockCellLods: { list: RockRec[]; highInst: THREE.InstancedMesh; lowInst: THREE.InstancedMesh }[] = [];
  for (const list of rockCells) {
    if (list.length === 0) continue;
    const cellGrp = new THREE.Group();
    const highInst = new THREE.InstancedMesh(rockGeo, sandstoneMat, list.length);
    const lowInst = new THREE.InstancedMesh(rockLowGeo, rockLowMat, list.length);
    highInst.castShadow = true;
    highInst.receiveShadow = true;
    highInst.frustumCulled = false;
    lowInst.castShadow = false;
    lowInst.receiveShadow = false;
    lowInst.frustumCulled = false;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y + 0.28 * p.s, p.z);
      dummy.rotation.set(p.rx, p.ry, p.rz);
      dummy.scale.set(p.s * 1.2, p.s * 0.78, p.s);
      dummy.updateMatrix();
      highInst.setMatrixAt(i, dummy.matrix);
      lowInst.setMatrixAt(i, dummy.matrix);
    }
    highInst.matrixAutoUpdate = false;
    lowInst.matrixAutoUpdate = false;
    highInst.updateMatrix();
    lowInst.updateMatrix();
    cellGrp.add(highInst, lowInst);
    cellGrp.matrixAutoUpdate = false;
    cellGrp.updateMatrix();
    group.add(cellGrp);
    registerFoliageCell(cellGrp, list, 5, 440);
    rockCellLods.push({ list, highInst, lowInst });
  }

  // 4. Instanced Ribbed Frontier Saguaro Cacti with Distant 6-Sided Low-Poly Cylinder LOD!
  const cactusMat = new THREE.MeshStandardMaterial({ color: '#3b5c34', roughness: 0.86 });
  const cactusLowMat = new THREE.MeshLambertMaterial({ color: '#3b5c34' });
  const cStemGeo = createRibbedCactusStem(0.25, 2.9, 10);
  const cArmLGeo = createCurvedCactusArm(0.165, 1, 8);
  const cArmRGeo = createCurvedCactusArm(0.155, -1, 8);
  const cLowGeo = new THREE.CylinderGeometry(0.24, 0.28, 2.9, 6);
  const cactusCount = 420;
  type CactusRec = { x: number; y: number; z: number; s: number; rot: number };
  const cactusCells: CactusRec[][] = Array.from({ length: GRID_N * GRID_N }, () => []);
  let placedCacti = 0;
  for (let attempt = 0; attempt < 3600 && placedCacti < cactusCount; attempt++) {
    const x = -280 + rand() * 2120;
    const z = -900 + rand() * 2680;
    if (trailDistanceAt(x, z) < 11) continue;
    if (creekDistanceAt(x, z) < 18) continue;
    if (railway.isNearTrack(x, z, 24.0)) continue;
    if (inAnyTown(x, z)) continue;
    const h = terrainHeightAt(x, z);
    if (h < WATER_LEVEL + 1.5 || h > 46) continue;
    const s = 0.72 + rand() * 0.65;
    cactusCells[cellIndex(x, z)].push({ x, y: h, z, s, rot: rand() * Math.PI * 2 });
    placedCacti++;
  }
  const cactusCellLods: {
    list: CactusRec[];
    cStemInst: THREE.InstancedMesh;
    cArmLInst: THREE.InstancedMesh;
    cArmRInst: THREE.InstancedMesh;
    cLowInst: THREE.InstancedMesh;
  }[] = [];
  for (const list of cactusCells) {
    if (list.length === 0) continue;
    const cellGrp = new THREE.Group();
    const cStemInst = new THREE.InstancedMesh(cStemGeo, cactusMat, list.length);
    const cArmLInst = new THREE.InstancedMesh(cArmLGeo, cactusMat, list.length);
    const cArmRInst = new THREE.InstancedMesh(cArmRGeo, cactusMat, list.length);
    const cLowInst = new THREE.InstancedMesh(cLowGeo, cactusLowMat, list.length);
    cStemInst.castShadow = false;
    cStemInst.frustumCulled = false;
    cArmLInst.frustumCulled = false;
    cArmRInst.frustumCulled = false;
    cLowInst.frustumCulled = false;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y + 1.55 * p.s, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      cStemInst.setMatrixAt(i, dummy.matrix);
      cLowInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 1.35 * p.s, p.z);
      dummy.updateMatrix();
      cArmLInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 1.75 * p.s, p.z);
      dummy.updateMatrix();
      cArmRInst.setMatrixAt(i, dummy.matrix);
    }
    cStemInst.matrixAutoUpdate = false;
    cArmLInst.matrixAutoUpdate = false;
    cArmRInst.matrixAutoUpdate = false;
    cLowInst.matrixAutoUpdate = false;
    cStemInst.updateMatrix();
    cArmLInst.updateMatrix();
    cArmRInst.updateMatrix();
    cLowInst.updateMatrix();
    cellGrp.add(cStemInst, cArmLInst, cArmRInst, cLowInst);
    cellGrp.matrixAutoUpdate = false;
    cellGrp.updateMatrix();
    group.add(cellGrp);
    registerFoliageCell(cellGrp, list, 5, 380);
    cactusCellLods.push({ list, cStemInst, cArmLInst, cArmRInst, cLowInst });
  }

  // 4b. Hyper-Realistic 3D PBR Muddy Frontier Roads & Trails (twin sunken wagon ruts, wet clay puddles & feathered edges!)
  const mudRoadMat = new THREE.MeshStandardMaterial({
    map: textures.mudRoad,
    normalMap: textures.mudRoadNormal,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: textures.mudRoadRoughness,
    roughness: 1.0,
    metalness: 0.06,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const buildMudRoadRibbon = (
    rawPts: [number, number][],
    roadWidth: number,
    smoothCurve: boolean
  ): THREE.Mesh | null => {
    if (rawPts.length < 2) return null;
    const samplePts: THREE.Vector3[] = [];
    if (smoothCurve && rawPts.length >= 3) {
      const curve = new THREE.CatmullRomCurve3(
        rawPts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
        false,
        'catmullrom',
        0.35
      );
      const totalLen = curve.getLength();
      const segs = Math.max(8, Math.ceil(totalLen / 4.2));
      for (let i = 0; i <= segs; i++) {
        samplePts.push(curve.getPointAt(i / segs));
      }
    } else {
      for (let i = 0; i < rawPts.length - 1; i++) {
        const [ax, az] = rawPts[i];
        const [bx, bz] = rawPts[i + 1];
        const segLen = Math.hypot(bx - ax, bz - az);
        const subs = Math.max(2, Math.ceil(segLen / 4.5));
        for (let s = 0; s < (i === rawPts.length - 2 ? subs + 1 : subs); s++) {
          const t = s / subs;
          samplePts.push(new THREE.Vector3(ax + (bx - ax) * t, 0, az + (bz - az) * t));
        }
      }
    }

    const verts: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const halfW = roadWidth * 0.5;
    let accumDist = 0;
    let ringIdx = 0;
    let prevValid = false;

    for (let i = 0; i < samplePts.length; i++) {
      const cur = samplePts[i];
      const prev = samplePts[Math.max(0, i - 1)];
      const next = samplePts[Math.min(samplePts.length - 1, i + 1)];
      if (i > 0) accumDist += Math.hypot(cur.x - prev.x, cur.z - prev.z);

      // Skip right across water channels / wooden bridges AND Ironwood Rail Depot's station tracks & sheds (z = -1420)!
      const centerH = terrainHeightAt(cur.x, cur.z);
      const onBridge = bridgeDeckHeightAt(cur.x, cur.z) !== null || centerH < WATER_LEVEL + 0.12;
      const onIronwoodDepotRails =
        cur.x >= 1315 && cur.x <= 1725 && cur.z > -1453.5 && cur.z < -1386.5;
      if (onBridge || onIronwoodDepotRails) {
        prevValid = false;
        continue;
      }

      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const tLen = Math.hypot(tx, tz) || 1;
      tx /= tLen;
      tz /= tLen;
      const rx = -tz;
      const rz = tx;

      // 3-column ribbon (left edge, road center crown, right edge) so the mud path hugs curved hillsides cleanly!
      const lx = cur.x - rx * halfW;
      const lz = cur.z - rz * halfW;
      const mx = cur.x;
      const mz = cur.z;
      const rpx = cur.x + rx * halfW;
      const rpz = cur.z + rz * halfW;

      const ly = terrainHeightAt(lx, lz) + 0.055;
      const my = centerH + 0.075;
      const ry = terrainHeightAt(rpx, rpz) + 0.055;

      const vCoord = accumDist / 13.5;
      verts.push(lx, ly, lz, mx, my, mz, rpx, ry, rpz);
      normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      uvs.push(0, vCoord, 0.5, vCoord, 1, vCoord);

      if (prevValid) {
        const b = (ringIdx - 1) * 3;
        const c = ringIdx * 3;
        indices.push(b, b + 1, c, b + 1, c + 1, c);
        indices.push(b + 1, b + 2, c + 1, b + 2, c + 2, c + 1);
      }
      ringIdx++;
      prevValid = true;
    }

    if (indices.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mudRoadMat);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  };

  const mudRoadGroup = new THREE.Group();
  const mainMudRoad = buildMudRoadRibbon(TRAIL_POINTS, 9.6, true);
  const spurMudRoad = buildMudRoadRibbon(SPUR_TRAIL_POINTS, 8.6, true);
  const southMudRoad = buildMudRoadRibbon(SOUTH_TRAIL_POINTS, 8.6, true);
  if (mainMudRoad) mudRoadGroup.add(mainMudRoad);
  if (spurMudRoad) mudRoadGroup.add(spurMudRoad);
  if (southMudRoad) mudRoadGroup.add(southMudRoad);
  for (const tp of TOWN_PATH_POLYLINES) {
    const m = buildMudRoadRibbon(tp, 8.8, false);
    if (m) mudRoadGroup.add(m);
  }
  // Ironwood Town Main Street (E-W at z = -1542) & Depot Connector Avenue (N-S at x = 1520,
  // terminating cleanly at z = -1454 strictly NORTH of Ironwood Rail Depot's z = -1420 tracks & station shed!)
  const iwMainSt = buildMudRoadRibbon(
    [
      [1408, -1542],
      [1520, -1542],
      [1624, -1542],
    ],
    11.5,
    false
  );
  const iwConnSt = buildMudRoadRibbon(
    [
      [1520, -1542],
      [1520, -1454],
    ],
    10.5,
    false
  );
  if (iwMainSt) mudRoadGroup.add(iwMainSt);
  if (iwConnSt) mudRoadGroup.add(iwConnSt);
  mudRoadGroup.matrixAutoUpdate = false;
  mudRoadGroup.updateMatrix();
  group.add(mudRoadGroup);

  // 4c. Realistic Wet Muddy Patches & Boggy Soil Decals Scattered Across the Grassplains (720 terrain-aligned decals!)
  const mudPatchGeo = new THREE.PlaneGeometry(1, 1);
  mudPatchGeo.rotateX(-Math.PI / 2);
  const mudPatchMat = new THREE.MeshStandardMaterial({
    map: textures.mudPatch,
    normalMap: textures.mudRoadNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.38,
    metalness: 0.08,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  type MudPatchRec = { x: number; y: number; z: number; sx: number; sz: number; rot: number; nx: number; ny: number; nz: number };
  const mudPatchCells: MudPatchRec[][] = Array.from({ length: GRID_N * GRID_N }, () => []);
  let placedMudPatches = 0;
  const rrXRef = 295 + RR_DX;
  const rrZRef = -245 + RR_DZ;
  for (let attempt = 0; attempt < 9500 && placedMudPatches < 720; attempt++) {
    const x = (rand() - 0.5) * 3760;
    const z = (rand() - 0.5) * 3760;
    if (mudPatchAt(x, z) < 0.34) continue;
    if (trailDistanceAt(x, z) < 9.0) continue;
    if (railway.isNearTrack(x, z, 22.0)) continue;
    if (inAnyTown(x, z)) continue;
    if (Math.hypot(x - rrXRef, z - rrZRef) < 580) continue;
    const h = terrainHeightAt(x, z);
    if (h < WATER_LEVEL + 0.35 || h > 64) continue;
    const hL = terrainHeightAt(x - 2.0, z);
    const hR = terrainHeightAt(x + 2.0, z);
    const hD = terrainHeightAt(x, z - 2.0);
    const hU = terrainHeightAt(x, z + 2.0);
    const slope = Math.hypot(hR - hL, hU - hD) / 4.0;
    if (slope > 0.24) continue;
    const nLen = Math.hypot(hL - hR, 4.0, hD - hU) || 1;
    const sx = 9 + rand() * 14;
    const sz = 9 + rand() * 14;
    mudPatchCells[cellIndex(x, z)].push({
      x,
      y: h + 0.08,
      z,
      sx,
      sz,
      rot: rand() * Math.PI * 2,
      nx: (hL - hR) / nLen,
      ny: 4.0 / nLen,
      nz: (hD - hU) / nLen,
    });
    placedMudPatches++;
  }
  const mudUpVec = new THREE.Vector3(0, 1, 0);
  const mudNormVec = new THREE.Vector3();
  const mudQAlign = new THREE.Quaternion();
  const mudQSpin = new THREE.Quaternion();
  for (const list of mudPatchCells) {
    if (list.length === 0) continue;
    const inst = new THREE.InstancedMesh(mudPatchGeo, mudPatchMat, list.length);
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      mudNormVec.set(p.nx, p.ny, p.nz).normalize();
      mudQAlign.setFromUnitVectors(mudUpVec, mudNormVec);
      mudQSpin.setFromAxisAngle(mudUpVec, p.rot);
      dummy.position.set(p.x, p.y, p.z);
      dummy.quaternion.copy(mudQAlign).multiply(mudQSpin);
      dummy.scale.set(p.sx, 1, p.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.matrixAutoUpdate = false;
    inst.updateMatrix();
    group.add(inst);
    registerFoliageCell(inst, list, 16, 480);
  }
  dummy.quaternion.identity();

  // 5. Fine Realistic Smaller `grass.png` + Ultra-Fast 2-Tier Long-Range Streaming Grass Engine!
  // Near Ring: 8x8 = 64 tiles x 44m (radius 176m) -> ~16-22 draw calls in frustum, dense fine knee/shin-height grass!
  // Far Ring:  10x10 = 100 tiles x 124m (radius 620m = 1.24 km wide!) -> ~14-20 draw calls in frustum, mipmap-safe long-range grass!
  const createFineGrassClusterGeo = (scaleW: number, scaleH: number, farSimple: boolean) => {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vOff = 0;
    // Near: 3 fine ankle/knee-height crossed tufts (12 tris); Far: 2 wider low-poly horizon tufts (8 tris -> 33% lighter!)
    const tufts: [number, number, number, number, number][] = farSimple
      ? [
          [0.0, 0.0, 1.28 * scaleW, 0.62 * scaleH, 0.0],
          [0.58 * scaleW, 0.42 * scaleW, 1.18 * scaleW, 0.56 * scaleH, 0.85],
        ]
      : [
          [0.0, 0.0, 0.94 * scaleW, 0.54 * scaleH, 0.0],
          [0.42 * scaleW, 0.28 * scaleW, 0.84 * scaleW, 0.46 * scaleH, 0.62],
          [-0.38 * scaleW, 0.34 * scaleW, 0.88 * scaleW, 0.5 * scaleH, 1.22],
        ];
    for (let t = 0; t < tufts.length; t++) {
      const [ox, oz, w, h, baseAng] = tufts[t];
      for (let i = 0; i < 2; i++) {
        const a = baseAng + (i * Math.PI) / 2;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        const hw = w * 0.5;
        positions.push(
          ox - hw * cos, -0.06, oz - hw * sin,
          ox + hw * cos, -0.06, oz + hw * sin,
          ox + hw * cos,  h,    oz + hw * sin,
          ox - hw * cos,  h,    oz - hw * sin
        );
        // Upward-biased normals match terrain sunlight seamlessly with zero dark card seams!
        for (let k = 0; k < 4; k++) normals.push(0, 0.96, 0.25);
        uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
        indices.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);
        vOff += 4;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    return g;
  };

  // Near fine grass geometry (~0.32m - 0.65m tall) + Far horizon grass geometry (wider patch footprint, mipmap-safe alphaTest!)
  const grassNearGeo = createFineGrassClusterGeo(1.0, 1.0, false);
  const grassFarGeo = createFineGrassClusterGeo(1.45, 1.12, true);
  const grassMat = new THREE.MeshLambertMaterial({
    map: textures.grassBillboard,
    alphaTest: 0.26,
    side: THREE.DoubleSide,
  });
  const grassFarMat = new THREE.MeshLambertMaterial({
    map: textures.grassBillboard,
    alphaTest: 0.16,
    side: THREE.DoubleSide,
  });

  const GRASS_NEAR_RING = 8; // 8x8 = 64 near tiles x 44m (radius 176m -> 4x fewer draw calls!)
  const GRASS_NEAR_TILE = 44;
  const GRASS_NEAR_CLUSTERS = 380; // 380 x 3 fine tufts = 1,140 tufts per 44m tile!
  const GRASS_NEAR_HALF = GRASS_NEAR_RING >> 1;

  const GRASS_FAR_RING = 10; // 10x10 = 100 far tiles x 124m (radius 620m -> 4x fewer draw calls!)
  const GRASS_FAR_TILE = 124;
  const GRASS_FAR_CLUSTERS = 240;
  const GRASS_FAR_HALF = GRASS_FAR_RING >> 1;

  interface StreamingGrassTile {
    tx: number;
    tz: number;
    cx: number;
    cy: number;
    cz: number;
    validCount: number;
    inst: THREE.InstancedMesh;
  }

  const grassNearTiles: StreamingGrassTile[] = [];
  const grassFarTiles: StreamingGrassTile[] = [];
  const grassColorTmp = new THREE.Color();
  const initGrassMat4 = new THREE.Matrix4().makeScale(0, 0, 0);
  const initGrassColor = new THREE.Color('#5a7a36');

  const allocGrassTilePool = (
    pool: StreamingGrassTile[],
    count: number,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    clusters: number
  ) => {
    for (let i = 0; i < count; i++) {
      const inst = new THREE.InstancedMesh(geo, mat, clusters);
      inst.castShadow = false;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      inst.count = 0;
      inst.visible = false;
      for (let k = 0; k < clusters; k++) {
        inst.setMatrixAt(k, initGrassMat4);
        inst.setColorAt(k, initGrassColor);
      }
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      group.add(inst);
      pool.push({ tx: 999999, tz: 999999, cx: 0, cy: 0, cz: 0, validCount: 0, inst });
    }
  };
  allocGrassTilePool(grassNearTiles, GRASS_NEAR_RING * GRASS_NEAR_RING, grassNearGeo, grassMat, GRASS_NEAR_CLUSTERS);
  allocGrassTilePool(grassFarTiles, GRASS_FAR_RING * GRASS_FAR_RING, grassFarGeo, grassFarMat, GRASS_FAR_CLUSTERS);

  // Fast deterministic integer hash for rock-solid world-locked grass placement (zero sliding/swimming!)
  const tileHash = (a: number, b: number, c: number): number => {
    let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  let currentGrassDensityPct = 85;
  let currentObjectDrawDist = 860;
  let currentTerrainDrawDist = computeTerrainDrawDistance(860);
  let customFogMult = 1.0;
  let lastPhotoLodFlag = false;

  const populateGrassTile = (
    tile: StreamingGrassTile,
    tx: number,
    tz: number,
    tileSize: number,
    maxClusters: number,
    seedBias: number
  ) => {
    tile.tx = tx;
    tile.tz = tz;
    const baseX = tx * tileSize;
    const baseZ = tz * tileSize;
    tile.cx = baseX + tileSize * 0.5;
    tile.cz = baseZ + tileSize * 0.5;

    // Quick world-bound reject
    if (Math.abs(tile.cx) > 2010 || Math.abs(tile.cz) > 2010) {
      tile.validCount = 0;
      tile.inst.count = 0;
      tile.inst.visible = false;
      return;
    }

    let valid = 0;
    let sumY = 0;
    const inst = tile.inst;

    for (let i = 0; i < maxClusters; i++) {
      const sOff = seedBias + i * 5;
      const r1 = tileHash(tx, tz, sOff + 1);
      const r2 = tileHash(tx, tz, sOff + 2);
      const x = baseX + r1 * tileSize;
      const z = baseZ + r2 * tileSize;

      // Keep muddy frontier roads clear (leaving natural edge blades on road shoulders!), clear towns & rail ballast
      const tDist = trailDistanceAt(x, z);
      if (tDist < 5.0) continue;
      if (tDist < 7.4 && tileHash(tx, tz, sOff + 9) > 0.35) continue;
      if (inAnyTown(x, z)) continue;
      if (railway.isNearTrack(x, z, 18.0)) continue;

      const h = terrainHeightAt(x, z);
      if (h < WATER_LEVEL + 0.16 || h > 96) continue;

      // Thin/clear grass naturally inside wet muddy grassplain patches so mud bogs & puddles show through!
      const mudVal = mudPatchAt(x, z);
      if (mudVal > 0.54) continue;
      if (mudVal > 0.28 && tileHash(tx, tz, sOff + 11) < (mudVal - 0.28) * 2.8) continue;

      // Keep 100% lush grass inside Timberwolf/Cinder/Copper forests & riverbanks;
      // remove ~52% of grass in hotter sandy/desert regions for an authentic arid Western frontier!
      const forestAmt = forestFactorAt(x, z);
      const nearRiverGrass = creekDistanceAt(x, z) < 42 ? 0.65 : 0;
      const lushAmt = Math.max(forestAmt, nearRiverGrass);
      if (lushAmt < 0.35) {
        const keepProb = THREE.MathUtils.lerp(0.48, 1.0, THREE.MathUtils.clamp(lushAmt / 0.35, 0, 1));
        if (tileHash(tx, tz, sOff + 17) > keepProb) continue;
      }

      // Skip steep vertical canyon/mountain cliffs
      const dMesa = Math.hypot(x - rrXRef, z - rrZRef);
      if (dMesa < 460 && tileHash(tx, tz, sOff + 13) > 0.32) continue;

      const r3 = tileHash(tx, tz, sOff + 3);
      const r4 = tileHash(tx, tz, sOff + 4);
      const r5 = tileHash(tx, tz, sOff + 5);
      // Smaller, natural knee/shin-height grass scale (0.64 .. 1.18)
      const baseS = 0.64 + r3 * 0.54;
      const sx = baseS * (0.9 + r4 * 0.26);
      const sy = baseS * (0.76 + r5 * 0.38);

      dummy.position.set(x, h, z);
      dummy.rotation.set((r4 - 0.5) * 0.14, r5 * Math.PI * 2, (r3 - 0.5) * 0.14);
      dummy.scale.set(sx, sy, sx);
      dummy.updateMatrix();
      inst.setMatrixAt(valid, dummy.matrix);

      // Deep rich emerald green in forests; sun-dried golden-sage scrub in hotter sandy frontier regions!
      const bright = 0.84 + r4 * 0.36;
      const greenMix = THREE.MathUtils.clamp(lushAmt / 0.45, 0, 1);
      const cr = THREE.MathUtils.lerp(1.06, 0.66, greenMix);
      const cg = THREE.MathUtils.lerp(0.95, 1.04, greenMix);
      const cb = THREE.MathUtils.lerp(0.54, 0.56, greenMix);
      grassColorTmp.setRGB(bright * cr, bright * cg, bright * cb);
      inst.setColorAt(valid, grassColorTmp);
      sumY += h;
      valid++;
    }

    tile.validCount = valid;
    tile.cy = valid > 0 ? sumY / valid + 0.4 : terrainHeightAt(tile.cx, tile.cz);
    inst.count = Math.round(valid * (currentGrassDensityPct / 100));
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  };

  const setGrassDensity = (percent: number) => {
    currentGrassDensityPct = THREE.MathUtils.clamp(percent, 0, 100);
    const frac = currentGrassDensityPct / 100;
    for (const pool of [grassNearTiles, grassFarTiles]) {
      for (let i = 0; i < pool.length; i++) {
        const tile = pool[i];
        const targetCount = Math.round(tile.validCount * frac);
        tile.inst.count = targetCount;
        if (targetCount === 0) tile.inst.visible = false;
      }
    }
  };

  const prepopulateGrassAround = (pos: THREE.Vector3) => {
    updateStreamingGrass(
      pos,
      false,
      Math.min(620, Math.round(currentObjectDrawDist * 0.72)),
      GRASS_NEAR_RING * GRASS_NEAR_RING + GRASS_FAR_RING * GRASS_FAR_RING
    );
  };

  let grassWarmupPopulated = false;
  const updateStreamingGrass = (
    camPos: THREE.Vector3,
    cullEnabled: boolean,
    maxGrassDistM: number,
    maxRebuildBudget: number,
    photoModeBoost = false
  ) => {
    const frac = currentGrassDensityPct / 100;
    const effMaxDist = photoModeBoost
      ? 620
      : Math.min(620, Math.max(0, maxGrassDistM));
    if (frac <= 0.001 || effMaxDist <= 1) {
      for (const pool of [grassNearTiles, grassFarTiles]) {
        for (let i = 0; i < pool.length; i++) {
          pool[i].inst.count = 0;
          pool[i].inst.visible = false;
        }
      }
      return;
    }

    let rebuilt = 0;

    // 1. Near Detailed Fine Grass Ring (0 .. min(176m, effMaxDist))
    const nearMaxDist = Math.min(176, effMaxDist);
    const nearCx = Math.floor(camPos.x / GRASS_NEAR_TILE);
    const nearCz = Math.floor(camPos.z / GRASS_NEAR_TILE);
    const nearHalf = Math.min(GRASS_NEAR_HALF, Math.ceil(nearMaxDist / GRASS_NEAR_TILE) + 1);
    const nearMaxSq = (nearMaxDist + 34) * (nearMaxDist + 34);

    for (let i = 0; i < grassNearTiles.length; i++) {
      const t = grassNearTiles[i];
      if (Math.abs(t.tx - nearCx) > nearHalf || Math.abs(t.tz - nearCz) > nearHalf) {
        t.inst.visible = false;
      }
    }

    for (let dz = -nearHalf; dz <= nearHalf; dz++) {
      const tz = nearCz + dz;
      const rz = ((tz % GRASS_NEAR_RING) + GRASS_NEAR_RING) % GRASS_NEAR_RING;
      for (let dx = -nearHalf; dx <= nearHalf; dx++) {
        const tx = nearCx + dx;
        const rx = ((tx % GRASS_NEAR_RING) + GRASS_NEAR_RING) % GRASS_NEAR_RING;
        const tile = grassNearTiles[rz * GRASS_NEAR_RING + rx];

        const estCx = (tx + 0.5) * GRASS_NEAR_TILE;
        const estCz = (tz + 0.5) * GRASS_NEAR_TILE;
        const dSq = (estCx - camPos.x) * (estCx - camPos.x) + (estCz - camPos.z) * (estCz - camPos.z);
        if (dSq > nearMaxSq) {
          if (tile.tx === tx && tile.tz === tz) tile.inst.visible = false;
          continue;
        }

        if (tile.tx !== tx || tile.tz !== tz) {
          if (rebuilt < maxRebuildBudget) {
            populateGrassTile(tile, tx, tz, GRASS_NEAR_TILE, GRASS_NEAR_CLUSTERS, 0);
            rebuilt++;
          } else {
            tile.inst.visible = false;
            continue;
          }
        }

        const targetCount = Math.round(tile.validCount * frac);
        tile.inst.count = targetCount;
        if (targetCount <= 0) {
          tile.inst.visible = false;
        } else if (!cullEnabled) {
          tile.inst.visible = true;
        } else {
          tile.inst.visible = culler.isSphereInView(tile.cx, tile.cy, tile.cz, 34, nearMaxDist + 28, 22);
        }
      }
    }

    // 2. Far Long-Range Grass Horizon Ring (140m .. effMaxDist up to 620m!)
    if (effMaxDist <= 165) {
      for (let i = 0; i < grassFarTiles.length; i++) {
        grassFarTiles[i].inst.visible = false;
      }
      return;
    }

    const farCx = Math.floor(camPos.x / GRASS_FAR_TILE);
    const farCz = Math.floor(camPos.z / GRASS_FAR_TILE);
    const farHalf = Math.min(GRASS_FAR_HALF, Math.ceil(effMaxDist / GRASS_FAR_TILE) + 1);
    const farMinSq = 138 * 138; // avoid double-drawing right inside the dense near ring!
    const farMaxSq = (effMaxDist + 92) * (effMaxDist + 92);

    for (let i = 0; i < grassFarTiles.length; i++) {
      const t = grassFarTiles[i];
      if (Math.abs(t.tx - farCx) > farHalf || Math.abs(t.tz - farCz) > farHalf) {
        t.inst.visible = false;
      }
    }

    for (let dz = -farHalf; dz <= farHalf; dz++) {
      const tz = farCz + dz;
      const rz = ((tz % GRASS_FAR_RING) + GRASS_FAR_RING) % GRASS_FAR_RING;
      for (let dx = -farHalf; dx <= farHalf; dx++) {
        const tx = farCx + dx;
        const rx = ((tx % GRASS_FAR_RING) + GRASS_FAR_RING) % GRASS_FAR_RING;
        const tile = grassFarTiles[rz * GRASS_FAR_RING + rx];

        const estCx = (tx + 0.5) * GRASS_FAR_TILE;
        const estCz = (tz + 0.5) * GRASS_FAR_TILE;
        const dSq = (estCx - camPos.x) * (estCx - camPos.x) + (estCz - camPos.z) * (estCz - camPos.z);
        if (dSq < farMinSq || dSq > farMaxSq) {
          if (tile.tx === tx && tile.tz === tz) tile.inst.visible = false;
          continue;
        }

        if (tile.tx !== tx || tile.tz !== tz) {
          if (rebuilt < maxRebuildBudget) {
            populateGrassTile(tile, tx, tz, GRASS_FAR_TILE, GRASS_FAR_CLUSTERS, 10000);
            rebuilt++;
          } else {
            tile.inst.visible = false;
            continue;
          }
        }

        const targetCount = Math.round(tile.validCount * frac);
        tile.inst.count = targetCount;
        if (targetCount <= 0) {
          tile.inst.visible = false;
        } else if (!cullEnabled) {
          tile.inst.visible = true;
        } else {
          tile.inst.visible = culler.isSphereInView(tile.cx, tile.cy, tile.cz, 92, effMaxDist + 84, 32);
        }
      }
    }
  };

  // 6. 12 Collectible Frontier Gold Relics & Lockboxes for 100% World Exploration!
  const RELIC_LOCATIONS: [string, string, string, number, number][] = [
    ['rel_cinder', 'Outlaw’s Silver Locket', 'Cinder Ridge Overlook', -352 + REGION_SHIFT.cinder_ridge[0], 276 + REGION_SHIFT.cinder_ridge[1]],
    ['rel_creek', 'Sunken Stagecoach Strongbox', 'Hollow Creek Bank', -92 + REGION_SHIFT.hollow_creek[0], 134 + REGION_SHIFT.hollow_creek[1]],
    ['rel_trestle', 'Rail Surveyor’s Brass Compass', 'Hollow Creek Railway Bridge', -340, 420],
    ['rel_drybone_bank', 'Drybone Gold Nugget Pouch', 'Behind Drybone Bank', 90, -70],
    ['rel_drybone_tower', 'Water Tower Stash', 'Drybone Water Tower', 139, -58],
    ['rel_copper_mine', 'Pure Copper Ore Specimen', 'Copper Wells Headframe', -261 + CW_DX, -172 + CW_DZ],
    ['rel_copper_saw', 'Lumberjack’s Silver Watch', 'Copper Wells Sawmill', -241 + CW_DX, -187 + CW_DZ],
    ['rel_silver_well', 'Spanish Doubloon Chest', 'Silver Spur Mission', 246 + SS_DX, 171 + SS_DZ],
    ['rel_silver_plaza', 'Vaquero’s Gilded Spurs', 'Silver Spur Market', 252 + SS_DX, 245 + SS_DZ],
    ['rel_redrock_arch', 'Ancient Sandstone Arrowhead', 'Under Redrock Arch', 288 + RR_DX, -238 + RR_DZ],
    ['rel_redrock_butte', 'Regulator Bounty Ledger', 'Redrock Canyon Rim', 316 + RR_DX, -246 + RR_DZ],
    ['rel_ironwood', 'Golden Spike Keepsake', 'Ironwood Rail Depot', 432 + IW_DX, -418 + IW_DZ],
  ];
  const relicGoldMat = new THREE.MeshStandardMaterial({
    color: '#ffd26a',
    emissive: new THREE.Color('#d4932a'),
    emissiveIntensity: 0.75,
    roughness: 0.22,
    metalness: 0.9,
  });
  for (const [id, name, regionHint, rx, rz] of RELIC_LOCATIONS) {
    const rg = new THREE.Group();
    rg.position.set(rx, groundHeightAt(rx, rz) + 0.65, rz);
    const nugget = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 2), relicGoldMat);
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.04, 14, 36),
      new THREE.MeshBasicMaterial({ color: '#ffd978', transparent: true, opacity: 0.65 })
    );
    halo.rotation.x = Math.PI / 2;
    rg.add(nugget, halo);
    group.add(rg);
    relics.push({ id, name, regionHint, x: rx, z: rz, mesh: rg, collected: false });
  }

  // 7. Subtle 3D World Mission Beacon Pillar (makes active mission location unmistakably clear!)
  const beaconGroup = new THREE.Group();
  const beaconBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 1.35, 78, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#e06743',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beaconBeam.position.y = 39;
  const beaconRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.6, 0.14, 8, 24),
    new THREE.MeshBasicMaterial({ color: '#e6a850', transparent: true, opacity: 0.72 })
  );
  beaconRing.rotation.x = Math.PI / 2;
  beaconRing.position.y = 0.25;
  beaconGroup.add(beaconBeam, beaconRing);
  beaconGroup.visible = false;
  group.add(beaconGroup);

  const setMissionBeacon = (pos: { x: number; z: number } | null) => {
    if (!pos) {
      beaconGroup.visible = false;
      return;
    }
    beaconGroup.visible = true;
    beaconGroup.position.set(pos.x, groundHeightAt(pos.x, pos.z), pos.z);
  };

  // Populate pooled virtual point light rig & build Prebaked RTX Warm Night Ground Glow Pools + Lantern Halos!
  for (const vl of virtualLights) {
    lightRig.add(vl);
  }

  // Prebaked RTX-style indirect warm golden ground/porch/platform glow pools & volumetric lantern halos at night!
  const createNightGlowTexture = (size: number, halo: boolean): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);
    const half = size * 0.5;
    const g = ctx.createRadialGradient(half, half, 0, half, half, half * 0.96);
    if (halo) {
      g.addColorStop(0, 'rgba(255, 236, 186, 0.95)');
      g.addColorStop(0.24, 'rgba(255, 192, 98, 0.62)');
      g.addColorStop(0.58, 'rgba(235, 134, 46, 0.20)');
      g.addColorStop(1, 'rgba(195, 86, 22, 0.0)');
    } else {
      g.addColorStop(0, 'rgba(255, 212, 132, 0.88)');
      g.addColorStop(0.32, 'rgba(248, 168, 76, 0.44)');
      g.addColorStop(0.68, 'rgba(210, 114, 38, 0.13)');
      g.addColorStop(1, 'rgba(170, 78, 22, 0.0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.96, 0, Math.PI * 2);
    ctx.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const nightGlowPoolTex = createNightGlowTexture(128, false);
  const nightHaloTex = createNightGlowTexture(64, true);
  const nightGlowCount = virtualLights.length + 1; // all town/station lanterns + Cinder Ridge campfire
  const nightPoolGeo = new THREE.PlaneGeometry(1.0, 1.0);
  nightPoolGeo.rotateX(-Math.PI / 2);
  const nightPoolMat = new THREE.MeshBasicMaterial({
    map: nightGlowPoolTex,
    color: '#ffffff',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const nightGlowPoolsMesh = new THREE.InstancedMesh(nightPoolGeo, nightPoolMat, nightGlowCount);
  nightGlowPoolsMesh.frustumCulled = false;
  nightGlowPoolsMesh.visible = false;

  const haloPosArr = new Float32Array(nightGlowCount * 3);
  const haloColArr = new Float32Array(nightGlowCount * 3);
  const glowColorTmp = new THREE.Color();
  for (let i = 0; i < virtualLights.length; i++) {
    const vl = virtualLights[i];
    const gy = groundHeightAt(vl.x, vl.z) + 0.09;
    const radius = vl.isNightLantern
      ? Math.max(10.0, Math.min(20.0, vl.distance * 0.82))
      : Math.max(7.5, Math.min(12.0, vl.distance * 0.55));
    dummy.position.set(vl.x, gy, vl.z);
    dummy.rotation.set(0, (i * 1.13) % (Math.PI * 2), 0);
    dummy.scale.set(radius, 1, radius);
    dummy.updateMatrix();
    nightGlowPoolsMesh.setMatrixAt(i, dummy.matrix);
    glowColorTmp.setHex(vl.color).multiplyScalar(vl.isNightLantern ? 0.92 : 0.72);
    nightGlowPoolsMesh.setColorAt(i, glowColorTmp);

    haloPosArr[i * 3] = vl.x;
    haloPosArr[i * 3 + 1] = vl.y;
    haloPosArr[i * 3 + 2] = vl.z;
    haloColArr[i * 3] = glowColorTmp.r;
    haloColArr[i * 3 + 1] = glowColorTmp.g;
    haloColArr[i * 3 + 2] = glowColorTmp.b;
  }
  // Last slot: warm flickering Cinder Ridge campfire ground light-spill & ember corona!
  const cfIdx = virtualLights.length;
  dummy.position.set(campfirePos.x, campfirePos.y + 0.1, campfirePos.z);
  dummy.rotation.set(0, 0, 0);
  dummy.scale.set(16.5, 1, 16.5);
  dummy.updateMatrix();
  nightGlowPoolsMesh.setMatrixAt(cfIdx, dummy.matrix);
  glowColorTmp.set('#ff8d3a');
  nightGlowPoolsMesh.setColorAt(cfIdx, glowColorTmp);
  nightGlowPoolsMesh.instanceMatrix.needsUpdate = true;
  if (nightGlowPoolsMesh.instanceColor) nightGlowPoolsMesh.instanceColor.needsUpdate = true;
  nightGlowPoolsMesh.matrixAutoUpdate = false;
  nightGlowPoolsMesh.updateMatrix();

  haloPosArr[cfIdx * 3] = campfirePos.x;
  haloPosArr[cfIdx * 3 + 1] = campfirePos.y + 0.85;
  haloPosArr[cfIdx * 3 + 2] = campfirePos.z;
  haloColArr[cfIdx * 3] = 1.0;
  haloColArr[cfIdx * 3 + 1] = 0.56;
  haloColArr[cfIdx * 3 + 2] = 0.22;

  const nightHaloGeo = new THREE.BufferGeometry();
  nightHaloGeo.setAttribute('position', new THREE.BufferAttribute(haloPosArr, 3));
  nightHaloGeo.setAttribute('color', new THREE.BufferAttribute(haloColArr, 3));
  const nightHaloMat = new THREE.PointsMaterial({
    color: '#ffffff',
    map: nightHaloTex,
    vertexColors: true,
    size: 4.8,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const nightLanternHalosMesh = new THREE.Points(nightHaloGeo, nightHaloMat);
  nightLanternHalosMesh.frustumCulled = false;
  nightLanternHalosMesh.visible = false;

  const nightGlowGroup = new THREE.Group();
  nightGlowGroup.add(nightGlowPoolsMesh, nightLanternHalosMesh);
  group.add(nightGlowGroup);

  scene.add(group);
  group.updateMatrixWorld(true);

  // Build Rockstar RAGE-Style 1-Draw-Call Merged Town Super-LODs (SLODs) for all 4 frontier towns
  // BEFORE registerTownGroupChildren appends per-building lowProxy boxes (just 4 draw calls total!)
  const townSlodMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    fog: true,
  });
  const townSlods: TownSlod[] = [
    buildTownSlod('Drybone Gulch', townGroup, townSlodMat),
    buildTownSlod('Copper Wells', copperGroup, townSlodMat),
    buildTownSlod('Silver Spur', silverGroup, townSlodMat),
    buildTownSlod('Ironwood Town', ironwoodTownGroup, townSlodMat),
  ];
  const townSlodGroup = new THREE.Group();
  for (let i = 0; i < townSlods.length; i++) {
    townSlodGroup.add(townSlods[i].slodMesh);
  }
  townSlodGroup.matrixAutoUpdate = false;
  townSlodGroup.updateMatrix();
  group.add(townSlodGroup);

  // Build shared cheap Lambert proxy materials for distant low-poly building LODs (12-24 tris, zero PBR/shadows!)
  const lodProxyWallCache = new Map<number, THREE.MeshLambertMaterial>();
  const lodProxyRoofMat = new THREE.MeshLambertMaterial({ color: 0x34271f });
  const lodBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const getLodWallMat = (hex: number) => {
    let m = lodProxyWallCache.get(hex);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color: hex });
      lodProxyWallCache.set(hex, m);
    }
    return m;
  };

  const animatedSkip = new Set<THREE.Object3D>(barberPoles);
  const registerTownGroupChildren = (parent: THREE.Group, maxDist: number) => {
    const initialChildren = [...parent.children];
    for (const child of initialChildren) {
      if (child instanceof THREE.Light) continue;
      if (child.userData?.interiorDetail instanceof THREE.Group) {
        const ic = child.userData.interiorCenter as THREE.Vector3;
        const ir = (child.userData.interiorRadius as number) ?? 10;
        culler.registerExplicit(child.userData.interiorDetail, ic.x, ic.y, ic.z, ir, 52, 0, true);
      }
      let lowProxy: THREE.Object3D | undefined;
      const lm = child.userData?.lodMeta as
        | { width: number; depth: number; height: number; wallHex: number; roofHex: number }
        | undefined;
      if (lm) {
        const pg = new THREE.Group();
        pg.position.copy(child.position);
        pg.rotation.copy(child.rotation);
        const bodyProxy = new THREE.Mesh(lodBoxGeo, getLodWallMat(lm.wallHex));
        bodyProxy.scale.set(lm.width, lm.height, lm.depth);
        bodyProxy.position.y = lm.height * 0.5;
        bodyProxy.castShadow = false;
        bodyProxy.receiveShadow = false;
        const roofProxy = new THREE.Mesh(lodBoxGeo, lodProxyRoofMat);
        roofProxy.scale.set(lm.width + 0.5, 0.42, lm.depth + 0.6);
        roofProxy.position.y = lm.height + 0.2;
        roofProxy.castShadow = false;
        roofProxy.receiveShadow = false;
        pg.add(bodyProxy, roofProxy);
        pg.visible = false;
        parent.add(pg);
        freezeStaticHierarchy(pg);
        lowProxy = pg;
      }
      culler.registerFromObject(child, maxDist, 10, false, lowProxy, 'buildings');
      freezeStaticHierarchy(child, animatedSkip);
    }
  };
  registerTownGroupChildren(townGroup, 480);
  registerTownGroupChildren(copperGroup, 480);
  registerTownGroupChildren(silverGroup, 480);
  registerTownGroupChildren(depotGroup, 500);
  registerTownGroupChildren(ironwoodTownGroup, 500);

  // Register EVERY remaining landmark, camp, creek bridge, Redrock mesa/arch, relic, station & river bridge/trestle!
  const registerStaticGroupChildren = (
    parent: THREE.Group,
    maxDist: number,
    nearGuard = 10,
    category: CullCategory = 'buildings'
  ) => {
    for (const child of parent.children) {
      if (child instanceof THREE.Light || child === campfireFlame) continue;
      culler.registerFromObject(child, maxDist, nearGuard, false, undefined, category);
      freezeStaticHierarchy(child, animatedSkip);
    }
  };
  registerStaticGroupChildren(campGroup, 720, 12, 'buildings');
  registerStaticGroupChildren(creekGroup, 820, 14, 'buildings');
  registerStaticGroupChildren(canyonGroup, 1950, 36, 'landmarks');
  for (const relic of relics) {
    culler.registerFromObject(relic.mesh, 320, 8, false, undefined, 'props');
  }
  waterMesh.matrixAutoUpdate = false;
  waterMesh.updateMatrix();

  // Smooth continuous 15-minute Day/Night + Weather + Advanced Lighting Engine
  const fogColorTmp = new THREE.Color('#b8d2e6');
  const tmpTop = new THREE.Color();
  const tmpMid = new THREE.Color();
  const tmpHor = new THREE.Color();
  const tmpSunCol = new THREE.Color();
  const tmpHemiSky = new THREE.Color();
  const tmpHemiGnd = new THREE.Color();
  const tmpBounceCol = new THREE.Color();
  const sunDirVec = new THREE.Vector3();
  const moonDirVec = new THREE.Vector3();

  const setFogScale = (drawDistanceMeters: number, photoFogOverride = 1.0) => {
    currentObjectDrawDist = Math.max(180, drawDistanceMeters);
    currentTerrainDrawDist = computeTerrainDrawDistance(currentObjectDrawDist);
    customFogMult = Math.max(0, photoFogOverride);
    weatherSystem.setDrawDistance(currentObjectDrawDist);
  };

  const update = (
    dt: number,
    elapsed: number,
    dayTimeHours: number,
    weather: WeatherType,
    targetPos: THREE.Vector3,
    cameraPos: THREE.Vector3
  ) => {
    const h = ((dayTimeHours % 24) + 24) % 24;

    // Sample continuous 24-hour celestial keyframes
    let a = SKY_KEYFRAMES[0];
    let b = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1];
    for (let i = 0; i < SKY_KEYFRAMES.length - 1; i++) {
      if (h >= SKY_KEYFRAMES[i].hour && h <= SKY_KEYFRAMES[i + 1].hour) {
        a = SKY_KEYFRAMES[i];
        b = SKY_KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.001, b.hour - a.hour);
    const rawT = THREE.MathUtils.clamp((h - a.hour) / span, 0, 1);
    // Cubic Hermite smoothstep eliminates hard slope kinks at keyframe boundaries!
    const t = rawT * rawT * (3 - 2 * rawT);

    const nightFactor = THREE.MathUtils.lerp(a.nightFactor, b.nightFactor, t);
    const dayFactor = 1 - nightFactor;

    // Update dynamic weather & retrieve atmospheric modifiers (including lightning flash & rain wetness!)
    const weatherRes = weatherSystem.update(dt, weather, targetPos, dayFactor);
    const wm = weatherRes.mods;
    const flashBoost = wm.lightningFlash;

    tmpTop.copy(a.skyTop).lerp(b.skyTop, t).lerp(wm.skyTint, wm.skyTintStrength * 0.7);
    tmpMid.copy(a.skyMid).lerp(b.skyMid, t).lerp(wm.skyTint, wm.skyTintStrength);
    tmpHor.copy(a.skyHorizon).lerp(b.skyHorizon, t).lerp(wm.skyTint, wm.skyTintStrength);
    fogColorTmp.copy(a.fogColor).lerp(b.fogColor, t).lerp(wm.skyTint, wm.skyTintStrength);
    if (flashBoost > 0.005) {
      const fAmt = Math.min(0.68, flashBoost * 0.55);
      tmpTop.lerp(tmpSunCol.set('#dce8ff'), fAmt);
      tmpMid.lerp(tmpSunCol, fAmt * 0.9);
      tmpHor.lerp(tmpSunCol, fAmt * 0.65);
      fogColorTmp.lerp(tmpSunCol, fAmt * 0.45);
    }

    skyUniforms.uTop.value.copy(tmpTop);
    skyUniforms.uMid.value.copy(tmpMid);
    skyUniforms.uHorizon.value.copy(tmpHor);
    skyUniforms.uNightFactor.value = nightFactor;

    // Blend fog color softly toward live horizon sky color so unloaded terrain chunks dissolve invisibly into the sky!
    fogColorTmp.lerp(tmpHor, 0.45);
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(fogColorTmp);
    }
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(fogColorTmp);
      const baseFog = THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, t);
      const todFogRatio = Math.max(1.0, baseFog / 0.00095);
      // Shorter draw distances (< 4800m): smoothly mask unloaded terrain chunk edge.
      // Full-map draw distance (>= 4800m, all 64 terrain chunks loaded): ultra-clear scenic visibility!
      const edgeMaskDensity = 1.96 / Math.max(260, currentTerrainDrawDist - 95);
      const fullMapFactor = THREE.MathUtils.smoothstep(currentTerrainDrawDist, 3600, 4800);
      const clearFullMapDensity = THREE.MathUtils.lerp(0.000086, 0.00006, dayFactor);
      const clearBaseDensity = THREE.MathUtils.lerp(
        edgeMaskDensity * todFogRatio,
        clearFullMapDensity,
        fullMapFactor
      );
      // Rain, overcast & sandstorms dynamically thicken fog naturally according to storm heaviness!
      const stormLift =
        1 +
        wm.overcastIntensity * 0.22 +
        wm.rainIntensity * 0.35 +
        wm.dustIntensity * 0.65;
      scene.fog.density = (clearBaseDensity * stormLift + wm.fogBoost) * customFogMult;
    }

    // True orbital Sun & Moon arc across the frontier sky (6:00 sunrise East -> 12:00 zenith -> 18:00 sunset West)
    const sunAngle = ((h - 6) / 24) * Math.PI * 2;
    sunDirVec.set(Math.cos(sunAngle) * 0.92, Math.sin(sunAngle), -0.38).normalize();
    moonDirVec.copy(sunDirVec).negate();
    skyUniforms.uSunDir.value.copy(sunDirVec);

    // GLITCH-FREE DAY/NIGHT CROSSOVER:
    // Fade directional sun/moon intensity smoothly to strictly 0.0 BEFORE switching direction at sunDirVec.y === 0,
    // so the directional shadow light NEVER teleports across the sky while visible!
    const isSunSide = sunDirVec.y >= 0;
    const activeCelestialDir = isSunSide ? sunDirVec : moonDirVec;
    const activeElev = activeCelestialDir.y;
    const horizonFade = THREE.MathUtils.smoothstep(activeElev, 0.015, 0.16);

    tmpSunCol.copy(a.sunColor).lerp(b.sunColor, t);
    skyUniforms.uSunColor.value.copy(tmpSunCol);
    if (flashBoost > 0.01) {
      sunLight.color.copy(tmpSunCol).lerp(tmpHemiSky.set('#d8e8ff'), Math.min(0.85, flashBoost));
    } else {
      sunLight.color.copy(tmpSunCol);
    }
    const rawSunInt = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, t);
    sunLight.intensity = rawSunInt * wm.sunMult * horizonFade + flashBoost * 2.6;

    const lightDist = 175;
    const rawLy = activeCelestialDir.y * lightDist;
    // Soft hyperbolic clamp keeps shadow camera smoothly elevated near the horizon with zero kinks!
    const smoothLy = Math.sqrt(rawLy * rawLy + 38 * 38);
    sunLight.target.position.set(targetPos.x, targetPos.y, targetPos.z);
    sunLight.position.set(
      targetPos.x + activeCelestialDir.x * lightDist,
      targetPos.y + smoothLy,
      targetPos.z + activeCelestialDir.z * lightDist
    );

    // Opposite-side Radiosity Bounce Light (also fades smoothly through 0 at horizon crossover!)
    tmpBounceCol.copy(a.bounceColor).lerp(b.bounceColor, t);
    bounceLight.color.copy(tmpBounceCol);
    bounceLight.intensity = THREE.MathUtils.lerp(a.bounceIntensity, b.bounceIntensity, t) * wm.sunMult * horizonFade;
    bounceLight.target.position.set(targetPos.x, targetPos.y, targetPos.z);
    bounceLight.position.set(
      targetPos.x - activeCelestialDir.x * 110,
      targetPos.y + 42,
      targetPos.z - activeCelestialDir.z * 110
    );

    // Keep Sky Dome, Sun & Moon strictly centered on live camera with smooth horizon & weather opacity fades!
    skyDome.position.copy(cameraPos);
    const skyClearVis = Math.max(0, 1 - wm.skyTintStrength * 1.45);
    const sunVisAlpha = THREE.MathUtils.smoothstep(sunDirVec.y, -0.04, 0.09) * skyClearVis;
    sunDiscMat.opacity = sunVisAlpha;
    sunDisc.visible = sunVisAlpha > 0.01;
    sunDisc.position.copy(sunDirVec).multiplyScalar(6900).add(cameraPos);

    const moonVisAlpha =
      THREE.MathUtils.smoothstep(moonDirVec.y, -0.03, 0.1) *
      THREE.MathUtils.smoothstep(nightFactor, 0.15, 0.55) *
      skyClearVis;
    moonDiscMat.opacity = moonVisAlpha;
    moonDisc.visible = moonVisAlpha > 0.01;
    moonDisc.position.copy(moonDirVec).multiplyScalar(6900).add(cameraPos);

    // Gently boost hemisphere fill right during twilight horizon crossover & deepen ambient light at dark midnight!
    const twilightFill = (1 - horizonFade) * 0.11;
    tmpHemiSky.copy(a.hemiSky).lerp(b.hemiSky, t);
    tmpHemiGnd.copy(a.hemiGround).lerp(b.hemiGround, t);
    hemiLight.color.copy(tmpHemiSky);
    hemiLight.groundColor.copy(tmpHemiGnd);
    hemiLight.intensity = THREE.MathUtils.lerp(a.hemiIntensity, b.hemiIntensity, t) + twilightFill + flashBoost * 0.9;
    ambientLight.intensity = THREE.MathUtils.lerp(0.045, 0.24, dayFactor) + flashBoost * 0.18;
    scene.environmentIntensity = THREE.MathUtils.lerp(a.envIntensity, b.envIntensity, t) + flashBoost * 0.25;

    // Post-Rain RTX-Style Wet Sheen across terrain, muddy roads, buildings, bridges & railway surfaces!
    const wet = wm.rainWetness;
    terrainMat.roughness = THREE.MathUtils.lerp(0.92, 0.42, wet);
    terrainMat.metalness = THREE.MathUtils.lerp(0.03, 0.08, wet);
    terrainMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 1.48, wet);

    mudRoadMat.roughness = THREE.MathUtils.lerp(0.46, 0.06, wet);
    mudRoadMat.metalness = THREE.MathUtils.lerp(0.06, 0.3, wet);
    mudRoadMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 3.1, wet);

    mudPatchMat.roughness = THREE.MathUtils.lerp(0.38, 0.05, wet);
    mudPatchMat.metalness = THREE.MathUtils.lerp(0.08, 0.32, wet);
    mudPatchMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 3.2, wet);

    woodMat.roughness = THREE.MathUtils.lerp(0.84, 0.16, wet);
    woodMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 2.4, wet);
    woodDarkMat.roughness = THREE.MathUtils.lerp(0.88, 0.15, wet);
    woodDarkMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 2.45, wet);
    roofMat.roughness = THREE.MathUtils.lerp(0.9, 0.14, wet);
    roofMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 2.6, wet);
    sandstoneMat.roughness = THREE.MathUtils.lerp(0.9, 0.22, wet);
    sandstoneMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 2.2, wet);
    crateMat.roughness = THREE.MathUtils.lerp(0.86, 0.18, wet);
    crateMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 2.25, wet);
    ironMat.roughness = THREE.MathUtils.lerp(0.48, 0.12, wet);
    ironMat.envMapIntensity = THREE.MathUtils.lerp(1.0, 2.65, wet);
    railway.setWetness(wet);

    // Campfire organic flicker
    const flicker =
      Math.sin(elapsed * 13.7) * 0.45 +
      Math.sin(elapsed * 23.1 + 1.4) * 0.3 +
      Math.cos(elapsed * 7.9) * 0.25;
    campfireLight.intensity = 4.9 + flicker * 1.1;
    campfireFlame.scale.set(1 + flicker * 0.08, 1 + flicker * 0.18, 1 + flicker * 0.08);

    // Update 4-slot GPU PointLight pool + Prebaked RTX Warm Night Ground Glow Pools, Halos & Emissive Windows!
    const targetLantern = THREE.MathUtils.lerp(a.lanternIntensity, b.lanternIntensity, t);
    lightRig.update(cameraPos, elapsed, targetLantern);

    const nightGlowRamp = THREE.MathUtils.smoothstep(nightFactor, 0.06, 0.78);
    windowGlowMat.emissiveIntensity = THREE.MathUtils.lerp(0.32, 1.95, nightGlowRamp);
    lampGlobeMat.emissiveIntensity = THREE.MathUtils.lerp(0.45, 2.55, nightGlowRamp);
    const showNightGlow = nightGlowRamp > 0.01 && nightGlowGroup.visible;
    nightGlowPoolsMesh.visible = showNightGlow;
    nightLanternHalosMesh.visible = showNightGlow;
    if (showNightGlow) {
      const gentlePulse = 1 + Math.sin(elapsed * 5.2) * 0.035 + Math.cos(elapsed * 8.7) * 0.02;
      nightPoolMat.opacity = nightGlowRamp * 0.44 * gentlePulse;
      nightHaloMat.opacity = nightGlowRamp * 0.62 * gentlePulse;
    }

    // Rotate Hair Saloon Barber Poles, Frontier Relics & subtle Mission Beacon pulse
    for (const pole of barberPoles) {
      pole.rotation.y = elapsed * 2.2;
    }
    for (const rel of relics) {
      if (!rel.collected) {
        rel.mesh.rotation.y = elapsed * 1.8;
        rel.mesh.position.y = groundHeightAt(rel.x, rel.z) + 0.65 + Math.sin(elapsed * 2.8 + rel.x) * 0.14;
      }
    }
    if (beaconGroup.visible) {
      beaconRing.rotation.z = elapsed * 0.9;
    }

    // Simulated Hollow Creek downstream river current, ripple flow & particle water layer!
    waterUniforms.uWaterTime.value = elapsed;
    waterUniforms.uWaterSunDir.value.copy(sunDirVec);
    waterUniforms.uWaterSunColor.value.copy(tmpSunCol);
    waterUniforms.uWaterSkyHorizon.value.copy(tmpHor);
    waterUniforms.uWaterSkyTop.value.copy(tmpTop);
    waterUniforms.uWaterDayFactor.value = dayFactor;
    waterUniforms.uWaterStormChop.value = Math.min(1, wm.rainIntensity * 0.85 + wm.dustIntensity * 0.7);
    textures.waterColor.offset.x = (elapsed * 0.055 * 0.77) % 1;
    textures.waterColor.offset.y = (elapsed * 0.055 * 0.64) % 1;
    textures.waterNormal.offset.x = (elapsed * 0.082 * 0.77 + Math.sin(elapsed * 0.35) * 0.02) % 1;
    textures.waterNormal.offset.y = (elapsed * 0.082 * 0.64) % 1;
    riverWaterFx.update(dt, elapsed, cameraPos, dayFactor, lastPhotoLodFlag ? 680 : currentObjectDrawDist);

    return { thunderClap: weatherRes.thunderClap, wetness: wm.rainWetness };
  };

  let prevBeaconVisible = false;
  const setMapCaptureMode = (capturing: boolean) => {
    if (capturing) {
      prevBeaconVisible = beaconGroup.visible;
      skyDome.visible = false;
      sunDisc.visible = false;
      moonDisc.visible = false;
      weatherSystem.group.visible = false;
      riverWaterFx.group.visible = false;
      nightGlowGroup.visible = false;
      beaconGroup.visible = false;
      // Ensure all 64 terrain chunks are visible at full LOD0 during full 4.4km overhead world map capture!
      for (let i = 0; i < terrainChunks.length; i++) {
        const ch = terrainChunks[i];
        if (ch.currentLod !== 0) {
          ch.currentLod = 0;
          ch.mesh.geometry = ch.lod0;
        }
        ch.mesh.visible = true;
      }
      // Show crisp full-detail towns & hide distant Town SLOD silhouettes during overhead world map capture!
      for (let i = 0; i < townSlods.length; i++) {
        const slod = townSlods[i];
        slod.slodMesh.visible = false;
        for (let j = 0; j < slod.detailObjects.length; j++) {
          slod.detailObjects[j].visible = true;
        }
      }
      // Temporarily hide grass rings during 4.4km overhead capture so distant ground stays uniform & clean
      for (const pool of [grassNearTiles, grassFarTiles]) {
        for (let i = 0; i < pool.length; i++) pool[i].inst.visible = false;
      }
    } else {
      skyDome.visible = true;
      weatherSystem.group.visible = true;
      riverWaterFx.group.visible = true;
      nightGlowGroup.visible = true;
      beaconGroup.visible = prevBeaconVisible;
    }
  };

  const dispose = () => {
    railway.dispose(scene);
    weatherSystem.dispose(scene);
    group.remove(riverWaterFx.group);
    riverWaterFx.dispose();
    group.remove(nightGlowGroup);
    nightPoolGeo.dispose();
    nightPoolMat.dispose();
    nightGlowPoolTex.dispose();
    nightHaloGeo.dispose();
    nightHaloMat.dispose();
    nightHaloTex.dispose();
    ironwoodWelcomeTex.dispose();
    liverySignTex.dispose();
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    // Dispose ALL 3 prebuilt LOD geometries per terrain chunk (including currently unbound LOD levels!)
    for (let i = 0; i < terrainChunks.length; i++) {
      const ch = terrainChunks[i];
      for (const g of [ch.lod0, ch.lod1, ch.lod2]) {
        if (!disposedGeos.has(g)) {
          disposedGeos.add(g);
          g.dispose();
        }
      }
    }
    // Dispose all 4 merged Town SLOD geometries & shared SLOD Lambert material
    for (let i = 0; i < townSlods.length; i++) {
      const g = townSlods[i].slodMesh.geometry;
      if (!disposedGeos.has(g)) {
        disposedGeos.add(g);
        g.dispose();
      }
    }
    if (!disposedMats.has(townSlodMat)) {
      disposedMats.add(townSlodMat);
      townSlodMat.dispose();
    }
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (!disposedGeos.has(obj.geometry)) {
          disposedGeos.add(obj.geometry);
          obj.geometry.dispose();
        }
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => {
            if (!disposedMats.has(m)) {
              disposedMats.add(m);
              m.dispose();
            }
          });
        } else if (obj.material && !disposedMats.has(obj.material)) {
          disposedMats.add(obj.material);
          obj.material.dispose();
        }
      }
    });
    scene.remove(group);
  };

  // Dynamic Graphics-Driven Adaptive LOD & Unified Unturned-Style Draw State!
  let currentLodQuality: LodQuality = 'high';
  let modelLodDist = 165;
  let lastLodCamX = 1e9;
  let lastLodCamZ = 1e9;
  let lastLodObjDist = -1;

  const setLodQuality = (lodQuality: LodQuality, customModelLodDist?: number) => {
    currentLodQuality = lodQuality;
    if (customModelLodDist !== undefined) {
      modelLodDist = Math.max(30, customModelLodDist);
    } else {
      modelLodDist =
        lodQuality === 'low' ? 62 : lodQuality === 'medium' ? 105 : lodQuality === 'high' ? 165 : 245;
    }
    updateDistanceTextureLodUniforms(distTexLodUniforms, lodQuality);
    // Force immediate adaptive foliage LOD repack on next frame
    for (let c = 0; c < pineCellLods.length; c++) {
      pineCellLods[c].allFarPacked = false;
    }
    lastLodCamX = 1e9;
    lastLodCamZ = 1e9;
  };

  const setEffectsQuality = (quality: LodQuality) => {
    weatherSystem.setQualityLevel(quality);
    riverWaterFx.setQuality(quality);
  };

  const snapWeather = (weather: WeatherType) => {
    weatherSystem.snapToWeather(weather);
  };

  const setCloudsVisible = (visible: boolean) => {
    weatherSystem.setCloudsVisible(visible);
  };

  // Restrict real-time shadow casting on minor foliage/rock/cactus props on Low shadow quality
  // (cuts shadow-map GPU pass vertex count by ~75% while keeping player, horse, train & buildings shadowed!)
  const applyShadowBudget = (shadowQuality: ShadowQuality) => {
    const castFoliageShadows = shadowQuality === 'medium' || shadowQuality === 'ultra';
    for (let i = 0; i < pineCellLods.length; i++) {
      const c = pineCellLods[i];
      c.trunkInst.castShadow = castFoliageShadows;
      c.crown1Inst.castShadow = castFoliageShadows;
      c.crown2Inst.castShadow = shadowQuality === 'ultra';
      c.crown3Inst.castShadow = shadowQuality === 'ultra';
      c.ultraPineInst.castShadow = castFoliageShadows;
    }
    for (let i = 0; i < rockCellLods.length; i++) {
      rockCellLods[i].highInst.castShadow = shadowQuality === 'ultra';
    }
    for (let i = 0; i < cactusCellLods.length; i++) {
      const c = cactusCellLods[i];
      c.cStemInst.castShadow = castFoliageShadows;
      c.cArmLInst.castShadow = shadowQuality === 'ultra';
      c.cArmRInst.castShadow = shadowQuality === 'ultra';
    }
  };

  const repackFoliageLods = (
    camX: number,
    camZ: number,
    objectDrawDist: number,
    photoFullWorld = false
  ) => {
    // Adaptive 3D-to-2D Tree LOD driven dynamically by Draw Distance & LOD Quality (100% of in-range trees loaded!)
    const adaptiveTreeLod = computeAdaptiveTreeLodDistance(objectDrawDist, currentLodQuality);
    const effTreeDist = photoFullWorld
      ? 10000
      : currentLodQuality === 'ultra'
      ? objectDrawDist + 1
      : Math.min(adaptiveTreeLod, objectDrawDist);
    const effTreeDistSq = effTreeDist * effTreeDist;
    const effModelDist = photoFullWorld ? 10000 : Math.min(modelLodDist, objectDrawDist);
    const effModelDistSq = effModelDist * effModelDist;
    const objDistSq = photoFullWorld ? 1e12 : objectDrawDist * objectDrawDist;

    // 1. Per-Tree 3D (>=58% High-Quality Transparent + Sculpted Boughs) <-> 2D `LOD Tree.png` Billboard Partitioning
    for (let c = 0; c < pineCellLods.length; c++) {
      const cell = pineCellLods[c];
      const clampedX = Math.max(cell.minX, Math.min(camX, cell.maxX));
      const clampedZ = Math.max(cell.minZ, Math.min(camZ, cell.maxZ));
      const minCellDistSq = (camX - clampedX) * (camX - clampedX) + (camZ - clampedZ) * (camZ - clampedZ);

      // Load ALL 100% of trees within Draw Distance (no artificial tree density throttling!)
      const activeTreeLimit = cell.list.length;
      if (activeTreeLimit <= 0 || (!photoFullWorld && minCellDistSq > objDistSq)) {
        cell.trunkInst.count = 0;
        cell.crown1Inst.count = 0;
        cell.crown2Inst.count = 0;
        cell.crown3Inst.count = 0;
        cell.ultraPineInst.count = 0;
        cell.lodTreeInst.count = 0;
        cell.allFarPacked = false;
        continue;
      }

      // Compute farthest corner distance of cell AABB to know whether the cell straddles objectDrawDist
      const farDx = Math.max(Math.abs(camX - cell.minX), Math.abs(camX - cell.maxX));
      const farDz = Math.max(Math.abs(camZ - cell.minZ), Math.abs(camZ - cell.maxZ));
      const maxCellDistSq = farDx * farDx + farDz * farDz;

      if (minCellDistSq > effTreeDistSq && (photoFullWorld || maxCellDistSq <= objDistSq)) {
        if (cell.allFarPacked) continue;
        // Pack entire distant cell (strictly inside objectDrawDist) into ultra-fast 2-tri `LOD Tree.png` billboards once!
        for (let i = 0; i < activeTreeLimit; i++) {
          const p = cell.list[i];
          dummy.position.set(p.x, p.y + 5.15 * p.s, p.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(p.s);
          dummy.updateMatrix();
          cell.lodTreeInst.setMatrixAt(i, dummy.matrix);
        }
        cell.trunkInst.count = 0;
        cell.crown1Inst.count = 0;
        cell.crown2Inst.count = 0;
        cell.crown3Inst.count = 0;
        cell.ultraPineInst.count = 0;
        cell.lodTreeInst.count = activeTreeLimit;
        cell.lodTreeInst.instanceMatrix.needsUpdate = true;
        cell.allFarPacked = true;
        continue;
      }

      cell.allFarPacked = false;
      let trunkCount = 0;
      let boughCount = 0;
      let transCount = 0;
      let farCount = 0;
      for (let i = 0; i < activeTreeLimit; i++) {
        const p = cell.list[i];
        const dx = p.x - camX;
        const dz = p.z - camZ;
        const dSq = dx * dx + dz * dz;
        if (!photoFullWorld && dSq > objDistSq) continue;
        if (dSq <= effTreeDistSq) {
          const tIdx = trunkCount++;
          dummy.position.set(p.x, p.y + 2.4 * p.s, p.z);
          dummy.rotation.set(0, p.rot, 0);
          dummy.scale.setScalar(p.s);
          dummy.updateMatrix();
          cell.trunkInst.setMatrixAt(tIdx, dummy.matrix);

          if (ultraFoliageAllTransparent || p.isTransparent) {
            const uIdx = transCount++;
            dummy.position.set(p.x, p.y + 6.2 * p.s, p.z);
            dummy.rotation.set(0, p.rot, 0);
            dummy.scale.setScalar(p.s);
            dummy.updateMatrix();
            cell.ultraPineInst.setMatrixAt(uIdx, dummy.matrix);
            pineColorTmp.setRGB(p.shade * 0.92, p.shade * 1.0, p.shade * 0.88);
            cell.ultraPineInst.setColorAt(uIdx, pineColorTmp);
          } else {
            const bIdx = boughCount++;
            dummy.position.set(p.x, p.y + 4.4 * p.s, p.z);
            dummy.rotation.set(0, p.rot, 0);
            dummy.scale.setScalar(p.s);
            dummy.updateMatrix();
            cell.crown1Inst.setMatrixAt(bIdx, dummy.matrix);

            dummy.position.set(p.x, p.y + 6.5 * p.s, p.z);
            dummy.rotation.set(0, p.rot + 0.7, 0);
            dummy.updateMatrix();
            cell.crown2Inst.setMatrixAt(bIdx, dummy.matrix);

            dummy.position.set(p.x, p.y + 8.4 * p.s, p.z);
            dummy.rotation.set(0, p.rot + 1.4, 0);
            dummy.updateMatrix();
            cell.crown3Inst.setMatrixAt(bIdx, dummy.matrix);
          }
        } else {
          const idx = farCount++;
          dummy.position.set(p.x, p.y + 5.15 * p.s, p.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(p.s);
          dummy.updateMatrix();
          cell.lodTreeInst.setMatrixAt(idx, dummy.matrix);
        }
      }
      cell.trunkInst.count = trunkCount;
      cell.crown1Inst.count = boughCount;
      cell.crown2Inst.count = boughCount;
      cell.crown3Inst.count = boughCount;
      cell.ultraPineInst.count = transCount;
      cell.lodTreeInst.count = farCount;
      cell.trunkInst.instanceMatrix.needsUpdate = true;
      cell.crown1Inst.instanceMatrix.needsUpdate = true;
      cell.crown2Inst.instanceMatrix.needsUpdate = true;
      cell.crown3Inst.instanceMatrix.needsUpdate = true;
      cell.ultraPineInst.instanceMatrix.needsUpdate = true;
      if (cell.ultraPineInst.instanceColor) cell.ultraPineInst.instanceColor.needsUpdate = true;
      cell.lodTreeInst.instanceMatrix.needsUpdate = true;
    }

    // 2. Per-Boulder Sculpted <-> 20-Tri Icosahedron LOD (unloads cleanly beyond objectDrawDist!)
    for (let c = 0; c < rockCellLods.length; c++) {
      const cell = rockCellLods[c];
      let nearCount = 0;
      let farCount = 0;
      for (let i = 0; i < cell.list.length; i++) {
        const p = cell.list[i];
        const dx = p.x - camX;
        const dz = p.z - camZ;
        const dSq = dx * dx + dz * dz;
        if (!photoFullWorld && dSq > objDistSq) continue;
        dummy.position.set(p.x, p.y + 0.45 * p.s, p.z);
        dummy.rotation.set(p.rx, p.ry, p.rz);
        dummy.scale.set(p.s * 1.2, p.s * 0.78, p.s);
        dummy.updateMatrix();
        if (dSq <= effModelDistSq) {
          cell.highInst.setMatrixAt(nearCount++, dummy.matrix);
        } else {
          cell.lowInst.setMatrixAt(farCount++, dummy.matrix);
        }
      }
      cell.highInst.count = nearCount;
      cell.lowInst.count = farCount;
      cell.highInst.instanceMatrix.needsUpdate = true;
      cell.lowInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Per-Cactus Ribbed+Arms <-> 6-Sided Simple Cylinder LOD (unloads cleanly beyond objectDrawDist!)
    for (let c = 0; c < cactusCellLods.length; c++) {
      const cell = cactusCellLods[c];
      let nearCount = 0;
      let farCount = 0;
      for (let i = 0; i < cell.list.length; i++) {
        const p = cell.list[i];
        const dx = p.x - camX;
        const dz = p.z - camZ;
        const dSq = dx * dx + dz * dz;
        if (!photoFullWorld && dSq > objDistSq) continue;
        if (dSq <= effModelDistSq) {
          const idx = nearCount++;
          dummy.position.set(p.x, p.y + 1.55 * p.s, p.z);
          dummy.rotation.set(0, p.rot, 0);
          dummy.scale.setScalar(p.s);
          dummy.updateMatrix();
          cell.cStemInst.setMatrixAt(idx, dummy.matrix);
          dummy.position.set(p.x, p.y + 1.35 * p.s, p.z);
          dummy.updateMatrix();
          cell.cArmLInst.setMatrixAt(idx, dummy.matrix);
          dummy.position.set(p.x, p.y + 1.75 * p.s, p.z);
          dummy.updateMatrix();
          cell.cArmRInst.setMatrixAt(idx, dummy.matrix);
        } else {
          const idx = farCount++;
          dummy.position.set(p.x, p.y + 1.55 * p.s, p.z);
          dummy.rotation.set(0, p.rot, 0);
          dummy.scale.setScalar(p.s);
          dummy.updateMatrix();
          cell.cLowInst.setMatrixAt(idx, dummy.matrix);
        }
      }
      cell.cStemInst.count = nearCount;
      cell.cArmLInst.count = nearCount;
      cell.cArmRInst.count = nearCount;
      cell.cLowInst.count = farCount;
      cell.cStemInst.instanceMatrix.needsUpdate = true;
      cell.cArmLInst.instanceMatrix.needsUpdate = true;
      cell.cArmRInst.instanceMatrix.needsUpdate = true;
      cell.cLowInst.instanceMatrix.needsUpdate = true;
    }
  };

  const showAllForWarmup = () => {
    // Ensure ALL 64 terrain chunks, Town SLOD skyline proxies, high-detail meshes, AND distant 2D billboard / low-poly proxies
    // render on frame 0 so every shader program & VBO is resident in VRAM with zero runtime stutter!
    for (let i = 0; i < terrainChunks.length; i++) {
      terrainChunks[i].mesh.visible = true;
    }
    for (let i = 0; i < townSlods.length; i++) {
      const slod = townSlods[i];
      slod.slodMesh.visible = true;
      for (let j = 0; j < slod.detailObjects.length; j++) {
        slod.detailObjects[j].visible = true;
      }
    }
    for (const stGrp of railway.stationGroups) stGrp.visible = true;
    for (const trGrp of railway.trestleGroups) trGrp.visible = true;
    nightGlowPoolsMesh.visible = true;
    nightLanternHalosMesh.visible = true;
    for (const cell of pineCellLods) {
      cell.allFarPacked = false;
      cell.trunkInst.count = cell.list.length;
      cell.crown1Inst.count = cell.list.length;
      cell.crown2Inst.count = cell.list.length;
      cell.crown3Inst.count = cell.list.length;
      cell.ultraPineInst.count = cell.list.length;
      cell.lodTreeInst.count = cell.list.length;
    }
    for (const cell of rockCellLods) {
      cell.highInst.count = cell.list.length;
      cell.lowInst.count = cell.list.length;
    }
    for (const cell of cactusCellLods) {
      cell.cStemInst.count = cell.list.length;
      cell.cArmLInst.count = cell.list.length;
      cell.cArmRInst.count = cell.list.length;
      cell.cLowInst.count = cell.list.length;
    }
    culler.showAll(true);
    // Pre-populate both near & far grass rings around Cinder Ridge Camp for shader warm-up on frame 0
    if (!grassWarmupPopulated) {
      grassWarmupPopulated = true;
      updateStreamingGrass(
        new THREE.Vector3(campX, 0, campZ),
        false,
        420,
        GRASS_NEAR_RING * GRASS_NEAR_RING + GRASS_FAR_RING * GRASS_FAR_RING
      );
    }
    setGrassDensity(Math.max(10, currentGrassDensityPct));
  };

  const applyCameraCulling = (
    camera: THREE.PerspectiveCamera,
    cameraPos: THREE.Vector3,
    enabled: boolean,
    objectDrawDist: number,
    photoFullWorld = false
  ) => {
    const safeObjDist = Math.max(180, objectDrawDist);
    currentObjectDrawDist = safeObjDist;
    const terrainDrawDist = computeTerrainDrawDistance(safeObjDist);
    currentTerrainDrawDist = terrainDrawDist;
    weatherSystem.setDrawDistance(photoFullWorld ? 6500 : safeObjDist);

    // In Photo Mode, repack full-world 3D foliage once on entry (and don't re-cull buildings/props/landmarks!)
    const repackThreshSq = photoFullWorld ? 1e12 : 64;
    const movedSq =
      (cameraPos.x - lastLodCamX) * (cameraPos.x - lastLodCamX) +
      (cameraPos.z - lastLodCamZ) * (cameraPos.z - lastLodCamZ);
    if (
      movedSq > repackThreshSq ||
      Math.abs(safeObjDist - lastLodObjDist) > 1.0 ||
      photoFullWorld !== lastPhotoLodFlag
    ) {
      lastLodCamX = cameraPos.x;
      lastLodCamZ = cameraPos.z;
      lastLodObjDist = safeObjDist;
      lastPhotoLodFlag = photoFullWorld;
      repackFoliageLods(cameraPos.x, cameraPos.z, safeObjDist, photoFullWorld);
    }

    const camX = cameraPos.x;
    const camY = cameraPos.y;
    const camZ = cameraPos.z;

    if (photoFullWorld) {
      // Render the ENTIRE 4.4km world with Distant Horizons 3-LOD terrain (LOD0 <=900m, LOD1 900-2200m, LOD2 >2200m)
      // + all full-detail buildings/models/trees (Town SLODs hidden so full detail towns render cleanly)!
      const photoLod0Sq = 900 * 900;
      const photoLod1Sq = 2200 * 2200;
      for (let i = 0; i < terrainChunks.length; i++) {
        const ch = terrainChunks[i];
        ch.mesh.visible = true;
        const dx = camX - ch.cx;
        const dz = camZ - ch.cz;
        const centerDistSq = dx * dx + dz * dz;
        const targetLod: 0 | 1 | 2 =
          centerDistSq <= photoLod0Sq ? 0 : centerDistSq <= photoLod1Sq ? 1 : 2;
        if (ch.currentLod !== targetLod) {
          ch.currentLod = targetLod;
          ch.mesh.geometry = targetLod === 0 ? ch.lod0 : targetLod === 1 ? ch.lod1 : ch.lod2;
        }
      }
      for (let i = 0; i < townSlods.length; i++) {
        const slod = townSlods[i];
        slod.slodMesh.visible = false;
        for (let j = 0; j < slod.detailObjects.length; j++) {
          slod.detailObjects[j].visible = true;
        }
      }
      culler.showAll(false);
      updateStreamingGrass(cameraPos, false, 620, 24, true);
      return;
    }

    // 1. Unified Unturned-style object culling (buildings, trees, rocks, props, landmarks)
    culler.update(camera, cameraPos, enabled, safeObjDist, modelLodDist, false);

    // 2. Rockstar RAGE-Style Town Super-LODs (SLODs):
    // Within slodThreshold (~580m, gently scaled for short draw distances): full detailed buildings/interiors.
    // Between slodThreshold and max(objectDrawDist, terrainDrawDist * 0.85): 1-draw-call merged town skyline silhouette!
    const slodThreshold = Math.min(580, Math.max(240, safeObjDist * 0.92));
    const slodThresholdSq = slodThreshold * slodThreshold;
    const slodMaxDist = Math.max(safeObjDist, terrainDrawDist * 0.85);
    const slodMaxDistSq = slodMaxDist * slodMaxDist;
    for (let i = 0; i < townSlods.length; i++) {
      const slod = townSlods[i];
      const dx = slod.cx - camX;
      const dy = slod.cy - camY;
      const dz = slod.cz - camZ;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq <= slodThresholdSq) {
        slod.slodMesh.visible = false;
        for (let j = 0; j < slod.detailObjects.length; j++) {
          slod.detailObjects[j].visible = true;
        }
      } else if (distSq <= slodMaxDistSq) {
        for (let j = 0; j < slod.detailObjects.length; j++) {
          slod.detailObjects[j].visible = false;
        }
        slod.slodMesh.visible =
          !enabled || culler.isSphereInView(slod.cx, slod.cy, slod.cz, slod.radius + 14, slodMaxDist, 12);
      } else {
        for (let j = 0; j < slod.detailObjects.length; j++) {
          slod.detailObjects[j].visible = false;
        }
        slod.slodMesh.visible = false;
      }
    }

    // 3. Distant Horizons 3-LOD Seamless 8x8 Chunked Terrain Horizon Streaming:
    // LOD0 (40x40) <= 680m | LOD1 (16x16 + -4.0m skirt) 680-1550m | LOD2 (8x8 + -6.5m skirt) > 1550m!
    const terrainDistSq = terrainDrawDist * terrainDrawDist;
    const lod0DistSq = 680 * 680;
    const lod1DistSq = 1550 * 1550;
    for (let i = 0; i < terrainChunks.length; i++) {
      const ch = terrainChunks[i];
      const clX = camX < ch.minX ? ch.minX : camX > ch.maxX ? ch.maxX : camX;
      const clZ = camZ < ch.minZ ? ch.minZ : camZ > ch.maxZ ? ch.maxZ : camZ;
      const ddx = camX - clX;
      const ddz = camZ - clZ;
      const aabbDistSq = ddx * ddx + ddz * ddz;
      if (aabbDistSq > terrainDistSq) {
        ch.mesh.visible = false;
        continue;
      }
      let visible: boolean;
      if (!enabled || aabbDistSq <= 85 * 85) {
        visible = true;
      } else {
        visible = culler.isBoxInFrustum(
          ch.minX - 18,
          ch.minY - 24,
          ch.minZ - 18,
          ch.maxX + 18,
          ch.maxY + 24,
          ch.maxZ + 18
        );
      }
      ch.mesh.visible = visible;
      if (visible) {
        const cdx = camX - ch.cx;
        const cdz = camZ - ch.cz;
        const centerDistSq = cdx * cdx + cdz * cdz;
        const targetLod: 0 | 1 | 2 =
          centerDistSq <= lod0DistSq ? 0 : centerDistSq <= lod1DistSq ? 1 : 2;
        if (ch.currentLod !== targetLod) {
          ch.currentLod = targetLod;
          ch.mesh.geometry = targetLod === 0 ? ch.lod0 : targetLod === 1 ? ch.lod1 : ch.lod2;
        }
      }
    }

    // 4. Streaming Grass Ring (capped smoothly at min(objectDrawDist * 0.72, 620) for steady 60 FPS!)
    const grassMaxDist = Math.min(620, Math.round(safeObjDist * 0.72));
    updateStreamingGrass(cameraPos, enabled, grassMaxDist, 6, false);
  };

  // Precompute world-space bounding spheres for all solid opaque world geometry
  // (walls, interior floors, second stories, ceilings, roofs, mesas, bridges, station decks, terrain)
  // so enemy & player line-of-sight raycasts never pass through walls or floors!
  group.updateMatrixWorld(true);
  const solidOccluders: { mesh: THREE.Mesh; sphere: THREE.Sphere }[] = [];
  const skipOcclusionSet = new Set<THREE.Object3D>([
    skyDome,
    sunDisc,
    moonDisc,
    waterMesh,
    riverWaterFx.group,
    nightGlowGroup,
    townSlodGroup,
    campfireFlame,
    beaconGroup,
  ]);
  const collectSolidOccluders = (root: THREE.Object3D) => {
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      if (skipOcclusionSet.has(obj)) return;
      if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.InstancedMesh) return;
      // Skip descendants of skipped groups (e.g. mission beacon beam)
      let p: THREE.Object3D | null = obj.parent;
      while (p) {
        if (skipOcclusionSet.has(p)) return;
        p = p.parent;
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const hasSolidMat = mats.some(
        (m) => m && !m.transparent && (!('alphaTest' in m) || (m as THREE.MeshStandardMaterial).alphaTest === 0)
      );
      if (!hasSolidMat) return;
      if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
      if (!obj.geometry.boundingSphere) return;
      const worldSphere = obj.geometry.boundingSphere.clone().applyMatrix4(obj.matrixWorld);
      if (worldSphere.radius > 0.15) {
        solidOccluders.push({ mesh: obj, sphere: worldSphere });
      }
    });
  };
  collectSolidOccluders(group);
  for (const stGroup of railway.stationGroups) {
    collectSolidOccluders(stGroup);
  }
  for (const trGroup of railway.trestleGroups) {
    collectSolidOccluders(trGroup);
  }

  const occRaycaster = new THREE.Raycaster();
  const occDir = new THREE.Vector3();
  const occMid = new THREE.Vector3();
  const occCandidates: THREE.Object3D[] = [];

  const raycastSolidOcclusion = (from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 | null => {
    occDir.subVectors(to, from);
    const totalDist = occDir.length();
    if (totalDist < 0.15) return null;
    occDir.divideScalar(totalDist);

    let bestDist = totalDist;

    // 1. Fast terrain / platform deck floor check along the 3D segment
    const step = 0.85;
    for (let t = 0.45; t < bestDist - 0.25; t += step) {
      const px = from.x + occDir.x * t;
      const py = from.y + occDir.y * t;
      const pz = from.z + occDir.z * t;
      if (py <= groundHeightAt(px, pz) + 0.06) {
        // Binary refine impact distance
        let lo = Math.max(0.15, t - step);
        let hi = t;
        for (let k = 0; k < 4; k++) {
          const mid = (lo + hi) * 0.5;
          if (from.y + occDir.y * mid <= groundHeightAt(from.x + occDir.x * mid, from.z + occDir.z * mid) + 0.06) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
        bestDist = hi;
        break;
      }
    }

    // 2. Analytical 3D collider check (catches walls, buildings, mesas, boulders even when culled)
    const colT = colliders.raycastSegment(from.x, from.y, from.z, to.x, to.y, to.z);
    if (colT !== null) {
      const colDist = colT * totalDist;
      if (colDist < bestDist) {
        bestDist = colDist;
      }
    }

    // 3. Exact 3D solid mesh raycast against walls, interior floors, ceilings, roofs, balconies & terrain
    occMid.copy(from).addScaledVector(occDir, bestDist * 0.5);
    const segRad = bestDist * 0.5 + 0.45;
    occCandidates.length = 0;
    for (let i = 0; i < solidOccluders.length; i++) {
      const entry = solidOccluders[i];
      const maxR = entry.sphere.radius + segRad;
      if (entry.sphere.center.distanceToSquared(occMid) <= maxR * maxR) {
        occCandidates.push(entry.mesh);
      }
    }

    // Also test live moving steam train cars if nearby
    if (railway.trainWorldPos.distanceToSquared(occMid) < (segRad + 48) * (segRad + 48)) {
      occCandidates.push(railway.group);
    }

    if (occCandidates.length > 0) {
      occRaycaster.set(from, occDir);
      occRaycaster.near = 0.14;
      occRaycaster.far = Math.max(0.15, bestDist - 0.14);
      const hits = occRaycaster.intersectObjects(occCandidates, true);
      if (hits.length > 0 && hits[0].distance < bestDist) {
        bestDist = hits[0].distance;
      }
    }

    if (bestDist < totalDist - 0.08) {
      return from.clone().addScaledVector(occDir, bestDist);
    }
    return null;
  };

  return {
    group,
    colliders,
    hitchPoints,
    indoorZones,
    designatedShops,
    cardTables,
    relics,
    railway,
    weatherSystem,
    campfireLight,
    campfirePos,
    campfireFlame,
    skyDome,
    sunDisc,
    moonDisc,
    sunLight,
    bounceLight,
    hemiLight,
    ambientLight,
    waterMesh,
    addWaterRipple,
    setFogScale,
    setUltraFoliage,
    setGrassDensity,
    prepopulateGrassAround,
    setLodQuality,
    setEffectsQuality,
    snapWeather,
    setCloudsVisible,
    applyShadowBudget,
    raycastSolidOcclusion,
    setMissionBeacon,
    showAllForWarmup,
    applyCameraCulling,
    isSphereInView: (
      cx: number,
      cy: number,
      cz: number,
      radius: number,
      maxDist?: number,
      nearGuard = 8
    ) => culler.isSphereInView(cx, cy, cz, radius, maxDist ?? currentObjectDrawDist, nearGuard),
    update,
    setMapCaptureMode,
    dispose,
  };
}
