import * as THREE from 'three';

/**
 * High-poly procedural geometry sculpting utilities for Red Mesa.
 * Produces smooth, anatomically & mechanically contoured meshes with high
 * subdivision density, pinched hats, fluted cylinders, spoked wheels, and
 * organic multi-octave rock/flora forms.
 */

export function createLatheProfile(
  points: [number, number][],
  radialSegs = 36,
  phiStart = 0,
  phiLength = Math.PI * 2
): THREE.LatheGeometry {
  const vecs = points.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y));
  const geo = new THREE.LatheGeometry(vecs, radialSegs, phiStart, phiLength);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an iconic, ultra-high-poly Western Stetson cowboy hat with:
 * - Rolled curled side brim and front/rear dip
 * - Authentic pinched cattleman crown crease + front finger dents
 * - Contour-hugging braided hatband
 */
export function createPinchedStetsonHat(
  brimRadius = 0.365,
  crownRadius = 0.168,
  crownHeight = 0.19,
  radialSegs = 48
): {
  brimGeo: THREE.BufferGeometry;
  crownGeo: THREE.BufferGeometry;
  bandGeo: THREE.BufferGeometry;
} {
  // 1. High-poly contoured brim with rolled outer lip (radial rings x radialSegs)
  const brimRings = 10;
  const brimGeo = new THREE.RingGeometry(crownRadius * 0.88, brimRadius, radialSegs, brimRings);
  brimGeo.rotateX(-Math.PI / 2);

  // Give brim thickness by extruding top + bottom shell via CylinderGeometry with radial subdivision
  // Better: build a solid Lathe-like thick disc using high-res CylinderGeometry or Torus-rimmed disc.
  // Actually CylinderGeometry(r, r, h, radialSegs, heightSegs) lacks radial rings on caps, so let's
  // build a clean 2-sided solid thick brim mesh with radial rings + rolled edge!
  const thickBrimVerts: number[] = [];
  const thickBrimUvs: number[] = [];
  const thickBrimIdx: number[] = [];
  const profileSteps = 14; // radial profile from inner base -> outer top -> rolled rim -> outer bottom -> inner bottom

  // Profile loop in (t in [0..1] radial fraction, yOffset thickness)
  const loopProfile: [number, number][] = [];
  const topSteps = 6;
  for (let s = 0; s <= topSteps; s++) {
    const t = s / topSteps;
    const edgeRound = s === topSteps ? 0.0 : Math.sqrt(1 - Math.pow(Math.max(0, (t - 0.85) / 0.15), 2));
    loopProfile.push([t, 0.011 * (0.45 + 0.55 * edgeRound)]);
  }
  // Rolled edge tip
  loopProfile.push([1.012, 0.0]);
  for (let s = topSteps; s >= 0; s--) {
    const t = s / topSteps;
    const edgeRound = s === topSteps ? 0.0 : Math.sqrt(1 - Math.pow(Math.max(0, (t - 0.85) / 0.15), 2));
    loopProfile.push([t, -0.011 * (0.45 + 0.55 * edgeRound)]);
  }
  const pLen = loopProfile.length;

  for (let a = 0; a <= radialSegs; a++) {
    const theta = (a / radialSegs) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    for (let p = 0; p < pLen; p++) {
      const [t, dy] = loopProfile[p];
      const rBase = THREE.MathUtils.lerp(crownRadius * 0.86, brimRadius, t);
      // Slight front-to-back oval elongation
      const x = cos * rBase * 0.96;
      const z = sin * rBase * 1.08;
      // Classic cattleman side-curl up & front/back brim dip
      const normX = Math.abs(x) / brimRadius;
      const normZ = Math.abs(z) / (brimRadius * 1.08);
      const sideCurl = Math.pow(t, 1.7) * Math.pow(normX, 1.8) * 0.092;
      const frontDip = -Math.pow(t, 1.5) * Math.pow(normZ, 2.0) * 0.044;
      const y = sideCurl + frontDip + dy;

      thickBrimVerts.push(x, y, z);
      thickBrimUvs.push(a / radialSegs, p / (pLen - 1));
    }
  }

  for (let a = 0; a < radialSegs; a++) {
    for (let p = 0; p < pLen - 1; p++) {
      const i0 = a * pLen + p;
      const i1 = (a + 1) * pLen + p;
      const i2 = (a + 1) * pLen + (p + 1);
      const i3 = a * pLen + (p + 1);
      thickBrimIdx.push(i0, i1, i2, i0, i2, i3);
    }
  }
  const solidBrim = new THREE.BufferGeometry();
  solidBrim.setAttribute('position', new THREE.Float32BufferAttribute(thickBrimVerts, 3));
  solidBrim.setAttribute('uv', new THREE.Float32BufferAttribute(thickBrimUvs, 2));
  solidBrim.setIndex(thickBrimIdx);
  solidBrim.computeVertexNormals();
  brimGeo.dispose();

  // 2. Sculpted Cattleman Crown with center crease + side pinch dents
  const crownGeo = new THREE.SphereGeometry(1, radialSegs, 22, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const cPos = crownGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i++) {
    const ux = cPos.getX(i);
    const uy = cPos.getY(i);
    const uz = cPos.getZ(i);

    // Taper smoothly from crown base to top dome
    const hNorm = THREE.MathUtils.clamp((uy + 0.18) / 1.18, 0, 1);
    const taper = THREE.MathUtils.lerp(1.02, 0.78, Math.pow(hNorm, 0.85));
    let x = ux * crownRadius * 0.94 * taper;
    let z = uz * crownRadius * 1.12 * taper;
    let y = hNorm * crownHeight;

    // Top center cattleman crease running front-to-back along Z
    if (hNorm > 0.65) {
      const topBlend = THREE.MathUtils.smoothstep(hNorm, 0.65, 1.0);
      const centerLine = Math.exp(-Math.pow(ux / 0.36, 2));
      y -= topBlend * centerLine * crownHeight * 0.24;
    }

    // Classic front left/right pinch dents (toward -Z face direction)
    if (uz < -0.1 && hNorm > 0.32 && hNorm < 0.92) {
      const pinchH = Math.sin(((hNorm - 0.32) / 0.6) * Math.PI);
      const pinchZ = THREE.MathUtils.smoothstep(-uz, 0.1, 0.72);
      const sideBand = Math.exp(-Math.pow((Math.abs(ux) - 0.52) / 0.28, 2));
      const dent = pinchH * pinchZ * sideBand * 0.024;
      x -= Math.sign(x) * dent;
    }

    cPos.setXYZ(i, x, y, z);
  }
  crownGeo.computeVertexNormals();

  // 3. Smooth contoured leather/ribbon hatband
  const bandGeo = new THREE.TorusGeometry(crownRadius * 0.97, 0.017, 14, radialSegs);
  bandGeo.rotateX(Math.PI / 2);
  bandGeo.scale(0.95, 1.1, 1.13);
  bandGeo.translate(0, 0.026, 0);

  // Unused local variable suppression
  void profileSteps;

  return { brimGeo: solidBrim, crownGeo, bandGeo };
}

/**
 * Anatomically sculpted human head with brow ridge, eye sockets, cheekbones,
 * tapered jaw/chin, and smooth normals. Faces -Z!
 */
export function createSculptedHumanHead(radius = 0.138, segs = 36): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, segs, Math.round(segs * 0.78));
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / radius;
    const ny = y / radius;
    const nz = z / radius;

    // Base oval cranium proportion
    x *= 0.87;
    y *= 1.09;
    z *= 0.96;

    // Slightly wider cranium at temples/back, tapered strong jawline below
    if (ny < 0.0) {
      const jawT = THREE.MathUtils.clamp(-ny, 0, 1);
      x *= 1.0 - jawT * 0.26;
      // Forward chin projection along -Z
      if (nz < -0.2) {
        const chin = Math.exp(-Math.pow(nx / 0.42, 2)) * Math.exp(-Math.pow((ny + 0.72) / 0.28, 2));
        z -= chin * radius * 0.14;
      }
    }

    // Brow ridge & subtle eye socket hollows on front face (-Z)
    if (nz < -0.25) {
      const frontMask = THREE.MathUtils.smoothstep(-nz, 0.25, 0.85);
      // Brow ridge
      const brow = Math.exp(-Math.pow((ny - 0.22) / 0.13, 2)) * Math.exp(-Math.pow(nx / 0.7, 2));
      z -= brow * frontMask * radius * 0.085;

      // Eye socket hollows
      const eyeSocket =
        Math.exp(-Math.pow((Math.abs(nx) - 0.34) / 0.19, 2)) *
        Math.exp(-Math.pow((ny - 0.06) / 0.14, 2));
      z += eyeSocket * frontMask * radius * 0.095;

      // Sculpted cheekbones
      const cheek =
        Math.exp(-Math.pow((Math.abs(nx) - 0.56) / 0.24, 2)) *
        Math.exp(-Math.pow((ny + 0.12) / 0.22, 2));
      x += Math.sign(x) * cheek * frontMask * radius * 0.06;
      z -= cheek * frontMask * radius * 0.045;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Anatomically sculpted human torso (broad chest, contoured waist, subtle back curve).
 * Faces -Z!
 */
export function createSculptedTorso(
  shoulderR = 0.23,
  waistR = 0.168,
  hipR = 0.188,
  height = 0.6,
  radialSegs = 36
): THREE.BufferGeometry {
  const geo = createLatheProfile(
    [
      [hipR * 0.92, 0.0],
      [hipR, height * 0.1],
      [waistR, height * 0.36],
      [THREE.MathUtils.lerp(waistR, shoulderR, 0.55), height * 0.64],
      [shoulderR, height * 0.86],
      [shoulderR * 0.78, height * 0.96],
      [shoulderR * 0.44, height],
    ],
    radialSegs
  );
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const hNorm = y / height;

    // Natural front-to-back anatomical flattening
    x *= 1.14;
    z *= 0.72;

    // Pectoral chest fullness on front (-Z) & slight lumbar S-curve on back (+Z)
    if (z < 0 && hNorm > 0.45 && hNorm < 0.88) {
      const pec = Math.sin(((hNorm - 0.45) / 0.43) * Math.PI);
      z -= pec * 0.024;
    }
    if (z > 0 && hNorm > 0.2 && hNorm < 0.6) {
      const lumbar = Math.sin(((hNorm - 0.2) / 0.4) * Math.PI);
      z -= lumbar * 0.018;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted Western riding boot shaft + contoured vamp/toe box + stacked heel.
 */
export function createSculptedWesternBoot(radialSegs = 28): {
  shaftGeo: THREE.BufferGeometry;
  footGeo: THREE.BufferGeometry;
  heelGeo: THREE.BufferGeometry;
} {
  const shaftGeo = createLatheProfile(
    [
      [0.062, 0.0],
      [0.058, 0.07],
      [0.064, 0.16],
      [0.072, 0.27],
      [0.078, 0.35],
      [0.074, 0.365],
    ],
    radialSegs
  );
  // Subtle cowboy V-scallop at top edge of boot shaft
  const sPos = shaftGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i);
    const y = sPos.getY(i);
    const z = sPos.getZ(i);
    if (y > 0.28) {
      const topT = (y - 0.28) / 0.085;
      const sideDip = Math.abs(x) / 0.078;
      sPos.setY(i, y - topT * sideDip * 0.028);
    }
    sPos.setZ(i, z * 1.08);
  }
  shaftGeo.computeVertexNormals();

  // Contoured toe box facing -Z
  const footGeo = new THREE.SphereGeometry(0.064, radialSegs, 18);
  const fPos = footGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < fPos.count; i++) {
    let x = fPos.getX(i);
    let y = fPos.getY(i);
    let z = fPos.getZ(i);
    // Elongate forward along -Z and flatten sole
    if (z < 0) {
      z *= 2.55;
      const toeT = THREE.MathUtils.clamp(-z / 0.165, 0, 1);
      x *= 1.0 - toeT * 0.34;
      y *= 1.0 - toeT * 0.38;
    } else {
      z *= 1.35;
    }
    if (y < 0) y *= 0.42;
    else y *= 0.78;
    fPos.setXYZ(i, x * 0.94, y, z);
  }
  footGeo.computeVertexNormals();

  // Angled stacked cowboy riding heel
  const heelGeo = createLatheProfile(
    [
      [0.044, 0.0],
      [0.048, 0.022],
      [0.054, 0.048],
    ],
    20
  );

  return { shaftGeo, footGeo, heelGeo };
}

/**
 * Subdivided organic flowing duster coat tail with soft cloth ripples.
 */
export function createFlowingCoatTail(width = 0.26, height = 0.58): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 12, 18);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // Top is +height/2, bottom hem is -height/2
    const downT = THREE.MathUtils.clamp((height * 0.5 - y) / height, 0, 1);
    const flare = 1.0 + downT * 0.24;
    const rippleZ =
      Math.sin((x / width) * Math.PI * 3.0) * 0.022 * downT +
      Math.pow(downT, 1.6) * 0.055;
    pos.setXYZ(i, x * flare, y, rippleZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Ultra-high-poly fluted 6-chamber revolver cylinder with semicircular side flutes!
 */
export function createFlutedCylinder(radius = 0.037, length = 0.098, chambers = 6): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(radius, radius, length, 54, 14);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > radius * 0.5) {
      const theta = Math.atan2(z, x);
      const yNorm = y / (length * 0.5); // -1 to 1
      // Semicircular flute grooves along middle 72% of cylinder length
      if (Math.abs(yNorm) < 0.78) {
        const fluteLenMask = Math.cos((yNorm / 0.78) * Math.PI * 0.5);
        const fluteWave = Math.max(0, Math.cos(theta * chambers));
        const depth = Math.pow(fluteWave, 2.2) * fluteLenMask * radius * 0.19;
        const scale = (r - depth) / r;
        x *= scale;
        z *= scale;
      }
      // Subtle front chamfer
      if (yNorm > 0.82) {
        const cham = (yNorm - 0.82) / 0.18;
        x *= 1 - cham * 0.08;
        z *= 1 - cham * 0.08;
      }
      pos.setXYZ(i, x, y, z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smoothly welds/averages vertex normals across the wrap-around seam (iv = 0 and iv = vSegs)
 * on any parametric (uSegs+1) x (vSegs+1) lofted BufferGeometry so lighting has ZERO seam creases!
 */
function weldSeamNormals(geo: THREE.BufferGeometry, uSegs: number, vSegs: number) {
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const stride = vSegs + 1;
  for (let iu = 0; iu <= uSegs; iu++) {
    const i0 = iu * stride;
    const i1 = iu * stride + vSegs;
    let nx = norm.getX(i0) + norm.getX(i1);
    let ny = norm.getY(i0) + norm.getY(i1);
    let nz = norm.getZ(i0) + norm.getZ(i1);
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-6) {
      nx /= len;
      ny /= len;
      nz /= len;
      norm.setXYZ(i0, nx, ny, nz);
      norm.setXYZ(i1, nx, ny, nz);
    }
  }
  norm.needsUpdate = true;
}

/**
 * Sculpted continuous ultra-high-poly Mustang torso/barrel (96 x 64 mesh, ~12,288 tris)
 * blending broad rounded pectoral chest, sloping shoulders, prominent withers, smooth round back,
 * subtle ribcage, athletic flank tuck, and a true circular/ellipsoidal rounded equine croup & hindquarters!
 * Horse faces -Z.
 */
export function createSculptedEquineBarrel(): THREE.BufferGeometry {
  const uSegs = 96; // lengthwise along Z from chest (-1.10) to rounded buttocks (+1.04)
  const vSegs = 64; // around circumference
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= uSegs; iu++) {
    const u = iu / uSegs; // 0 = front chest dome (-Z), 1 = rear rounded buttocks (+Z)

    // True C1-continuous ellipsoidal end-domes (front chest u in [0, 0.16], rear round croup u in [0.72, 1.0])
    // Gives a genuinely round real-horse rear silhouette instead of a tapered point!
    let z: number;
    let env: number;
    if (u < 0.16) {
      const s = 1.0 - u / 0.16; // 1 at chest tip -> 0 at shoulder front
      const ang = s * Math.PI * 0.5;
      z = -0.78 - 0.32 * Math.sin(ang);
      env = Math.max(0.001, Math.cos(ang));
    } else if (u <= 0.72) {
      const midT = (u - 0.16) / 0.56;
      z = THREE.MathUtils.lerp(-0.78, 0.6, midT);
      env = 1.0;
    } else {
      const s = (u - 0.72) / 0.28; // 0 at point of hip -> 1 at rear buttock dome
      const ang = s * Math.PI * 0.5;
      z = 0.6 + 0.44 * Math.sin(ang);
      env = Math.max(0.001, Math.cos(ang));
    }

    // Width (X) profile: broad muscular shoulders u~0.20, full sprung ribcage u~0.44,
    // gentle athletic flank u~0.64, full rounded muscular hindquarters u~0.78
    const widthProfile =
      0.365 +
      0.08 * Math.exp(-Math.pow((u - 0.2) / 0.14, 2)) +
      0.036 * Math.exp(-Math.pow((u - 0.44) / 0.16, 2)) -
      0.024 * Math.exp(-Math.pow((u - 0.63) / 0.11, 2)) +
      0.044 * Math.exp(-Math.pow((u - 0.78) / 0.18, 2));

    // Dorsal topline (Y top): muscular withers u~0.21, smooth gentle saddle dip u~0.46,
    // full smoothly rounded equine croup u~0.72 curving gracefully around the rear dome!
    const topY =
      0.37 +
      0.175 * Math.exp(-Math.pow((u - 0.2) / 0.11, 2)) -
      0.055 * Math.exp(-Math.pow((u - 0.46) / 0.15, 2)) +
      0.068 * Math.exp(-Math.pow((u - 0.73) / 0.18, 2));

    // Ventral underline (Y bottom): deep sternum/brisket u~0.25, full barrel belly u~0.46,
    // smooth athletic flank tuck u~0.66, keeping lower hindquarters full so rear dome curves smoothly into hind legs
    const botY =
      -0.39 -
      0.065 * Math.exp(-Math.pow((u - 0.25) / 0.16, 2)) +
      0.085 * Math.exp(-Math.pow((u - 0.65) / 0.14, 2));

    const centerY = (topY + botY) * 0.5;
    const halfH = Math.max(0.02, (topY - botY) * 0.5);

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      // Place UV seam along ventral belly midline (-pi/2) instead of visible flank!
      const theta = -Math.PI * 0.5 + v * Math.PI * 2;
      const cos = Math.cos(theta); // X direction (+1 = right, -1 = left)
      const sin = Math.sin(theta); // Y direction (+1 = spine, -1 = belly)

      // Smoothly rounded equine back & croup cross-section (narrower crest only at the withers u~0.21,
      // broad & naturally rounded across the back, loins, and croup!)
      const withersCrest = Math.exp(-Math.pow((u - 0.21) / 0.12, 2));
      const spinePinch = sin > 0 ? 1.0 - (0.045 + 0.13 * withersCrest) * Math.pow(sin, 1.9) : 1.0;

      // Sculpted sloping shoulder blade (scapula) & upper arm fullness along sides u~0.14..0.30
      const scapulaBulge =
        Math.exp(-Math.pow((u - 0.21) / 0.1, 2)) *
        Math.exp(-Math.pow((sin - 0.05) / 0.52, 2)) *
        Math.pow(Math.abs(cos), 1.4) *
        0.038;

      // Subtle lateral hollow of the flank (just ahead of hip)
      const flankHollow =
        -0.018 *
        Math.exp(-Math.pow((u - 0.63) / 0.075, 2)) *
        Math.exp(-Math.pow((sin - 0.12) / 0.42, 2)) *
        Math.pow(Math.abs(cos), 1.6);

      // Sculpted muscular upper thigh/stifle fullness feeding smoothly into hind legs
      const hipStifleBulge =
        0.032 *
        Math.exp(-Math.pow((u - 0.77) / 0.12, 2)) *
        Math.exp(-Math.pow((sin + 0.26) / 0.56, 2)) *
        Math.pow(Math.abs(cos), 1.25);

      // Pectoral chest cleft at front breastbone (between left/right chest muscles)
      const pecCleavage =
        u < 0.22 && sin < 0.22
          ? -0.024 * Math.exp(-Math.pow(cos / 0.24, 2)) * Math.pow(1 - u / 0.22, 1.2)
          : 0;

      // Very gentle dorsal contour along loins/croup (keeping the back lush and rounded)
      const dorsalGroove =
        u > 0.36 && u < 0.85 && sin > 0.82
          ? -0.006 * Math.exp(-Math.pow(cos / 0.24, 2)) * Math.sin(((u - 0.36) / 0.49) * Math.PI)
          : 0;

      const x = (cos * widthProfile * spinePinch + Math.sign(cos) * (scapulaBulge + flankHollow + hipStifleBulge)) * env;
      const y = centerY + (sin * halfH + pecCleavage + dorsalGroove) * env;

      verts.push(x, y, z);
      uvs.push(u * 2.5, v * 2.0);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * (vSegs + 1) + iv;
      const b = (iu + 1) * (vSegs + 1) + iv;
      const c = (iu + 1) * (vSegs + 1) + (iv + 1);
      const d = iu * (vSegs + 1) + (iv + 1);
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldSeamNormals(geo, uSegs, vSegs);
  return geo;
}

/**
 * Ultra-high-poly arched Mustang neck (56 x 48 = 5,376 tris) lofted along a graceful
 * anatomical spline with flared chest/withers blend, nuchal crest, jugular grooves,
 * trachea underline, and refined throatlatch.
 */
export function createSculptedEquineNeck(): THREE.BufferGeometry {
  const uSegs = 56;
  const vSegs = 48;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Spine curve from deep inside chest/withers (0, -0.04, 0.14) arching gracefully FORWARD (-Z) to poll (0, 0.78, -0.47)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.05, 0.15),
    new THREE.Vector3(0, 0.14, -0.02),
    new THREE.Vector3(0, 0.4, -0.18),
    new THREE.Vector3(0, 0.64, -0.35),
    new THREE.Vector3(0, 0.78, -0.48),
  ]);

  const pt = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const right = new THREE.Vector3(1, 0, 0);
  const normal = new THREE.Vector3();

  for (let iu = 0; iu <= uSegs; iu++) {
    const t = iu / uSegs;
    curve.getPoint(t, pt);
    curve.getTangent(t, tang).normalize();
    normal.crossVectors(right, tang).normalize(); // right-handed dorsal normal (up-backward)

    // Smooth flared base blending into shoulder/chest, tapering cleanly to refined throatlatch
    const baseFlare = Math.exp(-Math.pow(t / 0.22, 2)) * 0.055;
    const rx = THREE.MathUtils.lerp(0.285, 0.128, Math.pow(t, 0.78)) + baseFlare * 0.75;
    const ry = THREE.MathUtils.lerp(0.39, 0.168, Math.pow(t, 0.82)) + baseFlare;
    // Muscular stallion/mustang arched nuchal crest on dorsal side
    const crestBulge = Math.sin(t * Math.PI) * 0.068;

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const theta = v * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      // Narrower dorsal nuchal crest, clean windpipe ridge below
      const crestNarrow = sin > 0 ? 1.0 - 0.28 * Math.pow(sin, 1.75) : 1.0;

      // Subtle anatomical jugular groove running along the lower sides of the neck
      const jugularGroove =
        Math.sin(t * Math.PI) *
        Math.exp(-Math.pow((sin + 0.34) / 0.22, 2)) *
        Math.pow(Math.abs(cos), 1.6) *
        -0.018;

      // Defined trachea / windpipe column along the ventral midline
      const tracheaRidge =
        sin < -0.55
          ? Math.sin(t * Math.PI) * Math.exp(-Math.pow(cos / 0.32, 2)) * -0.015
          : 0;

      // Refined hollow right at the throatlatch (t ~ 0.90)
      const throatHollow =
        sin < -0.25 && t > 0.72
          ? Math.exp(-Math.pow((t - 0.9) / 0.11, 2)) * Math.abs(sin) * 0.024
          : 0;

      const localX = cos * (rx * crestNarrow + jugularGroove);
      const localN = sin * ry + (sin > 0 ? sin * crestBulge : tracheaRidge + throatHollow);

      verts.push(
        pt.x + right.x * localX + normal.x * localN,
        pt.y + right.y * localX + normal.y * localN,
        pt.z + right.z * localX + normal.z * localN
      );
      uvs.push(t * 1.4, v * 1.5);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * (vSegs + 1) + iv;
      const b = (iu + 1) * (vSegs + 1) + iv;
      const c = (iu + 1) * (vSegs + 1) + (iv + 1);
      const d = iu * (vSegs + 1) + (iv + 1);
      // Outward-facing CCW winding (right x tang = dorsal normal -> ab x ad points outward!)
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldSeamNormals(geo, uSegs, vSegs);
  return geo;
}

/**
 * Ultra-high-poly anatomically sculpted Mustang head (64 x 52 = 6,656 tris):
 * poll, broad forehead, supraorbital brow ridges, recessed orbital eye sockets,
 * rounded masseter cheek jowls, tapered slightly dished nasal bridge, flared fleshy
 * nostril wings, soft upper lip, mouth cleft, and rounded chin!
 * Oriented forward & slightly downward along -Z.
 */
export function createSculptedEquineHead(): THREE.BufferGeometry {
  const uSegs = 64;
  const vSegs = 52;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Spine from back of poll (0, 0.085, 0.11) sloping forward-down along -Z to velvety muzzle tip (0, -0.225, -0.56)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.085, 0.11),
    new THREE.Vector3(0, 0.045, -0.05),
    new THREE.Vector3(0, -0.025, -0.21),
    new THREE.Vector3(0, -0.125, -0.39),
    new THREE.Vector3(0, -0.225, -0.56),
  ]);

  const pt = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const right = new THREE.Vector3(1, 0, 0);
  const normal = new THREE.Vector3();

  for (let iu = 0; iu <= uSegs; iu++) {
    const t = iu / uSegs;
    curve.getPoint(t, pt);
    curve.getTangent(t, tang).normalize();
    normal.crossVectors(right, tang).normalize(); // right-handed dorsal normal (forehead / nasal bridge)

    const env = iu === 0 || iu === uSegs ? 0.001 : Math.pow(Math.sin(Math.PI * t), 0.38);

    // Broad cranium/forehead & cheek jowls at t~0.26, refined slender bridge at t~0.64, soft flared muzzle at t~0.90
    const rx =
      (0.162 * Math.exp(-Math.pow((t - 0.24) / 0.25, 2)) +
        0.078 * Math.exp(-Math.pow((t - 0.62) / 0.28, 2)) +
        0.098 * Math.exp(-Math.pow((t - 0.91) / 0.15, 2))) *
      env;
    const ry =
      (0.195 * Math.exp(-Math.pow((t - 0.26) / 0.24, 2)) +
        0.104 * Math.exp(-Math.pow((t - 0.62) / 0.28, 2)) +
        0.095 * Math.exp(-Math.pow((t - 0.9) / 0.16, 2))) *
      env;

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const theta = v * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      // Broad flat equine forehead plane (t~0.20..0.44) & subtle refined Mustang nasal dish (t~0.58..0.78)
      const foreheadFlat =
        sin > 0.45 && t > 0.16 && t < 0.48
          ? -0.014 * Math.sin(((t - 0.16) / 0.32) * Math.PI) * Math.pow(sin, 2)
          : 0;
      const nasalDish =
        sin > 0.35 && t > 0.5 && t < 0.82
          ? -0.012 * Math.sin(((t - 0.5) / 0.32) * Math.PI) * Math.pow(sin, 2)
          : 0;

      // Sculpted supraorbital brow ridges & orbital eye sockets around t~0.34, upper-lateral sides
      const eyeSocket =
        -0.022 *
        Math.exp(-Math.pow((t - 0.35) / 0.065, 2)) *
        Math.exp(-Math.pow((Math.abs(cos) - 0.88) / 0.22, 2)) *
        Math.exp(-Math.pow((sin - 0.26) / 0.24, 2));
      const browRidge =
        0.018 *
        Math.exp(-Math.pow((t - 0.34) / 0.075, 2)) *
        Math.exp(-Math.pow((Math.abs(cos) - 0.72) / 0.24, 2)) *
        Math.exp(-Math.pow((sin - 0.64) / 0.22, 2));

      // Prominent rounded cheek jowls (masseter muscles) at t~0.14..0.42 on lower sides
      const jowlDrop =
        sin < -0.1 && t > 0.1 && t < 0.46
          ? Math.sin(((t - 0.1) / 0.36) * Math.PI) * Math.pow(Math.abs(sin), 1.15) * 0.064
          : 0;
      const jowlWidth =
        sin < 0.05 && t > 0.12 && t < 0.44
          ? Math.sin(((t - 0.12) / 0.32) * Math.PI) * Math.exp(-Math.pow((sin + 0.35) / 0.35, 2)) * 0.024
          : 0;
      // Clean intermandibular hollow between left/right jawbones underneath
      const jawChannel =
        sin < -0.7 && t > 0.18 && t < 0.68
          ? Math.sin(((t - 0.18) / 0.5) * Math.PI) * Math.exp(-Math.pow(cos / 0.34, 2)) * 0.022
          : 0;

      // Facial crest ridge running forward along cheek toward muzzle (distinctive equine anatomy!)
      const facialCrest =
        0.012 *
        Math.exp(-Math.pow((t - 0.54) / 0.15, 2)) *
        Math.exp(-Math.pow((sin - 0.05) / 0.2, 2)) *
        Math.pow(Math.abs(cos), 1.8);

      // Flared fleshy nostril wings at muzzle sides (t~0.81..0.95)
      const nostrilWing =
        0.024 *
        Math.exp(-Math.pow((t - 0.87) / 0.065, 2)) *
        Math.exp(-Math.pow((Math.abs(cos) - 0.85) / 0.28, 2)) *
        Math.exp(-Math.pow((sin - 0.08) / 0.36, 2));

      // Subtle mouth cleft separating upper lip & rounded chin (t~0.86..0.97, ventral side)
      const mouthCleft =
        sin < -0.25 && t > 0.84 && t < 0.98
          ? Math.exp(-Math.pow((sin + 0.52) / 0.12, 2)) * Math.sin(((t - 0.84) / 0.14) * Math.PI) * 0.016
          : 0;

      const localX = cos * (rx + jowlWidth + facialCrest + nostrilWing + eyeSocket + browRidge * 0.6);
      const localN = sin * ry - jowlDrop + jawChannel + foreheadFlat + nasalDish + browRidge + mouthCleft;

      verts.push(
        pt.x + right.x * localX + normal.x * localN,
        pt.y + right.y * localX + normal.y * localN,
        pt.z + right.z * localX + normal.z * localN
      );
      uvs.push(t * 1.4, v * 1.2);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * (vSegs + 1) + iv;
      const b = (iu + 1) * (vSegs + 1) + iv;
      const c = (iu + 1) * (vSegs + 1) + (iv + 1);
      const d = iu * (vSegs + 1) + (iv + 1);
      // Outward-facing CCW winding
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldSeamNormals(geo, uSegs, vSegs);
  return geo;
}

/**
 * High-poly cupped tulip-shaped equine ear with concave front pinna scoop
 * and delicately curved tip (28 x 28 mesh). Front ear opening faces -Z!
 */
export function createSculptedEquineEar(): THREE.BufferGeometry {
  const uSegs = 28;
  const vSegs = 28;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Slightly arched vertical spine curving subtly inward near tip
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.0, 0.0),
    new THREE.Vector3(0, 0.08, -0.008),
    new THREE.Vector3(0, 0.165, -0.016),
    new THREE.Vector3(0, 0.235, -0.006),
  ]);

  const pt = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const right = new THREE.Vector3(1, 0, 0);
  const normal = new THREE.Vector3();

  for (let iu = 0; iu <= uSegs; iu++) {
    const t = iu / uSegs;
    curve.getPoint(t, pt);
    curve.getTangent(t, tang).normalize();
    normal.crossVectors(right, tang).normalize(); // points toward +Z (back of ear)

    const env = iu === uSegs ? 0.001 : Math.pow(Math.sin(Math.PI * (0.12 + t * 0.88)), 0.7);
    const rx = (0.046 * Math.sin(Math.PI * (0.2 + t * 0.78)) + 0.01 * (1 - t)) * env;
    const rz = (0.032 * Math.sin(Math.PI * (0.2 + t * 0.78)) + 0.008 * (1 - t)) * env;

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const theta = v * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta); // -1 = front (-Z) ear opening, +1 = back (+Z) ear shell

      // Concave front pinna scoop so the ear looks genuinely hollowed in front!
      const pinnaScoop =
        sin < 0 && t > 0.14 && t < 0.88
          ? Math.sin(((t - 0.14) / 0.74) * Math.PI) * Math.pow(-sin, 1.4) * Math.exp(-Math.pow(cos / 0.72, 2)) * 0.022
          : 0;

      const localX = cos * rx;
      const localN = sin * rz + pinnaScoop;

      verts.push(
        pt.x + right.x * localX + normal.x * localN,
        pt.y + right.y * localX + normal.y * localN,
        pt.z + right.z * localX + normal.z * localN
      );
      uvs.push(t, v);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * (vSegs + 1) + iv;
      const b = (iu + 1) * (vSegs + 1) + iv;
      const c = (iu + 1) * (vSegs + 1) + (iv + 1);
      const d = iu * (vSegs + 1) + (iv + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldSeamNormals(geo, uSegs, vSegs);
  return geo;
}

/**
 * High-poly anatomically sculpted equine upper leg (40 x 36 = 2,880 tris each).
 * - Front leg: muscular upper arm, sculpted elbow notch, tapered forearm, and defined carpus (knee)
 * - Hind leg: broad sculpted stifle & gaskin (second thigh), taut Achilles tendon profile,
 *   and unmistakable angled equine point-of-hock (calcaneus) silhouette!
 * Spans from deep inside hip/stifle origin (y = +0.20) down to knee/hock pivot (y = -0.58).
 */
export function createSculptedEquineUpperLeg(isBack: boolean): THREE.BufferGeometry {
  const uSegs = 40;
  const vSegs = 36;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Spine from deep inside hip/stifle down to knee/hock at (0, -0.58, 0)
  // Note: for hind legs, the spine starts high inside the rounded croup so there is zero notch/gap!
  const curve = isBack
    ? new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.22, 0.02),
        new THREE.Vector3(0, 0.04, -0.02),
        new THREE.Vector3(0, -0.14, -0.05),
        new THREE.Vector3(0, -0.34, 0.015),
        new THREE.Vector3(0, -0.49, 0.045),
        new THREE.Vector3(0, -0.59, 0.0),
      ])
    : new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.16, 0.0),
        new THREE.Vector3(0, -0.08, 0.016),
        new THREE.Vector3(0, -0.34, 0.004),
        new THREE.Vector3(0, -0.59, 0.0),
      ]);

  const pt = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const right = new THREE.Vector3(1, 0, 0);
  const normal = new THREE.Vector3(); // cross(right, down-tang) points FORWARD (-Z)!

  for (let iu = 0; iu <= uSegs; iu++) {
    const t = iu / uSegs;
    curve.getPoint(t, pt);
    curve.getTangent(t, tang).normalize();
    normal.crossVectors(right, tang).normalize(); // +normal = front (-Z), -normal = back (+Z)

    const cap = iu === 0 || iu === uSegs ? 0.72 : 1.0;

    let rx: number;
    let rzFront: number;
    let rzBack: number;

    if (isBack) {
      // Hind leg: broad athletic upper thigh/stifle blending seamlessly into croup -> sculpted gaskin -> sleek hock
      rx =
        (0.132 * (1 - t) + 0.062 * t + 0.036 * Math.exp(-Math.pow((t - 0.18) / 0.22, 2))) * cap;
      rzFront =
        (0.168 * Math.pow(1 - t, 0.88) + 0.064 * t + 0.035 * Math.exp(-Math.pow((t - 0.2) / 0.18, 2))) * cap;
      // Posterior profile includes smooth thigh sweep, subtle hollow ahead of Achilles tendon, and defined point of hock!
      rzBack =
        (0.195 * Math.pow(1 - t, 1.05) +
          0.068 * t +
          0.038 * Math.exp(-Math.pow((t - 0.86) / 0.085, 2)) - // Point of hock (calcaneus)!
          0.018 * Math.exp(-Math.pow((t - 0.65) / 0.1, 2))) * // Taut Achilles tendon hollow
        cap;
    } else {
      // Front leg: muscular upper arm / elbow -> tapered athletic forearm -> flat-fronted knee
      rx =
        (0.118 * (1 - t) + 0.064 * t + 0.026 * Math.exp(-Math.pow((t - 0.2) / 0.2, 2))) * cap;
      rzFront =
        (0.138 * Math.pow(1 - t, 0.85) + 0.068 * t + 0.018 * Math.exp(-Math.pow((t - 0.96) / 0.08, 2))) * cap;
      rzBack =
        (0.152 * Math.pow(1 - t, 1.02) +
          0.066 * t +
          0.028 * Math.exp(-Math.pow((t - 0.24) / 0.12, 2)) + // Sculpted elbow prominence
          0.022 * Math.exp(-Math.pow((t - 0.94) / 0.07, 2))) * // Pisiform bone behind knee
        cap;
    }

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const theta = v * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta); // +1 = front (-Z), -1 = back (+Z)

      // Distinct lateral tendon pinch right in front of the Achilles tendon on hind leg (t~0.62..0.88)
      const achillesPinch =
        isBack && sin < -0.15 && t > 0.56 && t < 0.92
          ? -0.022 *
            Math.sin(((t - 0.56) / 0.36) * Math.PI) *
            Math.exp(-Math.pow((sin + 0.42) / 0.28, 2)) *
            Math.pow(Math.abs(cos), 1.4)
          : 0;

      // Subtle muscular forearm groove on front leg
      const forearmGroove =
        !isBack && t > 0.25 && t < 0.78
          ? -0.008 *
            Math.sin(((t - 0.25) / 0.53) * Math.PI) *
            Math.exp(-Math.pow((sin + 0.15) / 0.3, 2)) *
            Math.pow(Math.abs(cos), 1.6)
          : 0;

      const localX = cos * Math.max(0.03, rx + achillesPinch + forearmGroove);
      const localN = sin >= 0 ? sin * rzFront : sin * rzBack;

      verts.push(
        pt.x + right.x * localX + normal.x * localN,
        pt.y + right.y * localX + normal.y * localN,
        pt.z + right.z * localX + normal.z * localN
      );
      uvs.push(t, v);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * (vSegs + 1) + iv;
      const b = (iu + 1) * (vSegs + 1) + iv;
      const c = (iu + 1) * (vSegs + 1) + (iv + 1);
      const d = iu * (vSegs + 1) + (iv + 1);
      // Outward-facing CCW winding
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldSeamNormals(geo, uSegs, vSegs);
  return geo;
}

/**
 * High-poly equine cannon bone with sculpted posterior flexor tendon ridge,
 * lateral tendon groove, top knee/hock flare, and lower fetlock transition (32 x 32 = 2,048 tris).
 * Spans y = +0.02 down to y = -0.53.
 */
export function createSculptedEquineCannon(): THREE.BufferGeometry {
  const uSegs = 32;
  const vSegs = 32;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.02, 0.0),
    new THREE.Vector3(0, -0.18, -0.004),
    new THREE.Vector3(0, -0.38, -0.004),
    new THREE.Vector3(0, -0.53, 0.006),
  ]);

  const pt = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const right = new THREE.Vector3(1, 0, 0);
  const normal = new THREE.Vector3();

  for (let iu = 0; iu <= uSegs; iu++) {
    const t = iu / uSegs;
    curve.getPoint(t, pt);
    curve.getTangent(t, tang).normalize();
    normal.crossVectors(right, tang).normalize(); // +normal = front (-Z), -normal = back (+Z)

    const topFlare = Math.exp(-Math.pow(t / 0.14, 2)) * 0.024;
    const botFlare = Math.exp(-Math.pow((1 - t) / 0.14, 2)) * 0.018;
    const rx = 0.041 + topFlare * 0.85 + botFlare * 0.9;
    const rzFront = 0.048 + topFlare + botFlare * 0.7;
    const rzBack = 0.056 + topFlare * 0.95 + botFlare * 1.15;

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const theta = v * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      // Lateral groove separating cannon bone (front) from deep flexor tendon (back)
      const tendonGroove =
        Math.sin(t * Math.PI) *
        Math.exp(-Math.pow((sin + 0.35) / 0.22, 2)) *
        Math.pow(Math.abs(cos), 1.5) *
        -0.011;

      const localX = cos * Math.max(0.024, rx + tendonGroove);
      const localN = sin >= 0 ? sin * rzFront : sin * rzBack;

      verts.push(
        pt.x + right.x * localX + normal.x * localN,
        pt.y + right.y * localX + normal.y * localN,
        pt.z + right.z * localX + normal.z * localN
      );
      uvs.push(t, v);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * (vSegs + 1) + iv;
      const b = (iu + 1) * (vSegs + 1) + iv;
      const c = (iu + 1) * (vSegs + 1) + (iv + 1);
      const d = iu * (vSegs + 1) + (iv + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldSeamNormals(geo, uSegs, vSegs);
  return geo;
}

/**
 * High-poly asymmetric equine keratin hoof with rounded coronary band,
 * natural 52-degree sloped front toe wall, steeper rear heel bulbs, and beveled sole (24 x 40).
 */
export function createSculptedEquineHoof(): THREE.BufferGeometry {
  const uSegs = 22;
  const vSegs = 40;
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Spine slopes slightly forward (-Z) from coronary band (+0.062) down to ground sole (-0.055)
  for (let iu = 0; iu <= uSegs; iu++) {
    const t = iu / uSegs; // 0 = coronary top (+0.062), 1 = ground rim (-0.055)
    const y = THREE.MathUtils.lerp(0.062, -0.055, t);
    const zShift = THREE.MathUtils.lerp(0.008, -0.022, t);
    const coronaryLip = Math.exp(-Math.pow((t - 0.14) / 0.12, 2)) * 0.006;

    const rx = THREE.MathUtils.lerp(0.056, 0.082, Math.pow(t, 0.85)) + coronaryLip;
    const rzFront = THREE.MathUtils.lerp(0.06, 0.096, Math.pow(t, 0.82)) + coronaryLip;
    const rzBack = THREE.MathUtils.lerp(0.052, 0.064, Math.pow(t, 0.9));

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const theta = v * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta); // +1 = front (-Z toe), -1 = back (+Z heels)

      // Subtle central heel cleft at back of hoof
      const heelCleft =
        sin < -0.55 ? Math.exp(-Math.pow(cos / 0.35, 2)) * (0.008 * (1 - t * 0.3)) : 0;

      const x = cos * rx;
      const z = zShift + (sin >= 0 ? -sin * rzFront : -sin * (rzBack - heelCleft));

      verts.push(x, y, z);
      uvs.push(t, v);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * (vSegs + 1) + iv;
      const b = (iu + 1) * (vSegs + 1) + iv;
      const c = (iu + 1) * (vSegs + 1) + (iv + 1);
      const d = iu * (vSegs + 1) + (iv + 1);
      // t goes downward (-Y), sin=+1 goes -Z: matches vertical downward loft -> (a, b, d, b, c, d) is outward!
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  weldSeamNormals(geo, uSegs, vSegs);
  return geo;
}

/**
 * Tapered, subtly ribbon-fluted organic horsehair lock lofted along a spline.
 * Smoothly tapers from full root down to a fine feathered tip (no blunt sausage ends!).
 */
export function createTaperedHairStrand(
  curve: THREE.CatmullRomCurve3,
  uSegs = 18,
  vSegs = 12,
  baseRadius = 0.032,
  tipRadius = 0.003,
  aspect = 0.62
): THREE.BufferGeometry {
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const ref = new THREE.Vector3();
  const right = new THREE.Vector3();
  const normal = new THREE.Vector3();

  for (let iu = 0; iu <= uSegs; iu++) {
    const t = iu / uSegs;
    curve.getPoint(t, pt);
    curve.getTangent(t, tang).normalize();

    // Pick stable non-collinear reference axis
    if (Math.abs(tang.x) < 0.88) ref.set(1, 0, 0);
    else ref.set(0, 0, 1);

    normal.crossVectors(ref, tang).normalize();
    right.crossVectors(tang, normal).normalize();
    // Now normal = cross(right, tang) (outward winding = (a, b, d, b, c, d))

    // Natural organic swell near upper-mid lock then silky taper to feathered tip
    const taper =
      t < 0.12
        ? THREE.MathUtils.lerp(baseRadius * 0.72, baseRadius, t / 0.12)
        : THREE.MathUtils.lerp(baseRadius, tipRadius, Math.pow((t - 0.12) / 0.88, 1.25));
    const r = iu === uSegs ? 0.0008 : taper;

    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      const theta = v * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      // Subtle fluted hair-strand ripples so specular light catches individual hair ridges
      const flute = 1.0 + Math.cos(theta * 3 + t * 2.5) * 0.12;
      const localX = cos * r * flute;
      const localN = sin * r * aspect * flute;

      verts.push(
        pt.x + right.x * localX + normal.x * localN,
        pt.y + right.y * localX + normal.y * localN,
        pt.z + right.z * localX + normal.z * localN
      );
      uvs.push(t, v);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    for (let iv = 0; iv < vSegs; iv++) {
      const a = iu * (vSegs + 1) + iv;
      const b = (iu + 1) * (vSegs + 1) + iv;
      const c = (iu + 1) * (vSegs + 1) + (iv + 1);
      const d = iu * (vSegs + 1) + (iv + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Museum-grade spoked wheel with smooth Torus rim, iron tire, turned hub & tapered spokes.
 */
export function buildHighPolySpokedWheel(
  radius: number,
  rimTube: number,
  spokeCount: number,
  rimMat: THREE.Material,
  tireMat: THREE.Material,
  hubMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, rimTube, 18, 42), rimMat);
  rim.castShadow = true;
  g.add(rim);

  const tire = new THREE.Mesh(new THREE.TorusGeometry(radius + rimTube * 0.72, rimTube * 0.44, 14, 42), tireMat);
  g.add(tire);

  const hub = new THREE.Mesh(
    createLatheProfile(
      [
        [radius * 0.14, -rimTube * 1.9],
        [radius * 0.19, -rimTube * 1.1],
        [radius * 0.21, 0],
        [radius * 0.19, rimTube * 1.1],
        [radius * 0.14, rimTube * 1.9],
      ],
      24
    ),
    hubMat
  );
  hub.rotation.x = Math.PI / 2;
  g.add(hub);

  const spokeLen = radius * 1.92;
  const spokeGeo = new THREE.CylinderGeometry(rimTube * 0.34, rimTube * 0.44, spokeLen, 12);
  const pairs = Math.max(4, Math.floor(spokeCount / 2));
  for (let s = 0; s < pairs; s++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.z = (s * Math.PI) / pairs;
    g.add(spoke);
  }
  return g;
}

/**
 * Multi-octave stratified high-poly sandstone rock / boulder.
 */
export function createSculptedBoulder(radius = 1.4, detail = 3, seed = 1.0): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    // 3-octave craggy sedimentary strata + jagged fractures
    const n1 = Math.sin(vx * 1.9 + seed) * Math.cos(vz * 2.1 - seed * 0.7) * 0.22;
    const n2 = Math.sin(vy * 5.8 + vx * 2.4) * 0.09; // horizontal strata ledges
    const n3 = Math.cos(vx * 5.3 - vz * 4.7 + vy * 3.1) * 0.055;
    const scale = 0.88 + n1 + n2 + n3;
    const flatTop = vy > radius * 0.45 ? 0.82 : 1.0;
    pos.setXYZ(i, vx * scale, vy * scale * 0.82 * flatTop, vz * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-poly wind-fluted stratified sandstone mesa butte with talus skirt.
 */
export function createFlutedMesaButte(
  topRadius: number,
  botRadius: number,
  height: number,
  seed = 1.0
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(topRadius, botRadius, height, 48, 22);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.5) {
      const ang = Math.atan2(z, x);
      const hNorm = (y + height * 0.5) / height; // 0 bottom -> 1 top
      // Flared talus apron at base + stepped horizontal sedimentary ledges + vertical canyon flutes
      const talusFlare = Math.pow(1 - hNorm, 3.0) * 0.34;
      const strataStep = Math.sin(hNorm * Math.PI * 10 + seed) * 0.045;
      const flutes =
        Math.sin(ang * 7 + seed) * 0.1 +
        Math.cos(ang * 13 - seed * 1.7) * 0.055 +
        Math.sin(ang * 21 + hNorm * 3.0) * 0.025;
      const mult = 1.0 + talusFlare + strataStep + flutes;
      x *= mult;
      z *= mult;
      pos.setXYZ(i, x, y, z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-poly vertically pleated Saguaro cactus stem & curved elbow arm.
 */
export function createRibbedCactusStem(radius = 0.25, height = 2.9, ribs = 14): THREE.BufferGeometry {
  const geo = new THREE.CapsuleGeometry(radius, height, 14, ribs * 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.03) {
      const ang = Math.atan2(z, x);
      const pleat = 1.0 + Math.cos(ang * ribs) * 0.11;
      pos.setXYZ(i, x * pleat, y, z * pleat);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

export function createCurvedCactusArm(radius = 0.165, side: -1 | 1 = 1, ribs = 12): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(side * 0.44, 0.04, 0),
    new THREE.Vector3(side * 0.56, 0.34, 0),
    new THREE.Vector3(side * 0.55, 1.15, 0),
  ]);
  const geo = new THREE.TubeGeometry(curve, 22, radius, ribs * 2, false);
  // Add domed rounded cap feel at the arm tip + vertical ribs
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const center = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ringIdx = Math.floor(i / (ribs * 2 + 1));
    const t = Math.min(1, ringIdx / 22);
    curve.getPoint(t, center);
    const dx = vx - center.x;
    const dy = vy - center.y;
    const dz = vz - center.z;
    const ang = Math.atan2(dz, dx);
    const tipPinch = t > 0.86 ? Math.cos(((t - 0.86) / 0.14) * Math.PI * 0.48) : 1.0;
    const pleat = (1.0 + Math.cos(ang * ribs) * 0.1) * tipPinch;
    pos.setXYZ(i, center.x + dx * pleat, center.y + dy * tipPinch, center.z + dz * pleat);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-poly flared-root organic Ponderosa pine trunk with root buttresses & slight natural sway.
 */
export function createFlaredPineTrunk(topR = 0.15, botR = 0.38, height = 5.2): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(topR, botR, height, 22, 12);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const hNorm = (y + height * 0.5) / height; // 0 base -> 1 top
    const ang = Math.atan2(z, x);

    // Flared buttress roots near base
    const rootMask = Math.pow(Math.max(0, 1 - hNorm * 3.4), 2.0);
    const rootFlare = 1.0 + rootMask * (0.45 + 0.32 * Math.sin(ang * 5));
    // Subtle natural bark flutes & organic bend
    const bark = 1.0 + Math.sin(ang * 9 + hNorm * 4) * 0.045;
    const swayX = Math.sin(hNorm * Math.PI) * 0.09;

    pos.setXYZ(i, x * rootFlare * bark + swayX, y, z * rootFlare * bark);
  }
  geo.computeVertexNormals();
  return geo;
}
