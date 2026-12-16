import * as THREE from 'three';
import type { RegionId, RegionInfo } from './types';

export const WORLD_SIZE = 4400;
export const WORLD_HALF = WORLD_SIZE / 2; // 2200m (4x area: 2x width & 2x length!)
export const PLAYABLE_BOUND = 1980;
export const WATER_LEVEL = 6.75;

// Shared region expansion offsets so every town, interior, NPC, enemy, cutscene, and relic shifts in lockstep!
export const REGION_SHIFT: Record<RegionId, [number, number]> = {
  cinder_ridge: [-1040, 810],   // (-1380, 1100)
  hollow_creek: [-340, 320],    // (-450, 440)
  drybone_gulch: [0, 0],        // (115, -35)
  copper_wells: [-820, -595],   // (-1060, -750)
  silver_spur: [855, 735],      // (1100, 950)
  redrock_canyon: [685, -555],  // (980, -800)
  ironwood_depot: [1180, -1120],// (1600, -1540)
};

export function shiftRegionPt(id: RegionId, x: number, z: number): [number, number] {
  const [dx, dz] = REGION_SHIFT[id];
  return [x + dx, z + dz];
}

export const REGIONS: RegionInfo[] = [
  {
    id: 'cinder_ridge',
    name: 'Cinder Ridge Camp',
    subtitle: 'Pine Highlands · High Overlook',
    chapterTitle: 'Ashes at Cinder Ridge',
    chapterNumeral: 'Chapter I',
    x: -340 + REGION_SHIFT.cinder_ridge[0],
    z: 290 + REGION_SHIFT.cinder_ridge[1],
    radius: 120,
    biome: 'pine',
  },
  {
    id: 'hollow_creek',
    name: 'Hollow Creek Crossing',
    subtitle: 'River Basin · Timber Bridge',
    chapterTitle: 'The Broken Stagecoach',
    chapterNumeral: 'Chapter II',
    x: -110 + REGION_SHIFT.hollow_creek[0],
    z: 120 + REGION_SHIFT.hollow_creek[1],
    radius: 115,
    biome: 'river',
  },
  {
    id: 'drybone_gulch',
    name: 'Drybone Gulch',
    subtitle: 'Frontier Boomtown · Saloons, Market & Inns',
    chapterTitle: 'Debt in Drybone Gulch',
    chapterNumeral: 'Chapter III',
    x: 115,
    z: -35,
    radius: 155,
    biome: 'plains',
    isTown: true,
  },
  {
    id: 'copper_wells',
    name: 'Copper Wells',
    subtitle: 'Alpine Mining City · Taverns, Mills & Smelters',
    chapterTitle: 'Frontier Mining City',
    chapterNumeral: 'Settlement',
    x: -240 + REGION_SHIFT.copper_wells[0],
    z: -155 + REGION_SHIFT.copper_wells[1],
    radius: 155,
    biome: 'pine',
    isTown: true,
  },
  {
    id: 'silver_spur',
    name: 'Silver Spur',
    subtitle: 'Grand Adobe Pueblo · Mercados & Cantinas',
    chapterTitle: 'Southern Adobe City',
    chapterNumeral: 'Settlement',
    x: 245 + REGION_SHIFT.silver_spur[0],
    z: 215 + REGION_SHIFT.silver_spur[1],
    radius: 155,
    biome: 'plains',
    isTown: true,
  },
  {
    id: 'redrock_canyon',
    name: 'Redrock Canyon',
    subtitle: 'Giant Sandstone Mesas · Winding Pass',
    chapterTitle: 'Shadows in Redrock',
    chapterNumeral: 'Chapter IV',
    x: 295 + REGION_SHIFT.redrock_canyon[0],
    z: -245 + REGION_SHIFT.redrock_canyon[1],
    radius: 185,
    biome: 'mesa',
  },
  {
    id: 'ironwood_depot',
    name: 'Ironwood Rail Depot',
    subtitle: 'Canyon Rim · Grand Twin-Track Terminal',
    chapterTitle: 'The Ironwood Reckoning',
    chapterNumeral: 'Chapter V',
    x: 420 + REGION_SHIFT.ironwood_depot[0],
    z: -420 + REGION_SHIFT.ironwood_depot[1],
    radius: 135,
    biome: 'plateau',
  },
];

export function getRegionById(id: RegionId): RegionInfo {
  return REGIONS.find((r) => r.id === id) ?? REGIONS[0];
}

// Primary frontier dirt road connecting all 5 landmarks across the massive 4.4 km Red Mesa Frontier!
export const TRAIL_POINTS: [number, number][] = [
  [-1380, 1100], // Cinder Ridge Camp (Timberwolf Highlands)
  [-1150, 945],
  [-910, 775],
  [-680, 605],
  [-450, 440],   // Hollow Creek Bridge
  [-320, 335],
  [-165, 205],
  [-15, 75],
  [115, -35],    // Drybone Gulch
  [115, -115],   // North end of Drybone Main Street
  [310, -275],
  [535, -455],
  [765, -635],
  [980, -800],   // 2x Wider Redrock Canyon Pass
  [1185, -1045],
  [1350, -1255],
  [1455, -1336],
  [1535, -1342], // Ironwood Depot South Plaza / Freight Approach (strictly south of z = -1420 tracks)
  [1610, -1338], // Ironwood South Freight Turnaround (78m+ clear of z = -1420 rails)
];

// Secondary spur trails connecting Copper Wells & Silver Spur to the 4.4 km frontier network
export const SPUR_TRAIL_POINTS: [number, number][] = [
  [-910, 775],
  [-1080, 340],
  [-1110, -180],
  [-1060, -750], // Copper Wells (Alpine Mining City)
  [-660, -630],
  [-260, -390],
  [115, -115],
];

export const SOUTH_TRAIL_POINTS: [number, number][] = [
  [115, -35],   // Drybone Gulch
  [410, 265],
  [760, 620],
  [1100, 950],  // Silver Spur
  [640, 1045],
  [15, 1020],   // Crosses Hollow Creek cleanly via Southern Timber Bridge
  [-260, 790],  // Dry SW riverbank approach toward Hollow Creek Crossing
  [-515, 488],  // Joins main frontier trail cleanly on dry SW approach before Hollow Creek Crossing bridge
];

// Winding inner-town streets, plazas, diagonal footpaths & side lanes inside all 3 expanded frontier cities!
const CW_DX = REGION_SHIFT.copper_wells[0];
const CW_DZ = REGION_SHIFT.copper_wells[1];
const SS_DX = REGION_SHIFT.silver_spur[0];
const SS_DZ = REGION_SHIFT.silver_spur[1];
const shiftPoly = (dx: number, dz: number, pts: [number, number][]): [number, number][] =>
  pts.map(([x, z]) => [x + dx, z + dz]);

export const TOWN_PATH_POLYLINES: [number, number][][] = [
  // Drybone Gulch inner street & path network
  [
    [115, -118],
    [115, -35],
    [115, 58],
  ], // Grand Main Street
  [
    [61, -104],
    [61, -30],
    [61, 56],
  ], // West Market Avenue
  [
    [146, -82],
    [147, -34],
    [146, 44],
  ], // East Rail Avenue
  [
    [42, -28],
    [74, -22],
    [115, -28],
    [148, -34],
    [176, -35],
    [206, -35],
  ], // Central Cross-Street & Grand Station Road
  [
    [54, 18],
    [88, 16],
    [115, 18],
    [148, 20],
  ], // South Cross Lane
  [
    [54, -84],
    [88, -82],
    [115, -84],
    [148, -76],
  ], // North Cross Lane
  [
    [61, -50],
    [74, -39],
    [88, -30],
    [74, -18],
    [61, -24],
  ], // Central Gazebo Plaza Loop
  [
    [115, 48],
    [84, 58],
    [48, 44],
  ], // South Homestead Curve Path

  // Copper Wells alpine inner avenues & crooked miner footpaths (shifted to expanded NW location!)
  shiftPoly(CW_DX, CW_DZ, [
    [-239, -186],
    [-239, -120],
    [-239, -46],
  ]),
  shiftPoly(CW_DX, CW_DZ, [
    [-171, -172],
    [-171, -116],
    [-171, -46],
  ]),
  shiftPoly(CW_DX, CW_DZ, [
    [-274, -166],
    [-275, -112],
    [-272, -56],
  ]),
  shiftPoly(CW_DX, CW_DZ, [
    [-286, -106],
    [-239, -104],
    [-196, -108],
    [-156, -106],
  ]),
  shiftPoly(CW_DX, CW_DZ, [
    [-278, -62],
    [-239, -64],
    [-194, -60],
    [-154, -64],
  ]),
  shiftPoly(CW_DX, CW_DZ, [
    [-239, -154],
    [-204, -148],
    [-171, -136],
  ]),

  // Silver Spur adobe pueblo avenues, Grand Mercado loop & Hacienda paseos (shifted to expanded SE location!)
  shiftPoly(SS_DX, SS_DZ, [
    [246, 120],
    [246, 185],
    [246, 248],
  ]),
  shiftPoly(SS_DX, SS_DZ, [
    [179, 122],
    [179, 188],
    [179, 244],
  ]),
  shiftPoly(SS_DX, SS_DZ, [
    [283, 134],
    [283, 186],
    [283, 228],
  ]),
  shiftPoly(SS_DX, SS_DZ, [
    [164, 168],
    [208, 166],
    [246, 170],
    [288, 168],
  ]),
  shiftPoly(SS_DX, SS_DZ, [
    [164, 214],
    [206, 216],
    [246, 214],
    [286, 212],
  ]),
  shiftPoly(SS_DX, SS_DZ, [
    [179, 172],
    [194, 184],
    [186, 200],
    [172, 194],
  ]),
];

// Deterministic hash & smooth 2D value noise
function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

// Precomputed AABBs for fast O(1) polyline rejection (3x faster trailDistanceAt & streaming grass!)
function polyBounds(pts: [number, number][]): [number, number, number, number] {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [x, z] = pts[i];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return [minX, maxX, minZ, maxZ];
}
const TOWN_PATH_BOUNDS = TOWN_PATH_POLYLINES.map(polyBounds);

// Distance from point (x, z) to polyline
function distToPolyline(x: number, z: number, pts: [number, number][]): number {
  let bestSq = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    let t = lenSq > 0 ? ((x - ax) * dx + (z - az) * dz) / lenSq : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const ex = x - (ax + dx * t);
    const ez = z - (az + dz * t);
    const dSq = ex * ex + ez * ez;
    if (dSq < bestSq) bestSq = dSq;
  }
  return Math.sqrt(bestSq);
}

export function trailDistanceAt(x: number, z: number): number {
  let d = Math.min(
    distToPolyline(x, z, TRAIL_POINTS),
    distToPolyline(x, z, SPUR_TRAIL_POINTS) + 1.5,
    distToPolyline(x, z, SOUTH_TRAIL_POINTS) + 1.5
  );
  // Crisp inner-town worn dirt avenues, plazas & winding footpaths (with AABB early-out!)
  for (let i = 0; i < TOWN_PATH_POLYLINES.length; i++) {
    const b = TOWN_PATH_BOUNDS[i];
    if (x < b[0] - d || x > b[1] + d || z < b[2] - d || z > b[3] + d) continue;
    const td = distToPolyline(x, z, TOWN_PATH_POLYLINES[i]) + 2.6;
    if (td < d) d = td;
  }
  return d;
}

// Hollow Creek centerline: flows diagonally across the expanded 4.4km frontier through (-450, 440)
const CREEK_ORIGIN_X = -110 + REGION_SHIFT.hollow_creek[0]; // -450
const CREEK_ORIGIN_Z = 120 + REGION_SHIFT.hollow_creek[1];  // 440

export function creekSignedDistanceAt(x: number, z: number): number {
  const dx = x - CREEK_ORIGIN_X;
  const dz = z - CREEK_ORIGIN_Z;
  const along = dx * 0.77 + dz * 0.64;
  const across = -dx * 0.64 + dz * 0.77;
  const meander =
    Math.sin(along * 0.0052) * 58 +
    Math.cos(along * 0.012 + 0.7) * 22;
  return across - meander;
}

export function creekDistanceAt(x: number, z: number): number {
  return Math.abs(creekSignedDistanceAt(x, z));
}

/**
 * Continuous forest-biome factor [0..1] shared across terrain coloring, grass density/tinting,
 * and biome-aware dynamic weather (1 = deep Timberwolf / Cinder / Copper pine forest, 0 = hot dusty desert plains).
 */
const FOREST_CR_X = -340 + REGION_SHIFT.cinder_ridge[0];
const FOREST_CR_Z = 290 + REGION_SHIFT.cinder_ridge[1];
const FOREST_CW_X = -240 + REGION_SHIFT.copper_wells[0];
const FOREST_CW_Z = -155 + REGION_SHIFT.copper_wells[1];

export function forestFactorAt(x: number, z: number): number {
  const dCinder = Math.hypot(x - FOREST_CR_X, z - FOREST_CR_Z);
  const dCopper = Math.hypot(x - FOREST_CW_X, z - FOREST_CW_Z);
  return Math.max(
    smoothstep(980, 360, dCinder),
    smoothstep(1220, 460, dCopper),
    smoothstep(-160, -1040, x) * 0.95,
    smoothstep(-680, -1330, z) * smoothstep(740, 220, x) * 0.85
  );
}

// Automatically detect EVERY road crossing over Hollow Creek across ALL trail networks so NO path dips underwater!
export interface RiverBridgeDef {
  id: string;
  x: number;
  z: number;
  angle: number; // direction along road (radians in XZ: cos(angle), sin(angle))
  cosNeg: number;
  sinNeg: number;
  halfLen: number;
  halfW: number;
  baseY: number;
  archH: number;
}

function makeRiverBridge(id: string, x: number, z: number, angle: number, halfLen: number): RiverBridgeDef {
  return {
    id,
    x,
    z,
    angle,
    cosNeg: Math.cos(-angle),
    sinNeg: Math.sin(-angle),
    halfLen,
    halfW: 4.55,
    baseY: WATER_LEVEL + 1.55, // 8.30m deck abutment sitting cleanly above smoothed low riverbank, rising to 9.45m center arch over 6.75m river!
    archH: 1.15,
  };
}

function buildAllRiverBridges(): RiverBridgeDef[] {
  const bridges: RiverBridgeDef[] = [];

  const networks: { name: string; pts: [number, number][] }[] = [
    { name: 'main', pts: TRAIL_POINTS },
    { name: 'spur', pts: SPUR_TRAIL_POINTS },
    { name: 'south', pts: SOUTH_TRAIL_POINTS },
  ];

  for (const net of networks) {
    const curve = new THREE.CatmullRomCurve3(
      net.pts.map(([px, pz]) => new THREE.Vector3(px, 0, pz)),
      false,
      'catmullrom',
      0.35
    );
    const totalLen = curve.getLength();
    const steps = Math.max(60, Math.ceil(totalLen / 3.0));
    let prevPt = curve.getPointAt(0);
    let prevSd = creekSignedDistanceAt(prevPt.x, prevPt.z);

    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      const curPt = curve.getPointAt(u);
      const curSd = creekSignedDistanceAt(curPt.x, curPt.z);

      if ((prevSd <= 0 && curSd > 0) || (prevSd >= 0 && curSd < 0)) {
        // Binary refine exact creek centerline crossing
        let lo = (i - 1) / steps;
        let hi = u;
        let loSd = prevSd;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) * 0.5;
          const mp = curve.getPointAt(mid);
          const mSd = creekSignedDistanceAt(mp.x, mp.z);
          if ((loSd <= 0 && mSd <= 0) || (loSd >= 0 && mSd >= 0)) {
            lo = mid;
            loSd = mSd;
          } else {
            hi = mid;
          }
        }
        const uHit = (lo + hi) * 0.5;
        const hitPt = curve.getPointAt(uHit);

        // Deduplicate against already-placed bridges
        if (!bridges.some((b) => Math.hypot(b.x - hitPt.x, b.z - hitPt.z) < 70)) {
          const tan = curve.getTangentAt(uHit);
          const roadAngle = Math.atan2(tan.z, tan.x);
          // Measure bank-to-bank span along road so BOTH bridge ends rest symmetrically on dry banks (creekDist >= 34m)!
          const dirX = Math.cos(roadAngle);
          const dirZ = Math.sin(roadAngle);
          let spanNeg = 28;
          let spanPos = 28;
          for (let d = 14; d <= 58; d += 2) {
            if (creekDistanceAt(hitPt.x - dirX * d, hitPt.z - dirZ * d) < 34) spanNeg = d + 6;
            if (creekDistanceAt(hitPt.x + dirX * d, hitPt.z + dirZ * d) < 34) spanPos = d + 6;
          }
          const shift = (spanPos - spanNeg) * 0.5;
          const halfLen = THREE.MathUtils.clamp((spanNeg + spanPos) * 0.5, 32, 50);
          const bridgeId =
            net.name === 'main' && bridges.length === 0
              ? 'hollow_creek_main'
              : `${net.name}_bridge_${bridges.length}`;
          bridges.push(
            makeRiverBridge(
              bridgeId,
              hitPt.x + dirX * shift,
              hitPt.z + dirZ * shift,
              roadAngle,
              halfLen
            )
          );
        }
      }
      prevPt = curPt;
      prevSd = curSd;
    }
  }
  return bridges;
}

export const RIVER_BRIDGES: RiverBridgeDef[] = buildAllRiverBridges();

// Dynamic Railway & Station Deck Height Provider (registered by FrontierRailway!)
let railHeightProvider: ((x: number, z: number, currentY?: number) => number | null) | null = null;
// Exact Rendered Terrain Mesh Barycentric Height Provider (prevents leg clipping on steep terraced mesas!)
let terrainMeshHeightProvider: ((x: number, z: number) => number) | null = null;

export function setRailHeightProvider(
  fn: ((x: number, z: number, currentY?: number) => number | null) | null
) {
  railHeightProvider = fn;
}

export function setTerrainMeshHeightProvider(fn: ((x: number, z: number) => number) | null) {
  terrainMeshHeightProvider = fn;
}

export function renderedTerrainHeightAt(x: number, z: number): number {
  return terrainMeshHeightProvider ? terrainMeshHeightProvider(x, z) : terrainHeightAt(x, z);
}

export function isOnRailwayDeck(x: number, z: number, currentY?: number): boolean {
  if (!railHeightProvider) return false;
  return railHeightProvider(x, z, currentY) !== null;
}

export function bridgeDeckHeightAt(x: number, z: number): number | null {
  for (let i = 0; i < RIVER_BRIDGES.length; i++) {
    const b = RIVER_BRIDGES[i];
    const dx = x - b.x;
    const dz = z - b.z;
    // Fast radial reject
    if (dx * dx + dz * dz > (b.halfLen + 5) * (b.halfLen + 5)) continue;
    const localX = dx * b.cosNeg - dz * b.sinNeg;
    const localZ = dx * b.sinNeg + dz * b.cosNeg;
    if (Math.abs(localX) <= b.halfLen + 1.2 && Math.abs(localZ) <= b.halfW) {
      const clampedX = Math.min(b.halfLen, Math.abs(localX));
      const arch = Math.cos((clampedX / b.halfLen) * Math.PI * 0.5) * b.archH;
      return b.baseY + arch;
    }
  }
  return null;
}

// Module-level static mountain & station definitions (zero per-call heap allocations in terrainHeightAt!)
// Dramatic jagged Rocky Mountain / Sierra alpine crags shifted modestly inward (~165–220 m closer to center)
// while keeping clear of towns, trails, Hollow Creek, station pads, and the western/northern railway valley!
const MTN_PEAKS: readonly [number, number, number, number][] = [
  [-1590, -1210, 600, 212], // Mount Timberwolf (Grand NW Alpine Spire)
  [-1020, -1500, 620, 198], // North Granite Crag
  [-1880, -280, 500, 198],  // West Divide Grand Crag (inside playable bound, cleanly west of railway x ~ -1580!)
  [-1750, 460, 520, 186],   // Pinecrest Alpine Peak
  [-410, -1460, 520, 180],  // Northern Timber Spire
  [-1275, 115, 360, 122],   // East Timberwolf Ridge (jagged forested crag cleanly clear of Hollow Creek, trail & rail!)
  [-1180, 1460, 620, 168],  // South Pine Highlands Peak
  [-720, 1300, 540, 142],   // Grizzly Forest Crag
];

// Flat level terrain pads for ALL FOUR railway stations + Ironwood Town plateau: [cx, cz, halfX, halfZ, taper, targetY]
// Covers each straight station rail corridor (±190m) × wide station/lumberyard yard (±68m) plus Ironwood Town
// (x = 1380..1670, z = -1620..-1470, seamlessly joined to Ironwood Rail Depot at 36.0 m) with smooth hillside taper!
const RAILWAY_STATION_PADS: readonly [number, number, number, number, number, number][] = [
  [248, -35, 68, 190, 48, 12.2],      // Drybone Gulch Station (N-S z = -225..155)
  [1100, 1170, 190, 68, 48, 14.5],    // Silver Spur Station (E-W x = 910..1290)
  [-1060, -1010, 190, 68, 68, 28.5],  // Copper Wells Lumberyard Station (E-W x = -1250..-870)
  [1520, -1420, 190, 68, 64, 36.0],   // Ironwood Rail Depot (E-W x = 1330..1710, z = -1488..-1352)
  [1525, -1545, 148, 78, 56, 36.0],   // Ironwood Town Plateau (x = 1377..1673, z = -1623..-1467, seamless with Depot!)
];

// Deterministic terrain heightfield (excluding bridge deck) — 4.4km frontier with rich vertical relief,
// jagged Timberwolf Mountain Range & Great Pine Forest, smooth river valley, and 2x wider Redrock Mesa Canyon!
export function terrainHeightAt(x: number, z: number): number {
  // Smooth multi-scale vertical variation across the 4.4 km frontier (Nyquist-safe frequencies -> zero jagged spikes!)
  const broad = (fbm2D(x * 0.00125 + 3.1, z * 0.00125 - 1.7, 4) - 0.5) * 44;
  const rVal = fbm2D(x * 0.0015 - 4.2, z * 0.0015 + 2.9, 2) * 2 - 1;
  // Soft rounded ridge (large eps avoids sharp V-crease glitches on coarse triangles!)
  const ridgeRaw = Math.max(0, 1 - Math.sqrt(rVal * rVal + 0.18));
  const ridgeLift = ridgeRaw * ridgeRaw * 16.5;
  const medium = (fbm2D(x * 0.0046 + 11.4, z * 0.0046 + 7.2, 3) - 0.5) * 9.5;
  const fine = (valueNoise2D(x * 0.019, z * 0.019) - 0.5) * 0.55;

  const trailDist = trailDistanceAt(x, z);
  const creekDist = creekDistanceAt(x, z);

  // 0. MASSIVE GREAT TIMBERWOLF FOREST & MOUNTAIN RANGE (jagged faceted alpine crags & steep spires above smooth foothills!)
  let mtnLift = 0;
  for (let i = 0; i < MTN_PEAKS.length; i++) {
    const peak = MTN_PEAKS[i];
    const mx = peak[0];
    const mz = peak[1];
    const mRad = peak[2];
    const mHeight = peak[3];
    const dxm = x - mx;
    const dzm = z - mz;
    // Fast AABB + squared-distance early-out
    if (Math.abs(dxm) >= mRad || Math.abs(dzm) >= mRad) continue;
    const dmSq = dxm * dxm + dzm * dzm;
    if (dmSq < mRad * mRad) {
      const dm = Math.sqrt(dmSq);
      const lin = 1 - dm / mRad;
      const bell = lin * lin * (3 - 2 * lin);
      // Gentle foothill skirt tapering softly toward valleys & railway, rising into steep alpine spire crests!
      const foothill = bell * bell;
      const crestT = smoothstep(0.28, 0.96, lin);
      const spire = foothill * 0.56 + crestT * lin * 0.44;
      // Multi-octave faceted alpine ridge crags (sharp serrated granite arêtes & rocky couloirs)
      const v1 = fbm2D(x * 0.0042 + i * 2.37, z * 0.0042 - i * 1.91, 2) * 2 - 1;
      const r1 = Math.max(0, 1 - Math.sqrt(v1 * v1 + 0.045));
      const ridge1 = r1 * r1;
      const rx = x * 0.8 - z * 0.6;
      const rz = x * 0.6 + z * 0.8;
      const v2 = valueNoise2D(rx * 0.0094 - i * 3.13, rz * 0.0094 + i * 2.71) * 2 - 1;
      const r2 = Math.max(0, 1 - Math.sqrt(v2 * v2 + 0.045));
      const ridge2 = r2 * r2;
      const crag = ridge1 * 0.66 + ridge2 * 0.34;
      // Modulate upper alpine slopes strongly into dramatic jagged crags while keeping outer foothills smooth
      const upperMask = smoothstep(0.22, 0.82, lin);
      const cragMod = (1 - upperMask * 0.24) + (0.22 + 0.78 * upperMask) * crag * 0.72;
      const peakH = spire * mHeight * cragMod + crestT * crestT * mHeight * (0.06 + 0.16 * crag);
      if (mtnLift === 0) {
        mtnLift = peakH;
      } else {
        // Crisp polynomial max forms dramatic alpine cols/saddles between jagged peaks
        const diff = Math.abs(mtnLift - peakH);
        const hb = Math.max(0, 22 - diff) / 22;
        mtnLift = Math.max(mtnLift, peakH) + hb * hb * 4.5;
      }
    }
  }
  // Keep trails AND Hollow Creek river valley comfortably passable through the mountain foothills
  const mtnRoadClear = smoothstep(32, 175, trailDist);
  const mtnRiverClear = smoothstep(65, 225, creekDist);
  let mtnContrib = mtnLift * (0.22 + 0.78 * mtnRoadClear) * mtnRiverClear;

  // High-altitude faceted granite ridge detail exclusively on upper mountain slopes (valleys/trails/rivers untouched!)
  if (mtnContrib > 24) {
    const alpineMask = smoothstep(24, 92, mtnContrib);
    const af1 = valueNoise2D(x * 0.0138 + 7.3, z * 0.0138 - 4.9) * 2 - 1;
    const ar1 = Math.max(0, 1 - Math.sqrt(af1 * af1 + 0.045));
    mtnContrib += alpineMask * (ar1 * ar1 - 0.22) * 14.0;
  }

  // Keep fine noise gentle on high mountain faces so faceted alpine crags read cleanly without grid chatter
  const highMtnSmooth = 1 - smoothstep(18, 90, mtnContrib) * 0.52;
  let h = 14.8 + broad + ridgeLift + medium * highMtnSmooth + fine * highMtnSmooth + mtnContrib;

  // 1. Southwest Pine Highlands around Cinder Ridge (-1380, 1100)
  const crX = -340 + REGION_SHIFT.cinder_ridge[0];
  const crZ = 290 + REGION_SHIFT.cinder_ridge[1];
  const dCinder = Math.hypot(x - crX, z - crZ);
  const pineLift = smoothstep(780, 120, dCinder) * 24.0 * mtnRiverClear;
  h += pineLift;
  const cinderPad = smoothstep(68, 26, dCinder);
  h = THREE.MathUtils.lerp(h, 34.5, cinderPad);

  // 2. Drybone Gulch multi-district frontier city plateau (center ~95, -26)
  const dDrybone = Math.hypot((x - 95) * 0.85, (z - -26) * 0.68);
  const drybonePad = smoothstep(185, 108, dDrybone);
  h = THREE.MathUtils.lerp(h, 12.2, drybonePad);

  // 2b. Copper Wells alpine mining city plateau (nestled in Timberwolf foothills!)
  const cwX = -222 + REGION_SHIFT.copper_wells[0];
  const cwZ = -122 + REGION_SHIFT.copper_wells[1];
  const dCopper = Math.hypot((x - cwX) * 0.85, (z - cwZ) * 0.82);
  const copperPad = smoothstep(210, 115, dCopper);
  h = THREE.MathUtils.lerp(h, 28.5, copperPad);

  // 2c. Silver Spur grand adobe pueblo plateau (far SE desert!)
  const ssX = 230 + REGION_SHIFT.silver_spur[0];
  const ssZ = 175 + REGION_SHIFT.silver_spur[1];
  const dSilver = Math.hypot((x - ssX) * 0.85, (z - ssZ) * 0.82);
  const silverPad = smoothstep(200, 110, dSilver);
  h = THREE.MathUtils.lerp(h, 14.5, silverPad);

  // 3. GIANT 2x WIDER REDROCK MESA CANYON (NE sector around 980, -800!)
  const rrX = 295 + REGION_SHIFT.redrock_canyon[0];
  const rrZ = -245 + REGION_SHIFT.redrock_canyon[1];
  const dMesaZone = Math.hypot(x - rrX, z - rrZ);
  const mesaRegionMask = smoothstep(860, 340, dMesaZone);
  // 2x WIDER canyon floor corridor (58m..132m from trail centerline) rising into towering terraced mesas!
  const canyonWallMask = smoothstep(58, 132, trailDist) * mesaRegionMask;
  const mesaNoise = fbm2D(x * 0.0058 + 4.2, z * 0.0058 - 5.1, 3);
  if (canyonWallMask > 0.001) {
    const rawMesa = canyonWallMask * (54 + mesaNoise * 76);
    const stepH = 9.0;
    const terraced =
      Math.floor(rawMesa / stepH) * stepH +
      smoothstep(0.15, 0.85, (rawMesa % stepH) / stepH) * stepH;
    h += terraced;
  }
  // Wide sweeping Redrock canyon floor near the pass
  const redrockFloor = smoothstep(220, 85, dMesaZone) * smoothstep(78, 34, trailDist);
  h = THREE.MathUtils.lerp(h, 16.5, redrockFloor);

  // 4. Ironwood Rail Plateau (1600, -1540) — high canyon rim terminal
  const iwX = 420 + REGION_SHIFT.ironwood_depot[0];
  const iwZ = -420 + REGION_SHIFT.ironwood_depot[1];
  const dIronwood = Math.hypot(x - iwX, z - iwZ);
  const ironLift = smoothstep(340, 115, dIronwood);
  h = THREE.MathUtils.lerp(h, 36.0, ironLift * 0.92);
  const ironPad = smoothstep(115, 55, dIronwood);
  h = THREE.MathUtils.lerp(h, 36.0, ironPad);

  // 4b. Flat level terrain pads for ALL FOUR Railway Stations (prevents uneven station platforms & buried ramps!)
  let stationPadMask = 0;
  for (let si = 0; si < RAILWAY_STATION_PADS.length; si++) {
    const sp = RAILWAY_STATION_PADS[si];
    const adx = Math.abs(x - sp[0]);
    const adz = Math.abs(z - sp[1]);
    const hx = sp[2];
    const hz = sp[3];
    const taper = sp[4];
    // Fast AABB early-out
    if (adx >= hx + taper || adz >= hz + taper) continue;
    const ex = adx > hx ? adx - hx : 0;
    const ez = adz > hz ? adz - hz : 0;
    const distOut = ex === 0 && ez === 0 ? 0 : Math.hypot(ex, ez);
    if (distOut < taper) {
      const pMask = smootherstep(taper, 0, distOut);
      h = THREE.MathUtils.lerp(h, sp[5], pMask);
      if (pMask > stationPadMask) stationPadMask = pMask;
    }
  }

  // Keep dry non-river lowlands gently above WATER_LEVEL so water never floods distant basins or town approaches
  if (creekDist > 60 && h < WATER_LEVEL + 2.4) {
    const dryFloor = WATER_LEVEL + 1.35;
    if (h < dryFloor) {
      h = dryFloor + (h - dryFloor) * 0.15;
      if (h < WATER_LEVEL + 1.05) h = WATER_LEVEL + 1.05;
    }
  }

  // 5. Hollow Creek smooth wide terraced river valley + low sandy/muddy banks + clean swimmable channel!
  if (creekDist < 120) {
    // Broad outer valley smoothly lowers surrounding hills into a low riverside meadow (never steep jagged trenches!)
    const valleyEase = smoothstep(115, 34, creekDist);
    const meadowNoise = (fbm2D(x * 0.008 + 5.2, z * 0.008 - 3.1, 2) - 0.5) * 0.55;
    const lowBankTarget = WATER_LEVEL + 1.38 + meadowNoise;
    h = THREE.MathUtils.lerp(h, lowBankTarget, valleyEase * 0.90);

    // Wider, gentler terraced riverbank profile easing organically into shallow wadeable edges & ~2.7m swimmable channel
    const bankSlope = smoothstep(74, 14, creekDist);
    const channelCarve = smoothstep(33, 12, creekDist);
    const bedNoise = (valueNoise2D(x * 0.045, z * 0.045) - 0.5) * 0.24;
    const riverbedTarget = THREE.MathUtils.lerp(
      WATER_LEVEL + 1.30 + meadowNoise * 0.35,
      WATER_LEVEL - 2.95 + bedNoise,
      channelCarve
    );
    const carveWeight = Math.max(bankSlope * 0.72, channelCarve);
    h = THREE.MathUtils.lerp(h, riverbedTarget, carveWeight);
  }

  // 5b. Smooth graded dry approaches at BOTH ends + under-span clearing for EVERY road bridge (zero deck clipping!)
  for (let bi = 0; bi < RIVER_BRIDGES.length; bi++) {
    const b = RIVER_BRIDGES[bi];
    const bdx = x - b.x;
    const bdz = z - b.z;
    const maxR = b.halfLen + 42;
    if (bdx * bdx + bdz * bdz > maxR * maxR) continue;

    const lx = bdx * b.cosNeg - bdz * b.sinNeg;
    const lz = bdx * b.sinNeg + bdz * b.cosNeg;
    const absLx = Math.abs(lx);
    const absLz = Math.abs(lz);

    // (A) Wide smooth approach ramps at both bridge ends meeting just below wooden plank top (b.baseY - 0.08)
    if (absLx >= b.halfLen - 3.0 && absLx < b.halfLen + 38.0 && absLz < b.halfW + 26.0) {
      let lonT: number;
      if (absLx < b.halfLen + 2.5) {
        lonT = smoothstep(b.halfLen - 3.0, b.halfLen + 2.5, absLx);
      } else if (absLx <= b.halfLen + 12.0) {
        lonT = 1.0;
      } else {
        lonT = smoothstep(b.halfLen + 38.0, b.halfLen + 12.0, absLx);
      }
      const latT = smoothstep(b.halfW + 26.0, b.halfW + 4.5, absLz);
      const appT = lonT * latT;
      if (appT > 0.001) {
        h = THREE.MathUtils.lerp(h, b.baseY - 0.08, appT);
      }
    }

    // (B) Gently clear/lower terrain underneath the bridge span so wooden planks NEVER clip dirt & players can swim under!
    if (absLx < b.halfLen + 1.0 && absLz < b.halfW + 14.0) {
      const spanLonT = smoothstep(b.halfLen + 1.0, b.halfLen - 5.5, absLx);
      const spanLatT = smoothstep(b.halfW + 14.0, b.halfW + 2.0, absLz);
      const clearT = spanLonT * spanLatT;
      if (clearT > 0.001) {
        const clampedX = Math.min(b.halfLen, absLx);
        const deckY = b.baseY + Math.cos((clampedX / b.halfLen) * Math.PI * 0.5) * b.archH;
        const centerT = smoothstep(b.halfLen - 3.0, b.halfLen * 0.45, absLx);
        const maxAllowedY = THREE.MathUtils.lerp(deckY - 0.72, WATER_LEVEL - 1.80, centerT);
        if (h > maxAllowedY) {
          h = THREE.MathUtils.lerp(h, maxAllowedY, clearT);
        }
      }
    }
  }

  // 6. Gentle trail smoothing so dirt trails are comfortable to gallop on (preserve dead-flat station pads!)
  if (trailDist < 14 && stationPadMask < 0.99) {
    const tSmooth = smoothstep(14, 3.5, trailDist) * (1 - stationPadMask);
    h -= fine * highMtnSmooth * tSmooth * 0.85;
  }

  // 7. Natural Frontier Rim Mountains (beyond 1920m, lower noise frequency to prevent horizon spikes)
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (edgeDist > 1920) {
    const rimT = smoothstep(1920, 2180, edgeDist);
    const rimNoise = fbm2D(x * 0.0026 + 2.5, z * 0.0026 + 8.3, 2);
    h += rimT * rimT * (105 + rimNoise * 75);
  }

  return h;
}

// Shared Biome Vertex Coloring used by BOTH the main terrain mesh AND the seamless tunnel mountain roofs
// so tunnels match the surrounding mountain & Redrock Mesa terrain pixel-for-pixel!
const _tcDesertDust = new THREE.Color('#b69060');
const _tcWarmSand = new THREE.Color('#cca774');
const _tcDryEarth = new THREE.Color('#9b734a');
const _tcRiverGrass = new THREE.Color('#4b6d30');
const _tcPineGrass = new THREE.Color('#203f1c');
const _tcAlpineForest = new THREE.Color('#132b12');
const _tcGranitePeak = new THREE.Color('#6c6862');
const _tcSnowCap = new THREE.Color('#dddad2');
const _tcWetMud = new THREE.Color('#432e1d');
const _tcDarkMud = new THREE.Color('#2c1d11');
const _tcSandstone = new THREE.Color('#a45335');
const _tcDarkMesa = new THREE.Color('#743522');
const _tcRimRock = new THREE.Color('#664c3d');
const _tcCliffTmp = new THREE.Color();

export function computeTerrainColor(
  x: number,
  z: number,
  h: number,
  slope: number,
  out: THREE.Color
): THREE.Color {
  const rrX = 295 + REGION_SHIFT.redrock_canyon[0];
  const rrZ = -245 + REGION_SHIFT.redrock_canyon[1];
  const iwX = 420 + REGION_SHIFT.ironwood_depot[0];
  const iwZ = -420 + REGION_SHIFT.ironwood_depot[1];

  const noiseVal = fbm2D(x * 0.008, z * 0.008, 2);
  const sandDetail = fbm2D(x * 0.018 - 4.3, z * 0.018 + 6.1, 2);
  const dMesa = Math.hypot(x - rrX, z - rrZ);
  const dIron = Math.hypot(x - iwX, z - iwZ);
  const tDist = trailDistanceAt(x, z);
  const cDist = creekDistanceAt(x, z);
  const mudVal = mudPatchAt(x, z);

  // Hotter Frontier Plains — warm sun-baked dusty & sandy ochre!
  out.copy(_tcDesertDust).lerp(_tcWarmSand, noiseVal * 0.62);
  out.lerp(_tcDryEarth, (1 - sandDetail) * 0.28);

  // Lush green oasis fringe along Hollow Creek's gentle river valley (cDist 22..68m)
  if (cDist < 68) {
    const oasisT = THREE.MathUtils.smoothstep(68 - cDist, 0, 38);
    out.lerp(_tcRiverGrass, oasisT * 0.72);
  }

  // Great Timberwolf Forest, Cinder Ridge & Copper Wells — DEEP lush forest floor green!
  const pineFactor = forestFactorAt(x, z);
  if (pineFactor > 0) {
    out.lerp(_tcPineGrass, Math.min(1, pineFactor * 0.92));
    const deepNoise = fbm2D(x * 0.015 + 5.1, z * 0.015 - 3.7, 2);
    out.lerp(_tcAlpineForest, Math.min(0.85, pineFactor * (0.45 + deepNoise * 0.4)));
  }

  // 2x Wider Redrock Mesa terracotta tint
  const mesaFactor = Math.max(
    THREE.MathUtils.smoothstep(880 - dMesa, 0, 600),
    THREE.MathUtils.smoothstep(440 - dIron, 0, 300) * 0.65
  );
  if (mesaFactor > 0) {
    out.lerp(_tcSandstone, mesaFactor * 0.82);
  }

  // Organic muddy patches (stronger in lush forests & riverlands, subtler damp hollows in sandy plains!)
  if (mudVal > 0.02 && mesaFactor < 0.55 && h < 70 && slope < 0.34) {
    const biomeMudScale = 0.45 + 0.55 * Math.max(pineFactor, cDist < 90 ? 0.85 : 0);
    const mudStrength = mudVal * (1 - mesaFactor * 0.85) * biomeMudScale;
    out.lerp(_tcWetMud, Math.min(0.88, mudStrength * 0.85));
    if (mudStrength > 0.55) {
      out.lerp(_tcDarkMud, (mudStrength - 0.55) * 1.05);
    }
  }

  // Massive Timberwolf Mountain Range granite & snow-capped alpine summits!
  if (x < 100 && h > 94) {
    const rockT = THREE.MathUtils.smoothstep(h, 94, 148);
    out.lerp(_tcGranitePeak, rockT * 0.86);
    if (h > 142 && slope < 0.84) {
      const snowT = THREE.MathUtils.smoothstep(h, 142, 194);
      out.lerp(_tcSnowCap, snowT * 0.88);
    }
  }

  // Steep sandstone/granite cliff strata
  if (slope > 0.36) {
    const cliffT = Math.min(1, (slope - 0.36) * 2.1);
    const band = Math.sin(h * 0.52) * 0.5 + 0.5;
    _tcCliffTmp
      .copy(x < -120 ? _tcGranitePeak : _tcDarkMesa)
      .lerp(x < -120 ? _tcRimRock : _tcSandstone, band);
    out.lerp(_tcCliffTmp, cliffT * 0.88);
  }

  // Perimeter mountains
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (edgeDist > 1880) {
    out.lerp(_tcRimRock, THREE.MathUtils.smoothstep(edgeDist, 1880, 2140) * 0.72);
  }

  // Riverbank wet mud & dark silt shoreline
  if (cDist < 34) {
    const riverT = THREE.MathUtils.smoothstep(34 - cDist, 0, 20);
    out.lerp(_tcWetMud, riverT * 0.86);
    if (cDist < 18) {
      out.lerp(_tcDarkMud, THREE.MathUtils.smoothstep(18 - cDist, 0, 12) * 0.55);
    }
  }

  // Realistic muddy frontier roads & trails
  if (tDist < 10.5) {
    const roadT = THREE.MathUtils.smoothstep(10.5 - tDist, 0, 6.8);
    out.lerp(_tcWetMud, roadT * 0.92);
    if (tDist < 4.5) {
      out.lerp(_tcDarkMud, THREE.MathUtils.smoothstep(4.5 - tDist, 0, 4.0) * 0.55);
    }
  }

  return out;
}

// Effective walkable/rideable height matching EXACT rendered terrain triangles + bridges + railway/station decks!
// When `currentY` is provided, elevated bridges & railway trestles overhead will NOT teleport entities up from below.
export function groundHeightAt(x: number, z: number, currentY?: number): number {
  let h = terrainMeshHeightProvider ? terrainMeshHeightProvider(x, z) : terrainHeightAt(x, z);
  const bh = bridgeDeckHeightAt(x, z);
  if (bh !== null && bh > h && (currentY === undefined || currentY >= bh - 1.35)) {
    h = bh;
  }
  if (railHeightProvider) {
    const rh = railHeightProvider(x, z, currentY);
    if (rh !== null && rh > h) h = rh;
  }
  return h;
}

export function isInWater(x: number, z: number, currentY?: number): boolean {
  const bh = bridgeDeckHeightAt(x, z);
  if (bh !== null && (currentY === undefined || currentY >= bh - 1.35)) return false;
  if (railHeightProvider && railHeightProvider(x, z, currentY) !== null) return false;
  return terrainHeightAt(x, z) < WATER_LEVEL - 0.08;
}

/**
 * Returns water depth (> 0) at (x, z) unless the entity is on a road bridge or railway river bridge.
 * Shallow banks (< 1.05m) remain wadeable while the deeper center channel (~2.6–2.9m) is cleanly swimmable!
 */
export function waterDepthAt(x: number, z: number, currentY?: number): number {
  const bh = bridgeDeckHeightAt(x, z);
  if (bh !== null && (currentY === undefined || currentY >= bh - 1.35)) return 0;
  if (railHeightProvider && railHeightProvider(x, z, currentY) !== null) return 0;
  return Math.max(0, WATER_LEVEL - terrainHeightAt(x, z));
}

/**
 * Deterministic organic muddy-patch mask [0..1] across the grassplains & river flats.
 * Values > 0.50 indicate damp muddy hollows/bogs shared between terrain coloring, wet mud decals, and grass clearing!
 */
export function mudPatchAt(x: number, z: number): number {
  const warpX = (fbm2D(x * 0.0042 + 19.3, z * 0.0042 - 7.1, 2) - 0.5) * 85;
  const warpZ = (fbm2D(x * 0.0042 - 11.7, z * 0.0042 + 23.4, 2) - 0.5) * 85;
  const broad = fbm2D((x + warpX) * 0.0068 + 41.2, (z + warpZ) * 0.0068 - 18.6, 3);
  const medium = fbm2D(x * 0.022 - 9.4, z * 0.022 + 31.8, 2);
  const raw = broad * 0.72 + medium * 0.28;
  // Crisp natural mud patches (~18% of open grassplains have organic muddy bogs & churned wet earth)
  return Math.max(0, Math.min(1, (raw - 0.52) / 0.24));
}

export type SurfaceType = 'dirt' | 'grass' | 'wood' | 'water' | 'rock';

export function surfaceTypeAt(x: number, z: number, currentY?: number): SurfaceType {
  const bh = bridgeDeckHeightAt(x, z);
  if (bh !== null && (currentY === undefined || currentY >= bh - 1.35)) return 'wood';
  if (railHeightProvider && railHeightProvider(x, z, currentY) !== null) return 'wood';
  const th = terrainHeightAt(x, z);
  if (th < WATER_LEVEL - 0.05) return 'water';
  if (trailDistanceAt(x, z) < 6.5 || mudPatchAt(x, z) > 0.52) return 'dirt';
  const region = nearestRegion(x, z);
  if (region.id === 'drybone_gulch' && Math.hypot(x - 115, z - -35) < 55) return 'dirt';
  if (region.id === 'redrock_canyon' || region.id === 'ironwood_depot') return 'rock';
  return 'grass';
}

export function groundNormalAt(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.65;
  const hL = groundHeightAt(x - e, z);
  const hR = groundHeightAt(x + e, z);
  const hD = groundHeightAt(x, z - e);
  const hU = groundHeightAt(x, z + e);
  return target.set(hL - hR, 2 * e, hD - hU).normalize();
}

export function groundSlopeAlongHeading(x: number, z: number, heading: number): number {
  // heading 0 = -Z, heading PI/2 = -X (standard Three.js yaw: forward = (-sin(y), 0, -cos(y)))
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  const h0 = groundHeightAt(x, z);
  const h1 = groundHeightAt(x + fx * 1.4, z + fz * 1.4);
  return (h1 - h0) / 1.4;
}

export function nearestRegion(x: number, z: number): RegionInfo {
  let best = REGIONS[0];
  let bestDist = Infinity;
  for (const r of REGIONS) {
    const d = Math.hypot(x - r.x, z - r.z);
    if (d < bestDist) {
      bestDist = d;
      best = r;
    }
  }
  return best;
}

export function biomeAt(x: number, z: number): RegionInfo['biome'] {
  if (creekDistanceAt(x, z) < 30) return 'river';
  return nearestRegion(x, z).biome;
}

// Collision Registry
export interface CircleCollider {
  kind: 'circle';
  x: number;
  z: number;
  radius: number;
  tag?: string;
}

export interface BoxCollider {
  kind: 'box';
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  rotY: number;
  maxY?: number;
  minY?: number;
  tag?: string;
}

export type WorldCollider = CircleCollider | BoxCollider;

export class ColliderRegistry {
  colliders: WorldCollider[] = [];
  // O(1) 2D Spatial Hash Grid (24m cells) so resolve() only tests ~4-8 local colliders instead of 400+!
  private readonly cellSize = 24;
  private grid = new Map<string, number[]>();
  private stamp = 0;
  private seenStamps: Int32Array = new Int32Array(512);

  clear() {
    this.colliders.length = 0;
    this.grid.clear();
  }

  private ensureSeenCapacity(needed: number) {
    if (this.seenStamps.length < needed) {
      const next = new Int32Array(Math.max(needed * 2, 1024));
      next.set(this.seenStamps);
      this.seenStamps = next;
    }
  }

  private insertIntoGrid(idx: number, minX: number, maxX: number, minZ: number, maxZ: number) {
    this.ensureSeenCapacity(idx + 1);
    const gx0 = Math.floor(minX / this.cellSize);
    const gx1 = Math.floor(maxX / this.cellSize);
    const gz0 = Math.floor(minZ / this.cellSize);
    const gz1 = Math.floor(maxZ / this.cellSize);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = `${gx},${gz}`;
        let bucket = this.grid.get(key);
        if (!bucket) {
          bucket = [];
          this.grid.set(key, bucket);
        }
        bucket.push(idx);
      }
    }
  }

  addCircle(x: number, z: number, radius: number, tag?: string) {
    const idx = this.colliders.length;
    this.colliders.push({ kind: 'circle', x, z, radius, tag });
    this.insertIntoGrid(idx, x - radius, x + radius, z - radius, z + radius);
  }

  addBox(
    cx: number,
    cz: number,
    width: number,
    depth: number,
    rotY = 0,
    tag?: string,
    maxY?: number,
    minY?: number
  ) {
    const idx = this.colliders.length;
    const hx = width * 0.5;
    const hz = depth * 0.5;
    this.colliders.push({
      kind: 'box',
      cx,
      cz,
      hx,
      hz,
      rotY,
      maxY,
      minY,
      tag,
    });
    const absCos = Math.abs(Math.cos(rotY));
    const absSin = Math.abs(Math.sin(rotY));
    const ex = hx * absCos + hz * absSin;
    const ez = hx * absSin + hz * absCos;
    this.insertIntoGrid(idx, cx - ex, cx + ex, cz - ez, cz + ez);
  }

  resolve(x: number, z: number, entityRadius: number, entityY?: number): { x: number; z: number; hit: boolean } {
    let px = x;
    let pz = z;
    let hit = false;

    // Soft world perimeter clamp
    if (px < -PLAYABLE_BOUND) {
      px = -PLAYABLE_BOUND;
      hit = true;
    } else if (px > PLAYABLE_BOUND) {
      px = PLAYABLE_BOUND;
      hit = true;
    }
    if (pz < -PLAYABLE_BOUND) {
      pz = -PLAYABLE_BOUND;
      hit = true;
    } else if (pz > PLAYABLE_BOUND) {
      pz = PLAYABLE_BOUND;
      hit = true;
    }

    const gx0 = Math.floor((px - entityRadius - 0.5) / this.cellSize);
    const gx1 = Math.floor((px + entityRadius + 0.5) / this.cellSize);
    const gz0 = Math.floor((pz - entityRadius - 0.5) / this.cellSize);
    const gz1 = Math.floor((pz + entityRadius + 0.5) / this.cellSize);
    const curStamp = ++this.stamp;

    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const bucket = this.grid.get(`${gx},${gz}`);
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          const idx = bucket[b];
          if (this.seenStamps[idx] === curStamp) continue;
          this.seenStamps[idx] = curStamp;

          const c = this.colliders[idx];
          if (c.kind === 'circle') {
            const dx = px - c.x;
            const dz = pz - c.z;
            const minD = c.radius + entityRadius;
            const distSq = dx * dx + dz * dz;
            if (distSq < minD * minD) {
              const dist = Math.sqrt(distSq) || 0.001;
              const push = minD - dist;
              px += (dx / dist) * push;
              pz += (dz / dist) * push;
              hit = true;
            }
          } else {
            if (c.maxY !== undefined && entityY !== undefined && entityY > c.maxY) {
              continue;
            }
            if (c.minY !== undefined && entityY !== undefined && entityY < c.minY) {
              continue;
            }
            // Transform point into box local space (exact inverse of Three.js Y-rotation!)
            const dx = px - c.cx;
            const dz = pz - c.cz;
            const cos = Math.cos(c.rotY);
            const sin = Math.sin(c.rotY);
            const lx = dx * cos - dz * sin;
            const lz = dx * sin + dz * cos;

            const clx = Math.max(-c.hx, Math.min(c.hx, lx));
            const clz = Math.max(-c.hz, Math.min(c.hz, lz));
            const ox = lx - clx;
            const oz = lz - clz;
            const distSq = ox * ox + oz * oz;

            if (distSq < entityRadius * entityRadius) {
              hit = true;
              let pushX = 0;
              let pushZ = 0;
              if (distSq > 1e-6) {
                const dist = Math.sqrt(distSq);
                const push = entityRadius - dist;
                pushX = (ox / dist) * push;
                pushZ = (oz / dist) * push;
              } else {
                const penX = c.hx - Math.abs(lx);
                const penZ = c.hz - Math.abs(lz);
                if (penX < penZ) {
                  pushX = (lx >= 0 ? 1 : -1) * (penX + entityRadius);
                } else {
                  pushZ = (lz >= 0 ? 1 : -1) * (penZ + entityRadius);
                }
              }
              px += pushX * cos + pushZ * sin;
              pz += -pushX * sin + pushZ * cos;
            }
          }
        }
      }
    }

    return { x: px, z: pz, hit };
  }

  /**
   * Fast analytical 3D line-segment intersection against all registered Box & Circle colliders
   * (walls, buildings, mesas, boulders, arches, towers). Returns closest hit fraction t in (0, 1), or null.
   */
  raycastSegment(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number
  ): number | null {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const lenSq2D = dx * dx + dz * dz;
    let bestT = 1.0;

    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (c.kind === 'box') {
        // Transform segment into box local XZ space (exact inverse of Three.js Y-rotation!)
        const cos = Math.cos(c.rotY);
        const sin = Math.sin(c.rotY);
        const ox = ax - c.cx;
        const oz = az - c.cz;
        const lax = ox * cos - oz * sin;
        const laz = ox * sin + oz * cos;
        const ldx = dx * cos - dz * sin;
        const ldz = dx * sin + dz * cos;

        let tMin = 0.0;
        let tMax = bestT;

        if (Math.abs(ldx) < 1e-7) {
          if (lax < -c.hx || lax > c.hx) continue;
        } else {
          let tx1 = (-c.hx - lax) / ldx;
          let tx2 = (c.hx - lax) / ldx;
          if (tx1 > tx2) {
            const tmp = tx1;
            tx1 = tx2;
            tx2 = tmp;
          }
          tMin = Math.max(tMin, tx1);
          tMax = Math.min(tMax, tx2);
          if (tMin > tMax) continue;
        }

        if (Math.abs(ldz) < 1e-7) {
          if (laz < -c.hz || laz > c.hz) continue;
        } else {
          let tz1 = (-c.hz - laz) / ldz;
          let tz2 = (c.hz - laz) / ldz;
          if (tz1 > tz2) {
            const tmp = tz1;
            tz1 = tz2;
            tz2 = tmp;
          }
          tMin = Math.max(tMin, tz1);
          tMax = Math.min(tMax, tz2);
          if (tMin > tMax) continue;
        }

        if (tMax < 0.015 || tMin >= bestT) continue;
        const hitT = Math.max(0.015, tMin);
        const hitY = ay + dy * hitT;
        if (c.maxY !== undefined && hitY > c.maxY + 0.15) continue;
        if (c.minY !== undefined && hitY < c.minY - 0.15) continue;
        bestT = hitT;
      } else {
        // Circle collider intersection in XZ
        if (lenSq2D < 1e-6) continue;
        const fx = ax - c.x;
        const fz = az - c.z;
        const r = c.radius;
        const bCoef = 2 * (fx * dx + fz * dz);
        const cCoef = fx * fx + fz * fz - r * r;
        const disc = bCoef * bCoef - 4 * lenSq2D * cCoef;
        if (disc < 0) continue;
        const sqrtDisc = Math.sqrt(disc);
        const t1 = (-bCoef - sqrtDisc) / (2 * lenSq2D);
        const t2 = (-bCoef + sqrtDisc) / (2 * lenSq2D);
        if (t2 < 0.015 || t1 >= bestT) continue;
        const hitT = t1 >= 0.015 ? t1 : t2;
        if (hitT < bestT) {
          bestT = hitT;
        }
      }
    }

    return bestT < 0.995 ? bestT : null;
  }
}
