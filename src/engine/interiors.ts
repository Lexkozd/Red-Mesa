import * as THREE from 'three';
import { createLatheProfile } from './highPolySculpt';
import { freezeStaticHierarchy, mergeStaticGroupByMaterial, type VirtualPointLight } from './perfUtils';
import { ColliderRegistry, groundHeightAt } from './terrain';
import type { ProceduralTextureSet } from './textures';
import type { DesignatedShopKind } from './types';

export interface IndoorZone {
  name: string;
  kind: 'saloon' | 'inn' | 'barber' | 'gunsmith' | 'general' | 'stable';
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  rotY: number;
  isShop?: boolean;
  shopKind?: DesignatedShopKind;
  shopName?: string;
}

export interface CardTableSpot {
  x: number;
  z: number;
  saloonName: string;
}

export function isInsideIndoorZone(x: number, z: number, zones: IndoorZone[]): IndoorZone | null {
  for (const zInfo of zones) {
    const dx = x - zInfo.cx;
    const dz = z - zInfo.cz;
    const cos = Math.cos(zInfo.rotY);
    const sin = Math.sin(zInfo.rotY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    if (Math.abs(lx) < zInfo.hx && Math.abs(lz) < zInfo.hz) {
      return zInfo;
    }
  }
  return null;
}

// Reusable scratch output so per-frame shop safe-zone detection creates ZERO heap allocations!
const _shopZoneResult: { shopKind: DesignatedShopKind; shopName: string } = {
  shopKind: 'general',
  shopName: '',
};

/**
 * Checks whether world position (x, z) is inside (or stepping onto the front doorway porch of)
 * any designated physical shop safe zone (1.5 m doorway porch margin so weapons holster smoothly on entry!).
 */
export function getShopZoneAt(
  x: number,
  z: number,
  zones: IndoorZone[]
): { shopKind: DesignatedShopKind; shopName: string } | null {
  for (let i = 0; i < zones.length; i++) {
    const zInfo = zones[i];
    if (!zInfo.isShop || !zInfo.shopKind || !zInfo.shopName) continue;
    const dx = x - zInfo.cx;
    const dz = z - zInfo.cz;
    const cos = Math.cos(zInfo.rotY);
    const sin = Math.sin(zInfo.rotY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    // Interior footprint + 1.5 m doorway/porch apron in front (+Z local)
    if (Math.abs(lx) < zInfo.hx + 0.85 && lz > -(zInfo.hz + 0.55) && lz < zInfo.hz + 2.15) {
      _shopZoneResult.shopKind = zInfo.shopKind;
      _shopZoneResult.shopName = zInfo.shopName;
      return _shopZoneResult;
    }
  }
  return null;
}

export interface WalkableBuildingOptions {
  name: string;
  kind: 'saloon' | 'inn' | 'barber' | 'gunsmith' | 'general' | 'stable';
  x: number;
  z: number;
  rotY: number;
  width: number;
  depth: number;
  height: number;
  falseFrontExtra: number;
  twoStory?: boolean;
  adobeStyle?: boolean;
  isShop?: boolean;
  shopKind?: DesignatedShopKind;
  shopName?: string;
  signTexture: THREE.Texture;
  textures: ProceduralTextureSet;
  colliders: ColliderRegistry;
  indoorZones: IndoorZone[];
  virtualLights: VirtualPointLight[];
  cardTables?: CardTableSpot[];
  barberPoles?: THREE.Mesh[];
}

export function buildWalkableInteriorBuilding(opts: WalkableBuildingOptions): THREE.Group {
  const {
    name,
    kind,
    x,
    z,
    rotY,
    width,
    depth,
    height,
    falseFrontExtra,
    twoStory,
    adobeStyle,
    isShop,
    shopKind,
    shopName,
    signTexture,
    textures,
    colliders,
    indoorZones,
    virtualLights,
    cardTables,
    barberPoles,
  } = opts;

  const g = new THREE.Group();
  const baseY = groundHeightAt(x, z);
  g.position.set(x, baseY, z);
  g.rotation.y = rotY;
  const interiorDetail = new THREE.Group();
  const skipMerge = new Set<THREE.Object3D>([interiorDetail]);
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  const toWorldX = (lx: number, lz: number) => x + lx * cosR + lz * sinR;
  const toWorldZ = (lx: number, lz: number) => z - lx * sinR + lz * cosR;

  const wallThick = 0.42;
  const doorWidth = 2.8;
  const doorHeight = 3.1;

  const wallMat = adobeStyle
    ? new THREE.MeshStandardMaterial({
        map: textures.adobePlaster,
        normalMap: textures.adobePlasterNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.9,
      })
    : new THREE.MeshStandardMaterial({
        map: textures.woodPlank,
        normalMap: textures.woodPlankNormal,
        normalScale: new THREE.Vector2(0.9, 0.9),
        roughness: 0.85,
      });

  const woodDarkMat = new THREE.MeshStandardMaterial({
    map: textures.woodDark,
    normalMap: textures.woodPlankNormal,
    roughness: 0.88,
  });
  const mahoganyMat = new THREE.MeshStandardMaterial({
    map: textures.mahoganyWood,
    normalMap: textures.woodPlankNormal,
    roughness: 0.48,
    metalness: 0.08,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    map: textures.interiorFloor,
    normalMap: textures.woodPlankNormal,
    roughness: 0.78,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#33251d', roughness: 0.92 });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMasonry,
    normalMap: textures.stoneMasonryNormal,
    roughness: 0.92,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#d4a359',
    roughness: 0.28,
    metalness: 0.85,
  });
  const feltMat = new THREE.MeshStandardMaterial({ color: '#274f38', roughness: 0.92 });
  const rugMat = new THREE.MeshStandardMaterial({ map: textures.navajoBlanket, roughness: 0.94 });
  const linenMat = new THREE.MeshStandardMaterial({ color: '#e5dac7', roughness: 0.9 });
  const quiltMat = new THREE.MeshStandardMaterial({ color: '#8f3122', roughness: 0.88 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: '#ffe19c',
    emissive: new THREE.Color('#ffaa44'),
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });

  // Helper to place a wall box & register its oriented world-space collider
  const addLocalCollider = (lx: number, lz: number, w: number, d: number) => {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const wx = x + lx * cos + lz * sin;
    const wz = z - lx * sin + lz * cos;
    colliders.addBox(wx, wz, w, d, rotY, 'interior_wall');
  };

  // Hardwood Interior Floor & Raised Porch Deck
  const floor = new THREE.Mesh(new THREE.BoxGeometry(width, 0.24, depth), floorMat);
  floor.position.set(0, 0.08, 0);
  floor.receiveShadow = true;
  g.add(floor);

  const porch = new THREE.Mesh(new THREE.BoxGeometry(width + 0.8, 0.22, 2.7), woodDarkMat);
  porch.position.set(0, 0.08, depth * 0.5 + 1.35);
  porch.receiveShadow = true;
  g.add(porch);

  // Back Wall
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(width, height, wallThick), wallMat);
  backWall.position.set(0, height * 0.5, -depth * 0.5 + wallThick * 0.5);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  g.add(backWall);
  addLocalCollider(0, -depth * 0.5 + wallThick * 0.5, width, wallThick);

  // Left & Right Side Walls
  for (const side of [-1, 1]) {
    const sw = new THREE.Mesh(new THREE.BoxGeometry(wallThick, height, depth), wallMat);
    sw.position.set(side * (width * 0.5 - wallThick * 0.5), height * 0.5, 0);
    sw.castShadow = true;
    sw.receiveShadow = true;
    g.add(sw);
    addLocalCollider(side * (width * 0.5 - wallThick * 0.5), 0, wallThick, depth);
  }

  // Front Wall split left & right around open walkable doorway (+ header lintel above doorway)
  const frontSideW = (width - doorWidth) * 0.5;
  const frontZ = depth * 0.5 - wallThick * 0.5;
  for (const side of [-1, 1]) {
    const fw = new THREE.Mesh(new THREE.BoxGeometry(frontSideW, height, wallThick), wallMat);
    const lx = side * (doorWidth * 0.5 + frontSideW * 0.5);
    fw.position.set(lx, height * 0.5, frontZ);
    fw.castShadow = true;
    fw.receiveShadow = true;
    g.add(fw);
    addLocalCollider(lx, frontZ, frontSideW, wallThick);
  }
  const doorHeaderH = height - doorHeight;
  const doorHeader = new THREE.Mesh(new THREE.BoxGeometry(doorWidth, doorHeaderH, wallThick), wallMat);
  doorHeader.position.set(0, doorHeight + doorHeaderH * 0.5, frontZ);
  g.add(doorHeader);

  // Iconic Swinging Saloon Batwing Doors (open/non-blocking) or Open Inn Doorframe
  if (kind === 'saloon') {
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.45, 0.08), mahoganyMat);
      wing.position.set(side * 1.15, 1.42, frontZ + 0.35);
      wing.rotation.y = side * -1.15; // swung invitingly inward/open
      g.add(wing);
    }
  } else {
    const openDoor = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.75, 0.09), woodDarkMat);
    openDoor.position.set(-1.35, 1.45, frontZ - 0.55);
    openDoor.rotation.y = 1.25;
    g.add(openDoor);
  }

  // Western False Front Parapet + Cornice + Painted Signboard
  const parapet = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.25, falseFrontExtra, 0.38),
    wallMat
  );
  parapet.position.set(0, height + falseFrontExtra * 0.5, depth * 0.5);
  parapet.castShadow = true;
  g.add(parapet);

  const cornice = new THREE.Mesh(new THREE.BoxGeometry(width + 0.65, 0.36, 0.65), woodDarkMat);
  cornice.position.set(0, height + falseFrontExtra + 0.14, depth * 0.5 + 0.12);
  g.add(cornice);

  const signMat = new THREE.MeshStandardMaterial({ map: signTexture, roughness: 0.74 });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.7, 1.35), signMat);
  sign.position.set(0, height + falseFrontExtra * 0.48, depth * 0.5 + 0.22);
  g.add(sign);

  // Roof & Porch Awning + Posts
  const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 0.5, 0.32, depth + 0.6), roofMat);
  roof.position.set(0, height + 0.16, 0);
  roof.castShadow = true;
  g.add(roof);

  const awningY = twoStory ? 3.65 : height - 0.5;
  const awning = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 0.2, 2.65), roofMat);
  awning.position.set(0, awningY, depth * 0.5 + 1.35);
  awning.rotation.x = 0.12;
  awning.castShadow = true;
  g.add(awning);

  for (let i = 0; i < 4; i++) {
    const t = i / 3 - 0.5;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, awningY - 0.1, 0.18), woodDarkMat);
    post.position.set(t * (width - 0.5), awningY * 0.5, depth * 0.5 + 2.45);
    post.castShadow = true;
    g.add(post);
  }

  // Porch Warm Lantern + Interior Hanging Brass Chandelier (virtual pooled lights for 6x faster shading!)
  const porchZ = depth * 0.5 + 1.85;
  virtualLights.push({
    x: toWorldX(0, porchZ),
    y: baseY + awningY - 0.35,
    z: toWorldZ(0, porchZ),
    color: 0xffaa4c,
    baseIntensity: 1.9,
    distance: 18,
    decay: 1.6,
    isNightLantern: true,
    phase: virtualLights.length * 2.1,
  });

  const chandelier = new THREE.Group();
  chandelier.position.set(0, height - 1.15, 0);
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.15, 12), brassMat);
  chain.position.y = 0.55;
  const centerHub = new THREE.Mesh(
    createLatheProfile(
      [
        [0.04, -0.26],
        [0.14, -0.14],
        [0.18, 0.0],
        [0.12, 0.14],
        [0.05, 0.28],
      ],
      16
    ),
    brassMat
  );
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.045, 10, 28), brassMat);
  ring.rotation.x = Math.PI / 2;
  chandelier.add(chain, centerHub, ring);
  const chimneyGeo = createLatheProfile(
    [
      [0.075, 0.0],
      [0.115, 0.09],
      [0.085, 0.2],
      [0.065, 0.28],
    ],
    14
  );
  for (let c = 0; c < 6; c++) {
    const a = (c / 6) * Math.PI * 2;
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.14, 0, Math.sin(a) * 0.14),
      new THREE.Vector3(Math.cos(a) * 0.54, -0.18, Math.sin(a) * 0.54),
      new THREE.Vector3(Math.cos(a) * 0.95, 0.02, Math.sin(a) * 0.95),
    ]);
    const arm = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 10, 0.022, 8, false), brassMat);
    const bulb = new THREE.Mesh(chimneyGeo, glowMat);
    bulb.position.set(Math.cos(a) * 0.95, 0.04, Math.sin(a) * 0.95);
    chandelier.add(arm, bulb);
  }
  virtualLights.push({
    x,
    y: baseY + height - 1.35,
    z,
    color: 0xffba66,
    baseIntensity: 4.8,
    distance: 22,
    decay: 1.4,
    isNightLantern: false,
    phase: 0,
  });
  interiorDetail.add(chandelier);
  const exteriorChildCount = g.children.length;

  // Shared high-poly lathed bottle & turned furniture profiles
  const bottleGeo = createLatheProfile(
    [
      [0.058, 0.0],
      [0.058, 0.16],
      [0.048, 0.21],
      [0.022, 0.25],
      [0.02, 0.31],
      [0.026, 0.33],
      [0.018, 0.34],
    ],
    24
  );

  // =========================================================================
  // FURNISHED HIGH-POLY WALKABLE 3D INTERIOR: SALOON BAR vs BARBER vs INN
  // =========================================================================
  if (kind === 'saloon') {
    // Long Polished Mahogany Bar Counter along Back-Left
    const barW = width * 0.58;
    const barCounter = new THREE.Mesh(new THREE.BoxGeometry(barW, 1.12, 0.95), mahoganyMat);
    barCounter.position.set(-width * 0.14, 0.72, -depth * 0.25);
    barCounter.castShadow = true;
    barCounter.receiveShadow = true;
    const barTop = new THREE.Mesh(new THREE.BoxGeometry(barW + 0.18, 0.1, 1.15), mahoganyMat);
    barTop.position.set(-width * 0.14, 1.3, -depth * 0.25);
    const footRail = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, barW, 20), brassMat);
    footRail.rotation.z = Math.PI / 2;
    footRail.position.set(-width * 0.14, 0.3, -depth * 0.25 + 0.62);
    g.add(barCounter, barTop, footRail);

    // Backbar Shelving & High-Poly Lathed Liquor Bottles
    const backBar = new THREE.Mesh(new THREE.BoxGeometry(barW, 2.8, 0.45), mahoganyMat);
    backBar.position.set(-width * 0.14, 1.55, -depth * 0.5 + 0.65);
    g.add(backBar);
    const bottleColors = ['#c97b2c', '#3c7a47', '#9e2c22', '#d4a359'];
    for (let b = 0; b < 12; b++) {
      const bMat = new THREE.MeshStandardMaterial({
        color: bottleColors[b % bottleColors.length],
        roughness: 0.12,
        metalness: 0.25,
      });
      const bottle = new THREE.Mesh(bottleGeo, bMat);
      bottle.position.set(
        -width * 0.14 - barW * 0.42 + b * (barW * 0.075),
        1.52 + (b % 2) * 0.55,
        -depth * 0.5 + 0.85
      );
      g.add(bottle);
    }

    // High-Poly Turned Bar Stools with Foot Rings & Contoured Seats
    const stoolPedGeo = createLatheProfile(
      [
        [0.2, 0.0],
        [0.09, 0.08],
        [0.055, 0.35],
        [0.075, 0.45],
        [0.048, 0.72],
      ],
      24
    );
    for (let s = 0; s < 4; s++) {
      const sx = -width * 0.36 + s * 1.45;
      const stoolLeg = new THREE.Mesh(stoolPedGeo, woodDarkMat);
      stoolLeg.position.set(sx, 0.16, -depth * 0.25 + 1.05);
      const stoolRing = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.015, 10, 26), brassMat);
      stoolRing.rotation.x = Math.PI / 2;
      stoolRing.position.set(sx, 0.42, -depth * 0.25 + 1.05);
      const stoolTop = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.21, 0.085, 28), mahoganyMat);
      stoolTop.position.set(sx, 0.9, -depth * 0.25 + 1.05);
      g.add(stoolLeg, stoolRing, stoolTop);
    }

    // Two High-Poly Turned Pedestal Felt-Topped Poker Tables + Sculpted Chairs & Chip Stacks
    const tablePedGeo = createLatheProfile(
      [
        [0.36, 0.0],
        [0.28, 0.08],
        [0.14, 0.24],
        [0.18, 0.42],
        [0.12, 0.62],
        [0.22, 0.76],
      ],
      30
    );
    const chipMat = new THREE.MeshStandardMaterial({ color: '#c84b31', roughness: 0.4 });
    for (const [tx, tz] of [
      [width * 0.25, 0.6],
      [-width * 0.24, 1.5],
    ]) {
      const tableBase = new THREE.Mesh(tablePedGeo, woodDarkMat);
      tableBase.position.set(tx, 0.18, tz);
      const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.94, 0.9, 0.11, 40), mahoganyMat);
      tableTop.position.set(tx, 0.96, tz);
      const tableRim = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.045, 14, 42), mahoganyMat);
      tableRim.rotation.x = Math.PI / 2;
      tableRim.position.set(tx, 1.01, tz);
      const felt = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.025, 40), feltMat);
      felt.position.set(tx, 1.02, tz);
      const chipStack = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 20), chipMat);
      chipStack.position.set(tx + 0.3, 1.09, tz - 0.15);
      g.add(tableBase, tableTop, tableRim, felt, chipStack);

      for (let c = 0; c < 3; c++) {
        const ca = (c / 3) * Math.PI * 2 + 0.4;
        const ch = new THREE.Group();
        ch.position.set(tx + Math.cos(ca) * 1.25, 0.2, tz + Math.sin(ca) * 1.25);
        ch.rotation.y = -ca + Math.PI / 2;
        const cSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.07, 22), woodDarkMat);
        cSeat.position.y = 0.46;
        const cBack = new THREE.Mesh(
          new THREE.TorusGeometry(0.23, 0.028, 12, 22, Math.PI),
          woodDarkMat
        );
        cBack.position.set(0, 0.72, -0.18);
        ch.add(cSeat, cBack);
        for (const [lx, lz] of [
          [-0.16, -0.16],
          [0.16, -0.16],
          [-0.16, 0.16],
          [0.16, 0.16],
        ]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.46, 10), woodDarkMat);
          leg.position.set(lx, 0.23, lz);
          ch.add(leg);
        }
        g.add(ch);
      }

      // Register first felt poker table for interactive Blackjack / 5-Card Draw!
      if (cardTables && tx > 0) {
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        cardTables.push({
          x: x + tx * cos + tz * sin,
          z: z - tx * sin + tz * cos,
          saloonName: name,
        });
      }
    }

    // Detailed Upright Frontier Saloon Piano (individual black/white keys, sconces & brass pedals!)
    const pianoX = width * 0.5 - 0.85;
    const piano = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.44, 1.88), mahoganyMat);
    piano.position.set(pianoX, 0.88, -1.6);
    const pianoCrown = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.1, 1.98), mahoganyMat);
    pianoCrown.position.set(pianoX, 1.62, -1.6);
    const keys = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 1.56), linenMat);
    keys.position.set(pianoX - 0.44, 0.94, -1.6);
    const blackKeyMat = new THREE.MeshStandardMaterial({ color: '#141211', roughness: 0.25 });
    for (let k = 0; k < 12; k++) {
      const bk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.042), blackKeyMat);
      bk.position.set(pianoX - 0.39, 0.99, -2.26 + k * 0.12);
      g.add(bk);
    }
    for (const pz of [-1.72, -1.48]) {
      const pedal = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.08, 8, 12), brassMat);
      pedal.rotation.z = Math.PI / 2;
      pedal.position.set(pianoX - 0.38, 0.25, pz);
      g.add(pedal);
    }
    const pianoBench = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.96), woodDarkMat);
    pianoBench.position.set(width * 0.5 - 1.72, 0.42, -1.6);
    g.add(piano, pianoCrown, keys, pianoBench);
  } else if (kind === 'barber') {
    // WALKABLE FRONTIER HAIR SALOON & BARBER SHOP!
    // Iconic High-Poly Rotating Striped Barber Pole with Ornate Lathed Brass Finials!
    const poleMat = new THREE.MeshStandardMaterial({ map: textures.barberPole, roughness: 0.22 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.45, 36), poleMat);
    pole.position.set(doorWidth * 0.5 + 0.85, 1.75, depth * 0.5 + 0.42);
    const capGeo = createLatheProfile(
      [
        [0.17, 0.0],
        [0.15, 0.08],
        [0.12, 0.16],
        [0.06, 0.24],
        [0.08, 0.3],
        [0.02, 0.36],
      ],
      28
    );
    const poleCapTop = new THREE.Mesh(capGeo, brassMat);
    poleCapTop.position.set(doorWidth * 0.5 + 0.85, 2.47, depth * 0.5 + 0.42);
    const poleCapBot = new THREE.Mesh(capGeo, brassMat);
    poleCapBot.rotation.x = Math.PI;
    poleCapBot.position.set(doorWidth * 0.5 + 0.85, 1.03, depth * 0.5 + 0.42);
    g.add(pole, poleCapTop, poleCapBot);
    skipMerge.add(pole);
    skipMerge.add(poleCapTop);
    skipMerge.add(poleCapBot);
    barberPoles?.push(pole);

    // Tall Beveled Barber Mirrors & Mahogany Apothecary Counter along back wall
    const counter = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.95, 0.65), mahoganyMat);
    counter.position.set(0, 0.65, -depth * 0.5 + 0.85);
    const mirrorMat = new THREE.MeshStandardMaterial({
      color: '#cfdce6',
      roughness: 0.06,
      metalness: 0.94,
    });
    const chairBaseGeo = createLatheProfile(
      [
        [0.38, 0.0],
        [0.34, 0.06],
        [0.16, 0.14],
        [0.12, 0.42],
        [0.24, 0.46],
      ],
      32
    );
    for (const mx of [-1.8, 1.8]) {
      const mFrame = new THREE.Mesh(new THREE.BoxGeometry(1.74, 1.88, 0.12), mahoganyMat);
      mFrame.position.set(mx, 2.25, -depth * 0.5 + 0.56);
      const mGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 1.6), mirrorMat);
      mGlass.position.set(mx, 2.25, -depth * 0.5 + 0.63);
      g.add(mFrame, mGlass);

      // Sculpted Tufted Crimson Velvet & Hydraulic Brass Barber Chair facing mirror!
      const cz = -depth * 0.5 + 2.35;
      const cBase = new THREE.Mesh(chairBaseGeo, brassMat);
      cBase.position.set(mx, 0.18, cz);
      const cSeat = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.48, 12, 22), quiltMat);
      cSeat.rotation.z = Math.PI / 2;
      cSeat.scale.set(0.65, 1.0, 2.1);
      cSeat.position.set(mx, 0.72, cz);
      const cBack = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.54, 12, 22), quiltMat);
      cBack.scale.set(2.2, 1.0, 0.58);
      cBack.position.set(mx, 1.18, cz + 0.32);
      const cHeadrest = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.24, 10, 18), quiltMat);
      cHeadrest.rotation.z = Math.PI / 2;
      cHeadrest.position.set(mx, 1.68, cz + 0.34);
      const cFootrest = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.54, 14), brassMat);
      cFootrest.rotation.z = Math.PI / 2;
      cFootrest.position.set(mx, 0.46, cz - 0.5);
      g.add(cBase, cSeat, cBack, cHeadrest, cFootrest);
    }

    // High-Poly Lathed Tonic & Cologne Bottles on counter
    for (let t = 0; t < 8; t++) {
      const tonic = new THREE.Mesh(
        bottleGeo,
        new THREE.MeshStandardMaterial({
          color: t % 2 === 0 ? '#3e7fa6' : '#c9883a',
          roughness: 0.12,
        })
      );
      tonic.scale.setScalar(0.8);
      tonic.position.set(-2.6 + t * 0.72, 1.13, -depth * 0.5 + 0.85);
      g.add(tonic);
    }

    // Waiting Bench & Rug
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.4), rugMat);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.21, 0.9);
    g.add(rug);
  } else if (kind === 'gunsmith') {
    // WALKABLE FRONTIER GUNSMITH & ARMORY SHOP!
    const steelMat = new THREE.MeshStandardMaterial({ color: '#2b3036', roughness: 0.34, metalness: 0.84 });
    const counter = new THREE.Mesh(new THREE.BoxGeometry(width * 0.64, 1.06, 0.92), mahoganyMat);
    counter.position.set(0, 0.68, -depth * 0.22);
    const glassCase = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.42, 0.28, 0.68),
      new THREE.MeshStandardMaterial({ color: '#c4d8e2', roughness: 0.14, metalness: 0.35 })
    );
    glassCase.position.set(0, 1.32, -depth * 0.22);
    g.add(counter, glassCase);

    // Wall-mounted walnut rifle & shotgun display rack along the back wall
    const rackBack = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 2.2, 0.22), woodDarkMat);
    rackBack.position.set(0, 1.85, -depth * 0.5 + 0.56);
    g.add(rackBack);
    for (let r = 0; r < 6; r++) {
      const rx = -width * 0.26 + r * (width * 0.104);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.55, 0.12), mahoganyMat);
      stock.position.set(rx, 1.35, -depth * 0.5 + 0.74);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 1.08, 8), steelMat);
      barrel.position.set(rx, 2.02, -depth * 0.5 + 0.74);
      g.add(stock, barrel);
    }
    // Stacked brass-banded ammunition crates & gunpowder kegs
    for (const [cx, cz] of [
      [-width * 0.36, 0.9],
      [-width * 0.34, -0.5],
      [width * 0.35, 0.5],
    ]) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.76, 0.85), woodDarkMat);
      crate.position.set(cx, 0.54, cz);
      g.add(crate);
    }
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.2), rugMat);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.21, 1.0);
    g.add(rug);
  } else if (kind === 'general') {
    // WALKABLE FRONTIER GENERAL PROVISIONS & MERCANTILE STORE!
    const counter = new THREE.Mesh(new THREE.BoxGeometry(width * 0.66, 1.04, 0.92), woodDarkMat);
    counter.position.set(0, 0.66, -depth * 0.22);
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(width * 0.68, 0.09, 1.06), mahoganyMat);
    counterTop.position.set(0, 1.21, -depth * 0.22);
    g.add(counter, counterTop);

    // Tall stocked wooden provision shelves along the back wall with colorful frontier tins & jars
    const shelfBack = new THREE.Mesh(new THREE.BoxGeometry(width * 0.74, 2.6, 0.42), woodDarkMat);
    shelfBack.position.set(0, 1.48, -depth * 0.5 + 0.64);
    g.add(shelfBack);
    const tinColors = ['#b3472d', '#d4a359', '#3f6e52', '#8f5a38', '#466882'];
    for (let s = 0; s < 10; s++) {
      const tinMat = new THREE.MeshStandardMaterial({ color: tinColors[s % tinColors.length], roughness: 0.42 });
      const tin = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.26, 10), tinMat);
      tin.position.set(-width * 0.3 + s * (width * 0.066), 1.45 + (s % 2) * 0.55, -depth * 0.5 + 0.88);
      g.add(tin);
    }
    // Side supply crates & burlap flour sacks
    for (const [cx, cz] of [
      [-width * 0.36, 0.8],
      [width * 0.35, 0.85],
      [width * 0.34, -0.55],
    ]) {
      const sack = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.78, 0.86), linenMat);
      sack.position.set(cx, 0.55, cz);
      g.add(sack);
    }
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 2.3), rugMat);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.21, 0.95);
    g.add(rug);
  } else if (kind === 'stable') {
    // WALKABLE FRONTIER LIVERY STABLE & TACK SHOP!
    const hayMat = new THREE.MeshStandardMaterial({ color: '#c9a653', roughness: 0.96 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: '#5c341d', roughness: 0.78 });
    const tackCounter = new THREE.Mesh(new THREE.BoxGeometry(width * 0.56, 1.04, 0.88), woodDarkMat);
    tackCounter.position.set(0, 0.66, -depth * 0.22);
    g.add(tackCounter);

    // Timber stall rail dividers & golden hay bales flanking both wings
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16, 0.16), woodDarkMat);
      rail.position.set(side * (width * 0.32), 1.12, 0.55);
      const hay = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.78, 1.05), hayMat);
      hay.position.set(side * (width * 0.34), 0.54, -0.65);
      const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.42, 0.62), leatherMat);
      saddle.position.set(side * (width * 0.34), 1.32, 0.55);
      g.add(rail, hay, saddle);
    }
    // Horse bridle & tack wall pegs along back wall
    const tackBoard = new THREE.Mesh(new THREE.BoxGeometry(width * 0.68, 1.4, 0.18), woodDarkMat);
    tackBoard.position.set(0, 1.8, -depth * 0.5 + 0.56);
    g.add(tackBoard);
  } else {
    // FRONTIER INN & BOARDING HOUSE INTERIOR
    // Woven Navajo Lobby Rug
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 2.8), rugMat);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.21, 0.8);
    g.add(rug);

    // Reception Desk & High-Poly Lathed Brass Banker Oil Lamp
    const desk = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.08, 0.85), mahoganyMat);
    desk.position.set(-width * 0.22, 0.72, -depth * 0.22);
    const lampBase = new THREE.Mesh(
      createLatheProfile(
        [
          [0.14, 0.0],
          [0.06, 0.1],
          [0.11, 0.22],
          [0.05, 0.28],
        ],
        22
      ),
      brassMat
    );
    lampBase.position.set(-width * 0.22 + 1.0, 1.26, -depth * 0.22);
    const deskLamp = new THREE.Mesh(chimneyGeo, glowMat);
    deskLamp.position.set(-width * 0.22 + 1.0, 1.5, -depth * 0.22);
    g.add(desk, lampBase, deskLamp);

    // Stone Hearth Fireplace with Warm Embers
    const hearth = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.8, 0.85), stoneMat);
    hearth.position.set(0, 1.55, -depth * 0.5 + 0.75);
    const embers = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 0.35), glowMat);
    embers.position.set(0, 0.48, -depth * 0.5 + 1.08);
    g.add(hearth, embers);

    // Cozy Furnished Turned Four-Poster Guest Bed Alcove (Right Wing)
    const bx = width * 0.26;
    const bz = -depth * 0.12;
    const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.52, 2.4), woodDarkMat);
    bedFrame.position.set(bx, 0.44, bz);
    const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.35, 0.14), mahoganyMat);
    headboard.position.set(bx, 0.88, bz - 1.15);
    const postGeo = createLatheProfile(
      [
        [0.055, 0.0],
        [0.048, 0.9],
        [0.075, 1.05],
        [0.035, 1.18],
        [0.06, 1.28],
        [0.015, 1.38],
      ],
      20
    );
    for (const [px, pz] of [
      [-1.02, -1.16],
      [1.02, -1.16],
      [-1.02, 1.16],
      [1.02, 1.16],
    ]) {
      const post = new THREE.Mesh(postGeo, mahoganyMat);
      post.position.set(bx + px, 0.2, bz + pz);
      g.add(post);
    }
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.24, 2.2), linenMat);
    mattress.position.set(bx, 0.76, bz);
    const quilt = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.26, 1.55), quiltMat);
    quilt.position.set(bx, 0.78, bz + 0.28);
    const pillowGeo = new THREE.SphereGeometry(0.28, 22, 16);
    for (const px of [-0.46, 0.46]) {
      const pillow = new THREE.Mesh(pillowGeo, linenMat);
      pillow.scale.set(1.55, 0.42, 0.92);
      pillow.position.set(bx + px, 0.96, bz - 0.75);
      g.add(pillow);
    }
    g.add(bedFrame, headboard, mattress, quilt);

    // Wooden Staircase rising to upper floor mezzanine
    for (let st = 0; st < 8; st++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.24, 0.38), woodDarkMat);
      step.position.set(-width * 0.5 + 1.15, 0.35 + st * 0.32, 1.4 - st * 0.38);
      g.add(step);
    }
  }

  // Move all indoor furniture (added after exterior shell, except exterior barber pole) into interiorDetail
  const interiorChildren: THREE.Object3D[] = [];
  for (let i = exteriorChildCount; i < g.children.length; i++) {
    const child = g.children[i];
    if (!skipMerge.has(child)) {
      interiorChildren.push(child);
    }
  }
  for (const ch of interiorChildren) {
    g.remove(ch);
    interiorDetail.add(ch);
  }

  // Merge interior furniture by material (drops ~70 indoor draw calls down to ~8) & disable shadow casting on indoor clutter
  interiorDetail.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = false;
  });
  mergeStaticGroupByMaterial(interiorDetail);

  // Merge exterior walls/roof/porch by material (preserving spinning barber pole!)
  mergeStaticGroupByMaterial(g, skipMerge);
  g.add(interiorDetail);
  freezeStaticHierarchy(g, skipMerge);

  // Register walkable indoor zone (with designated physical shop safe-zone metadata when isShop is set!)
  indoorZones.push({
    name: shopName ?? name,
    kind,
    cx: x,
    cz: z,
    hx: width * 0.5 - 0.5,
    hz: depth * 0.5 - 0.5,
    rotY,
    isShop,
    shopKind,
    shopName,
  });

  g.userData.interiorDetail = interiorDetail;
  g.userData.interiorCenter = new THREE.Vector3(x, baseY + height * 0.5, z);
  g.userData.interiorRadius = Math.max(width, depth) * 0.75;
  g.userData.lodMeta = {
    width,
    depth,
    height: height + falseFrontExtra * 0.35,
    wallHex: adobeStyle ? 0xc7a37e : 0x7b563c,
    roofHex: 0x33241c,
  };
  return g;
}
