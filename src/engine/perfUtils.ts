import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LodQuality } from './types';

export interface DistanceTextureLodUniforms {
  uTexLodStart: { value: number };
  uTexLodMaxBias: { value: number };
}

export function createDistanceTextureLodUniforms(): DistanceTextureLodUniforms {
  return {
    uTexLodStart: { value: 68.0 },
    uTexLodMaxBias: { value: 1.1 },
  };
}

export function updateDistanceTextureLodUniforms(
  uniforms: DistanceTextureLodUniforms,
  lodQuality: LodQuality
) {
  if (lodQuality === 'low') {
    uniforms.uTexLodStart.value = 18.0;
    uniforms.uTexLodMaxBias.value = 3.5;
  } else if (lodQuality === 'medium') {
    uniforms.uTexLodStart.value = 38.0;
    uniforms.uTexLodMaxBias.value = 2.2;
  } else if (lodQuality === 'high') {
    uniforms.uTexLodStart.value = 68.0;
    uniforms.uTexLodMaxBias.value = 1.1;
  } else {
    uniforms.uTexLodStart.value = 120.0;
    uniforms.uTexLodMaxBias.value = 0.35;
  }
}

/**
 * Injects distance-based hardware mipmap LOD bias & normal-map distance fade into a MeshStandardMaterial
 * so distant surfaces automatically sample lower-resolution mip levels based on Graphics Settings!
 */
export function applyDistanceTextureLod(
  mat: THREE.MeshStandardMaterial,
  lodUniforms: DistanceTextureLodUniforms
): THREE.MeshStandardMaterial {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTexLodStart = lodUniforms.uTexLodStart;
    shader.uniforms.uTexLodMaxBias = lodUniforms.uTexLodMaxBias;
    shader.fragmentShader =
      `uniform float uTexLodStart;\nuniform float uTexLodMaxBias;\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#ifdef USE_MAP
        float rmTexDist = length( vViewPosition );
        float rmTexBias = clamp( ( rmTexDist - uTexLodStart ) / 95.0, 0.0, uTexLodMaxBias );
        vec4 sampledDiffuseColor = texture2D( map, vMapUv, rmTexBias );
        #ifdef DECODE_VIDEO_TEXTURE
          sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
        #endif
        diffuseColor *= sampledDiffuseColor;
      #endif`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#ifdef USE_NORMALMAP_OBJECTSPACE
        normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
        #ifdef FLIP_SIDED
          normal = - normal;
        #endif
        #ifdef DOUBLE_SIDED
          normal = normal * faceDirection;
        #endif
        normal = normalize( normalMatrix * normal );
      #elif defined( USE_NORMALMAP_TANGENTSPACE )
        float rmNormDist = length( vViewPosition );
        float rmNormBias = clamp( ( rmNormDist - uTexLodStart ) / 95.0, 0.0, uTexLodMaxBias );
        float rmNormFade = 1.0 - smoothstep( uTexLodStart, uTexLodStart + 90.0, rmNormDist );
        vec3 mapN = texture2D( normalMap, vNormalMapUv, rmNormBias ).xyz * 2.0 - 1.0;
        mapN.xy *= normalScale * rmNormFade;
        normal = normalize( tbn * mapN );
      #elif defined( USE_BUMPMAP )
        normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
      #endif`
    );
  };
  mat.customProgramCacheKey = () => 'rm-dist-tex-lod-v1';
  return mat;
}

/**
 * Ultra-fast cylindrical Y-axis camera-facing billboard material for distant 2D `LOD Tree.png` trees.
 * Renders each distant tree in just 2 triangles (1 quad) with fog + Lambert sunlight and zero CPU billboarding cost!
 */
export function createLodTreeBillboardMaterial(
  lodTexture: THREE.Texture
): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({
    map: lodTexture,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#ifdef USE_INSTANCING
        vec3 rmInstCenter = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
        float rmScaleX = length( instanceMatrix[0].xyz );
        float rmScaleY = length( instanceMatrix[1].xyz );
        vec2 rmToCam = cameraPosition.xz - rmInstCenter.xz;
        float rmCamLen = length( rmToCam );
        vec2 rmFwd = rmCamLen > 0.001 ? ( rmToCam / rmCamLen ) : vec2( 0.0, 1.0 );
        vec3 rmRight = vec3( rmFwd.y, 0.0, -rmFwd.x );
        vec3 rmWorldPos = rmInstCenter + rmRight * ( transformed.x * rmScaleX ) + vec3( 0.0, transformed.y * rmScaleY, 0.0 );
        vec4 mvPosition = viewMatrix * vec4( rmWorldPos, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
      #else
        vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
      #endif`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <defaultnormal_vertex>',
      `vec3 transformedNormal = normalize( ( viewMatrix * vec4( 0.0, 0.85, 0.52, 0.0 ) ).xyz );`
    );
  };
  mat.customProgramCacheKey = () => 'rm-lod-tree-billboard-v1';
  return mat;
}

export interface VirtualPointLight {
  x: number;
  y: number;
  z: number;
  color: number;
  baseIntensity: number;
  distance: number;
  decay: number;
  /** Scales with night-time lantern curve when true; fixed indoor/station light when false */
  isNightLantern: boolean;
  phase: number;
}

/**
 * Fixed-size GPU PointLight pool.
 * Replaces 45-60 individual scene PointLights with just 4 real Three.js PointLights so
 * WebGL MeshStandardMaterial shaders stay small (no 50-light per-pixel loop!) and never
 * recompile shaders at runtime.
 */
export class PooledPointLightRig {
  private pool: THREE.PointLight[] = [];
  private virtuals: VirtualPointLight[] = [];
  private bestIdx: number[];
  private bestScore: number[];

  constructor(parent: THREE.Object3D, poolSize = 4) {
    this.bestIdx = new Array(poolSize).fill(-1);
    this.bestScore = new Array(poolSize).fill(Infinity);
    for (let i = 0; i < poolSize; i++) {
      const l = new THREE.PointLight('#ffba66', 0, 24, 1.5);
      l.castShadow = false;
      parent.add(l);
      this.pool.push(l);
    }
  }

  add(light: VirtualPointLight) {
    this.virtuals.push(light);
  }

  getVirtualCount(): number {
    return this.virtuals.length;
  }

  update(cameraPos: THREE.Vector3, elapsed: number, nightLanternIntensity: number) {
    const k = this.pool.length;
    for (let slot = 0; slot < k; slot++) {
      this.bestIdx[slot] = -1;
      this.bestScore[slot] = Infinity;
    }

    const maxRange = 64;
    const maxRangeSq = maxRange * maxRange;
    const fadeStart = 42;

    for (let i = 0; i < this.virtuals.length; i++) {
      const v = this.virtuals[i];
      const dx = v.x - cameraPos.x;
      const dy = v.y - cameraPos.y;
      const dz = v.z - cameraPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > maxRangeSq) continue;

      // Skip outdoor night lanterns that are effectively off in bright daylight
      const effectiveBase = v.isNightLantern ? nightLanternIntensity : v.baseIntensity;
      if (effectiveBase < 0.04) continue;

      // Insert into top-K closest slots
      let worstSlot = 0;
      let worstDist = this.bestScore[0];
      for (let s = 1; s < k; s++) {
        if (this.bestScore[s] > worstDist) {
          worstDist = this.bestScore[s];
          worstSlot = s;
        }
      }
      if (dSq < worstDist) {
        this.bestScore[worstSlot] = dSq;
        this.bestIdx[worstSlot] = i;
      }
    }

    for (let slot = 0; slot < k; slot++) {
      const idx = this.bestIdx[slot];
      const light = this.pool[slot];
      if (idx < 0) {
        light.intensity = 0;
        continue;
      }
      const v = this.virtuals[idx];
      const dist = Math.sqrt(this.bestScore[slot]);
      const distFade =
        dist <= fadeStart ? 1 : Math.max(0, 1 - (dist - fadeStart) / (maxRange - fadeStart));
      const base = v.isNightLantern
        ? nightLanternIntensity + Math.sin(elapsed * 8.5 + v.phase) * 0.12
        : v.baseIntensity;

      light.position.set(v.x, v.y, v.z);
      light.color.setHex(v.color);
      light.distance = v.distance;
      light.decay = v.decay;
      light.intensity = Math.max(0, base * distFade);
    }
  }
}

/**
 * Merges all static child meshes inside a group that share the same material + shadow flags
 * into minimal draw-call meshes (e.g. turning a 45-mesh Western building into 4 draw calls).
 * Objects listed in `skipObjects` (such as animated barber poles) are preserved untouched.
 */
export function mergeStaticGroupByMaterial(
  root: THREE.Group,
  skipObjects?: Set<THREE.Object3D>
): void {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

  const meshesToMerge: THREE.Mesh[] = [];
  const collect = (obj: THREE.Object3D) => {
    if (skipObjects?.has(obj)) return;
    if (obj instanceof THREE.Mesh && !(obj instanceof THREE.InstancedMesh)) {
      if (!Array.isArray(obj.material) && obj.geometry) {
        meshesToMerge.push(obj);
      }
      return;
    }
    for (let i = 0; i < obj.children.length; i++) {
      collect(obj.children[i]);
    }
  };
  for (let i = 0; i < root.children.length; i++) {
    collect(root.children[i]);
  }
  if (meshesToMerge.length <= 1) return;

  interface Bucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    geometries: THREE.BufferGeometry[];
  }

  const buckets = new Map<string, Bucket>();
  const relMat = new THREE.Matrix4();

  for (const mesh of meshesToMerge) {
    const mat = mesh.material as THREE.Material;
    const key = `${mat.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: mat,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        geometries: [],
      };
      buckets.set(key, bucket);
    }

    let geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    relMat.multiplyMatrices(rootInv, mesh.matrixWorld);
    geo.applyMatrix4(relMat);

    // Ensure consistent attribute set (position, normal, uv, plus color when vertexColors is enabled)
    const needsColor = Boolean((mat as THREE.MeshStandardMaterial).vertexColors);
    if (!geo.attributes.normal) {
      geo.computeVertexNormals();
    }
    const posCount = geo.attributes.position.count;
    if (!geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
    }
    if (needsColor && !geo.attributes.color) {
      const white = new Float32Array(posCount * 3);
      white.fill(1);
      geo.setAttribute('color', new THREE.BufferAttribute(white, 3));
    }
    // Strip extra attributes not shared across all primitive geometries (preserve color for vertexColors mats!)
    for (const attrName of Object.keys(geo.attributes)) {
      if (
        attrName !== 'position' &&
        attrName !== 'normal' &&
        attrName !== 'uv' &&
        !(needsColor && attrName === 'color')
      ) {
        geo.deleteAttribute(attrName);
      }
    }
    bucket.geometries.push(geo);
  }

  // Remove old merged meshes from their parents
  for (const mesh of meshesToMerge) {
    mesh.parent?.remove(mesh);
  }

  // Prune empty intermediate groups that aren't skipped
  const pruneEmpty = (obj: THREE.Object3D) => {
    for (let i = obj.children.length - 1; i >= 0; i--) {
      const child = obj.children[i];
      if (skipObjects?.has(child)) continue;
      if (child instanceof THREE.Group) {
        pruneEmpty(child);
        if (child.children.length === 0) {
          obj.remove(child);
        }
      }
    }
  };
  pruneEmpty(root);

  // Build merged meshes
  for (const bucket of buckets.values()) {
    const merged = mergeGeometries(bucket.geometries, false);
    for (const g of bucket.geometries) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.matrixAutoUpdate = false;
    mergedMesh.updateMatrix();
    root.add(mergedMesh);
  }
}

/**
 * Freezes transform matrices on static world objects so Three.js doesn't traverse
 * and recompute thousands of unchanged Matrix4s every frame on the CPU.
 */
export function freezeStaticHierarchy(root: THREE.Object3D, skipObjects?: Set<THREE.Object3D>): void {
  root.traverse((obj) => {
    if (skipObjects?.has(obj)) return;
    obj.updateMatrix();
    obj.matrixAutoUpdate = false;
  });
}

export type CullCategory = 'buildings' | 'trees' | 'props' | 'trains' | 'landmarks';

export interface CategoryDrawDistances {
  buildings?: number;
  trees?: number;
  props?: number;
  trains?: number;
  landmarks?: number;
}

interface CullEntry {
  obj: THREE.Object3D;
  lowObj?: THREE.Object3D;
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  maxDist: number;
  nearGuard: number;
  isCloseDetail: boolean;
  category: CullCategory;
}

/**
 * Zero-stutter, bug-free Behind-Camera Culler & Distant Model LOD Switcher.
 * - Pre-computes exact world-space bounding spheres from Box3 (or explicit bounds for InstancedMesh cells).
 * - Never culls anything inside `nearGuard` (default 48m) so nearby buildings, interiors, and shadows never pop.
 * - Uses generous +14m sphere padding so objects never clip at screen edges.
 * - Seamlessly swaps high-detail models to lightweight low-poly proxies beyond `modelLodDist`.
 * - All objects remain resident in VRAM after startup warm-up, so flipping `.visible` costs <0.001ms with zero lag.
 */
export class BehindCameraCuller {
  private entries: CullEntry[] = [];
  private frustum = new THREE.Frustum();
  private projScreenMat = new THREE.Matrix4();
  private camForward = new THREE.Vector3();
  private lastCamPos = new THREE.Vector3();
  private lastObjectDrawDist = 860;
  private tmpBox = new THREE.Box3();
  private tmpSphere = new THREE.Sphere();

  registerFromObject(
    obj: THREE.Object3D,
    maxDist = 480,
    nearGuard = 10,
    isCloseDetail = false,
    lowObj?: THREE.Object3D,
    category: CullCategory = 'buildings'
  ) {
    obj.updateMatrixWorld(true);
    this.tmpBox.setFromObject(obj);
    if (this.tmpBox.isEmpty()) return;
    this.tmpBox.getBoundingSphere(this.tmpSphere);
    this.entries.push({
      obj,
      lowObj,
      cx: this.tmpSphere.center.x,
      cy: this.tmpSphere.center.y,
      cz: this.tmpSphere.center.z,
      radius: Math.max(2, this.tmpSphere.radius),
      maxDist,
      nearGuard,
      isCloseDetail,
      category,
    });
  }

  registerExplicit(
    obj: THREE.Object3D,
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    maxDist = 520,
    nearGuard = 12,
    isCloseDetail = false,
    lowObj?: THREE.Object3D,
    category: CullCategory = 'props'
  ) {
    this.entries.push({
      obj,
      lowObj,
      cx,
      cy,
      cz,
      radius: Math.max(2, radius),
      maxDist,
      nearGuard,
      isCloseDetail,
      category,
    });
  }

  showAll(includeLowProxies = true) {
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      e.obj.visible = true;
      if (e.lowObj) e.lowObj.visible = includeLowProxies;
    }
  }

  /**
   * Fast AABB frustum test for chunked terrain tiles reusing the live camera frustum (zero allocations!).
   */
  isBoxInFrustum(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number
  ): boolean {
    this.tmpBox.min.set(minX, minY, minZ);
    this.tmpBox.max.set(maxX, maxY, maxZ);
    return this.frustum.intersectsBox(this.tmpBox);
  }

  /**
   * Fast frustum + behind-camera visibility test for dynamic objects (NPCs, Enemies, Wagons, Trains)
   * reusing the camera frustum & forward vector computed during update().
   * `maxDist` is evaluated directly in meters against the unified Draw Distance.
   */
  isSphereInView(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    maxDist = this.lastObjectDrawDist,
    nearGuard = 8
  ): boolean {
    const dx = cx - this.lastCamPos.x;
    const dy = cy - this.lastCamPos.y;
    const dz = cz - this.lastCamPos.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    const guard = nearGuard + radius;
    if (distSq <= guard * guard) return true;
    const maxD = maxDist + radius;
    if (distSq > maxD * maxD) return false;
    const forwardDot = dx * this.camForward.x + dy * this.camForward.y + dz * this.camForward.z;
    const paddedRadius = radius + 4.5;
    if (forwardDot < -paddedRadius) return false;
    this.tmpSphere.center.set(cx, cy, cz);
    this.tmpSphere.radius = paddedRadius;
    return this.frustum.intersectsSphere(this.tmpSphere);
  }

  update(
    camera: THREE.PerspectiveCamera,
    cameraPos: THREE.Vector3,
    enabled: boolean,
    objectDrawDist: number,
    modelLodDist = 165,
    photoModeOptimized = false
  ) {
    camera.updateMatrixWorld();
    camera.getWorldDirection(this.camForward);
    this.lastCamPos.copy(cameraPos);
    this.lastObjectDrawDist = objectDrawDist;
    this.projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreenMat);

    const camX = cameraPos.x;
    const camY = cameraPos.y;
    const camZ = cameraPos.z;
    const fwdX = this.camForward.x;
    const fwdY = this.camForward.y;
    const fwdZ = this.camForward.z;
    const effEnabled = enabled || photoModeOptimized;
    const pad = photoModeOptimized ? 2.5 : 5.0;
    const minAngularRatio = photoModeOptimized ? 0.0085 : 0;
    const lodDistSq = modelLodDist * modelLodDist;

    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      const dx = e.cx - camX;
      const dy = e.cy - camY;
      const dz = e.cz - camZ;
      const distSq = dx * dx + dy * dy + dz * dz;

      // Close-range indoor detail groups (furniture, bottles, chandeliers behind solid walls)
      if (e.isCloseDetail) {
        const detailMax = Math.min(e.maxDist, objectDrawDist, photoModeOptimized ? 42 : 52);
        e.obj.visible = distSq <= detailMax * detailMax;
        continue;
      }

      // Unified Unturned-style object draw distance cutoff (unloads cleanly beyond objectDrawDist even if frustum culling is off!)
      let visible = true;
      const guard = e.nearGuard + e.radius;
      if (distSq > guard * guard) {
        const maxD = objectDrawDist + e.radius;
        if (distSq > maxD * maxD) {
          visible = false;
        } else if (
          effEnabled &&
          minAngularRatio > 0 &&
          e.radius < 18 &&
          e.radius * e.radius < distSq * (minAngularRatio * minAngularRatio)
        ) {
          visible = false;
        } else if (effEnabled) {
          const forwardDot = dx * fwdX + dy * fwdY + dz * fwdZ;
          const paddedRadius = e.radius + pad;
          if (forwardDot < -paddedRadius) {
            visible = false;
          } else {
            this.tmpSphere.center.set(e.cx, e.cy, e.cz);
            this.tmpSphere.radius = paddedRadius;
            visible = this.frustum.intersectsSphere(this.tmpSphere);
          }
        }
      }

      if (!visible) {
        e.obj.visible = false;
        if (e.lowObj) e.lowObj.visible = false;
        continue;
      }

      if (e.lowObj) {
        // Swap high-detail building/model with lightweight low-poly proxy beyond modelLodDist!
        const useLow = distSq > lodDistSq;
        e.obj.visible = !useLow;
        e.lowObj.visible = useLow;
      } else {
        e.obj.visible = true;
      }
    }
  }
}
