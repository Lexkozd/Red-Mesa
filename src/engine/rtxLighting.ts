import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/**
 * Real-Time RAGE-Style Scaled-Resolution RTX & Ambient Occlusion Lighting Pipeline for WebGL2.
 * Pass 1 (Scaled Half / Two-Thirds / 85% Resolution Effect Buffer):
 *  - Depth-buffered Screen-Space Raytraced Ambient Occlusion (RTAO) & Ground Contact Shadows -> Alpha
 *  - Raymarched Screen-Space Specular Reflections & Desert Global Illumination (SSR + RTGI) -> RGB
 *  - Volumetric Crepuscular Sun God-Rays -> RGB
 * Pass 2 (Full-Resolution Depth-Aware Bilateral Upsample & Composite):
 *  - 5-tap depth-preserving bilateral upsampling onto crisp full-resolution scene color
 *  - Physically-Based Gun Muzzle Flash Optical Scattering & Deep-Night Atmospheric Contrast
 *  - Half-Resolution HDR UnrealBloom & ACES Filmic OutputPass
 */
const RtxLightingEffectShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(640, 360) },
    uEffectScale: { value: 0.67 },
    uCameraNear: { value: 0.25 },
    uCameraFar: { value: 1400.0 },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.7) },
    uSunVisible: { value: 0.0 },
    uSunColor: { value: new THREE.Color('#fff2d6') },
    uBounceColor: { value: new THREE.Color('#d9a87a') },
    uWetness: { value: 0.0 },
    uNightFactor: { value: 0.0 },
    uRtxEnabled: { value: 1.0 },
    uRtxTier: { value: 3.0 }, // 0=off, 1=low, 2=medium, 3=high, 4=ultra
    uAoMode: { value: 2.0 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uEffectScale;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform vec2 uSunScreenPos;
    uniform float uSunVisible;
    uniform vec3 uSunColor;
    uniform vec3 uBounceColor;
    uniform float uWetness;
    uniform float uNightFactor;
    uniform float uRtxEnabled;
    uniform float uRtxTier;
    uniform float uAoMode;
    uniform float uTime;

    varying vec2 vUv;

    // Guard against NaN, +/-Infinity, and negative values so HalfFloat buffers never explode into black blocks
    vec3 sanitizeColor(vec3 c) {
      vec3 s = vec3(
        (c.r >= 0.0 && c.r < 65000.0) ? c.r : 0.0,
        (c.g >= 0.0 && c.g < 65000.0) ? c.g : 0.0,
        (c.b >= 0.0 && c.b < 65000.0) ? c.b : 0.0
      );
      return clamp(s, vec3(0.0), vec3(16.0));
    }

    float getLinearDepth(vec2 uv) {
      float fragCoordZ = clamp(texture2D(tDepth, clamp(uv, vec2(0.001), vec2(0.999))).x, 0.0, 1.0);
      float viewZ = perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
      float d = -viewZ;
      return (d >= uCameraNear && d <= uCameraFar * 1.1) ? d : uCameraFar;
    }

    // Flicker-free screen-space interleaved gradient noise
    float interleavedGradientNoise(vec2 px) {
      vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
      return fract(magic.z * fract(dot(px, magic.xy)));
    }

    void main() {
      vec3 baseCol = sanitizeColor(texture2D(tDiffuse, vUv).rgb);
      vec2 safeRes = max(uResolution, vec2(1.0));
      vec2 texel = 1.0 / safeRes;
      float scale = clamp(uEffectScale, 0.25, 1.0);

      float depth = getLinearDepth(vUv);
      bool isSky = depth > (uCameraFar * 0.85);
      float aoFactor = 1.0;
      vec3 addLight = vec3(0.0);

      // Early-out AO/RTGI/SSR for sky AND distant terrain beyond 145m (never darkens sky dome!)
      if (!isSky && depth < 145.0) {
        // 1. Reconstruct screen-space surface normal & local depth plane (silhouette-safe)
        float dR = getLinearDepth(vUv + vec2(texel.x, 0.0));
        float dL = getLinearDepth(vUv - vec2(texel.x, 0.0));
        float dU = getLinearDepth(vUv + vec2(0.0, texel.y));
        float dD = getLinearDepth(vUv - vec2(0.0, texel.y));

        float dRx = dR - depth;
        float dLx = depth - dL;
        float dzdx = abs(dRx) < abs(dLx) ? dRx : dLx;

        float dUy = dU - depth;
        float dDy = depth - dD;
        float dzdy = abs(dUy) < abs(dDy) ? dUy : dDy;

        float pxScaleX = max(texel.x * depth, 1e-4);
        float pxScaleY = max(texel.y * depth, 1e-4);
        vec3 ddx = vec3(pxScaleX, 0.0, clamp(dzdx, -2.5, 2.5));
        vec3 ddy = vec3(0.0, pxScaleY, clamp(dzdy, -2.5, 2.5));
        vec3 rawNormal = cross(ddx, ddy);
        float nLen = length(rawNormal);
        vec3 sNormal = nLen > 1e-6 ? (rawNormal / nLen) : vec3(0.0, 0.0, 1.0);

        // 2. Screen-Space Ambient Occlusion (Off / Low 6-tap / High 12-tap) + shared 1-bounce RTGI taps
        float ao = 0.0;
        bool doAo = uAoMode > 0.5;
        bool highAo = uAoMode > 1.5;
        bool doRtx = uRtxEnabled > 0.5;
        int tapCount = highAo ? 12 : 6;
        float tapCountF = highAo ? 12.0 : 6.0;
        // Scale pixel radius by uEffectScale so physical screen-space AO reach stays invariant across resolutions
        float radiusPx = clamp((highAo ? 275.0 : 230.0) / max(depth, 1.5), 4.0, highAo ? 28.0 : 22.0) * scale;
        float noise = interleavedGradientNoise(vUv * safeRes);
        vec3 giAccum = vec3(0.0);
        float giWeight = 0.0;

        for (int i = 0; i < 12; i++) {
          if (i >= tapCount) break;
          float fi = float(i);
          float ang = (fi * 2.3999632) + noise * 6.28318;
          float rFrac = (fi + 0.65) / tapCountF;
          vec2 offsetPx = vec2(cos(ang), sin(ang)) * radiusPx * rFrac;
          vec2 sUv = clamp(vUv + offsetPx * texel, vec2(0.002), vec2(0.998));
          float sDepth = getLinearDepth(sUv);
          float diff = depth - sDepth;
          if (doAo) {
            float planeDelta = clamp(dzdx * offsetPx.x + dzdy * offsetPx.y, -1.2, 1.2);
            float effDiff = min(diff, (depth + planeDelta) - sDepth);
            float bias = max(0.055, depth * 0.0028);
            float rangeCheck = 1.0 - smoothstep(0.0, highAo ? 3.2 : 2.6, abs(diff));
            ao += smoothstep(bias, bias + 0.14, effDiff) * rangeCheck;
          }
          if (doRtx && i < 6 && abs(diff) < 3.5) {
            giAccum += sanitizeColor(texture2D(tDiffuse, sUv).rgb);
            giWeight += 1.0;
          }
        }

        float distFade = 1.0 - smoothstep(18.0, 145.0, depth);
        if (doAo) {
          ao = clamp((ao / tapCountF) * (highAo ? 1.28 : 1.08), 0.0, 1.0);
          float aoStrength = (highAo ? 0.42 : 0.30) + (doRtx ? uNightFactor * 0.12 : 0.0);
          aoFactor = clamp(1.0 - ao * aoStrength * distFade, 0.2, 1.0);
        }

        if (doRtx) {
          vec3 litBase = baseCol * aoFactor;
          // Raytraced Global Illumination (RTGI) scaled cleanly across Low / Medium / High / Ultra RTX tiers
          float giTierScale = uRtxTier > 3.5 ? 1.25 : (uRtxTier > 2.5 ? 1.0 : (uRtxTier > 1.5 ? 0.88 : 0.70));
          float nightSpillScale = uRtxTier > 3.5 ? 1.28 : (uRtxTier > 2.5 ? 1.0 : (uRtxTier > 1.5 ? 0.78 : 0.52));
          vec3 giAvg = giAccum / max(giWeight, 1.0);
          float giLuma = dot(giAvg, vec3(0.299, 0.587, 0.114));
          float warmSpillMask = smoothstep(0.08, 0.44, giLuma) * clamp((giAvg.r - giAvg.b) * 1.45 + 0.38, 0.0, 1.25);
          vec3 dayGi = giAvg * mix(vec3(1.0), uBounceColor, 0.35) * 0.075 * giTierScale * (1.0 - uNightFactor * 0.85);
          vec3 nightWarmSpill = giAvg * vec3(1.18, 0.95, 0.70) * warmSpillMask * uNightFactor * 0.30 * nightSpillScale;
          vec3 giDelta = (dayGi + nightWarmSpill) * distFade;
          addLight += giDelta;
          litBase += giDelta;

          // 3. Raymarched Screen-Space Specular Reflections (SSR): 4 (low) / 8 (med) / 14 (high) / 22 (ultra) steps!
          float luma = dot(litBase, vec3(0.299, 0.587, 0.114));
          float ndv = clamp(1.0 - abs(sNormal.z), 0.0, 1.0);
          float minLumaGate = mix(0.18, 0.03, uWetness);
          float minNdvGate = mix(0.04, 0.015, uWetness);
          if (luma > minLumaGate && ndv > minNdvGate) {
            float upwardness = clamp(sNormal.y * 0.5 + 0.5, 0.0, 1.0);
            vec2 rawReflDir = vec2(sNormal.x * 0.45, max(0.32, sNormal.y));
            vec2 reflDir = rawReflDir / max(length(rawReflDir), 1e-4);
            vec3 ssrCol = vec3(0.0);
            float ssrHit = 0.0;
            int ssrSteps = uRtxTier > 3.5 ? 22 : (uRtxTier > 2.5 ? 14 : (uRtxTier > 1.5 ? 8 : 4));
            float ssrStepsF = float(ssrSteps);
            float totalReach =
              mix(92.0, 118.0, uWetness) *
              (uRtxTier > 3.5 ? 1.25 : (uRtxTier > 2.5 ? 1.08 : 0.92)) *
              scale;
            float stepScale = totalReach / ssrStepsF;
            for (int stepIdx = 1; stepIdx <= 22; stepIdx++) {
              if (stepIdx > ssrSteps) break;
              vec2 probeUv = vUv + reflDir * texel * (float(stepIdx) * stepScale);
              if (probeUv.x < 0.01 || probeUv.x > 0.99 || probeUv.y < 0.01 || probeUv.y > 0.99) break;
              float pDepth = getLinearDepth(probeUv);
              if (pDepth >= depth * 0.94) {
                ssrCol = sanitizeColor(texture2D(tDiffuse, probeUv).rgb);
                ssrHit = 1.0 - (float(stepIdx) / ssrStepsF) * 0.58;
                break;
              }
            }
            float fresnel = pow(ndv, mix(2.4, 1.65, uWetness));
            float tierSpecBoost = uRtxTier > 3.5 ? 1.18 : (uRtxTier > 2.5 ? 1.04 : (uRtxTier > 1.5 ? 0.90 : 0.72));
            float drySpec = smoothstep(0.18, 0.72, luma) * (0.25 + 0.75 * upwardness) * 0.18 * tierSpecBoost;
            float wetPuddle = smoothstep(0.45, 0.92, upwardness) * (0.35 + 0.65 * fresnel);
            float wetSpec = uWetness * (0.28 + 0.42 * wetPuddle) * tierSpecBoost;
            float ssrWeight = clamp(ssrHit * (drySpec + wetSpec) * distFade, 0.0, 0.68);
            vec3 ssrTarget = ssrCol * mix(1.15, 1.32, uWetness);
            addLight += max(vec3(0.0), ssrTarget - litBase) * ssrWeight;
            if (uWetness > 0.01) {
              float wetSheen = uWetness * wetPuddle * fresnel * distFade * 0.22 * tierSpecBoost;
              addLight += mix(uBounceColor, uSunColor, 0.65) * wetSheen;
            }
          }
        }
      }

      if (uRtxEnabled > 0.5) {
        // 4. Volumetric Crepuscular Sun God-Rays scaled cleanly by RTX tier (4 / 7 / 10 / 14 steps)
        if (uSunVisible > 0.01) {
          float sunDist = length((vUv - uSunScreenPos) * vec2(1.5, 1.0));
          if (sunDist < 0.95) {
            int godSteps = uRtxTier > 3.5 ? 14 : (uRtxTier > 2.5 ? 10 : (uRtxTier > 1.5 ? 7 : 4));
            float godStepsF = float(godSteps);
            float godIntensity = uRtxTier > 3.5 ? 0.28 : (uRtxTier > 2.5 ? 0.24 : (uRtxTier > 1.5 ? 0.16 : 0.09));
            vec2 deltaUv = (vUv - uSunScreenPos) * (0.55 / godStepsF);
            vec2 sampleUv = vUv;
            float shaft = 0.0;
            float decay = 1.0;
            for (int g = 0; g < 14; g++) {
              if (g >= godSteps) break;
              sampleUv -= deltaUv;
              if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) break;
              float gd = getLinearDepth(sampleUv);
              if (gd > uCameraFar * 0.8) {
                shaft += decay;
              }
              decay *= 0.88;
            }
            float sunProximity = 1.0 - smoothstep(0.0, 0.95, sunDist);
            addLight += uSunColor * (shaft / godStepsF) * sunProximity * uSunVisible * godIntensity;
          }
        }
      }

      gl_FragColor = vec4(sanitizeColor(addLight), clamp(aoFactor, 0.2, 1.0));
    }
  `,
};

/**
 * Full-Resolution Depth-Aware Bilateral Upsample & Composite Shader.
 * Preserves 100% full-resolution scene sharpness while smoothly upsampling half/two-thirds-res AO + RTX!
 */
const RtxCompositeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tEffect: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uEffectTexel: { value: new THREE.Vector2(1 / 640, 1 / 360) },
    uCameraNear: { value: 0.25 },
    uCameraFar: { value: 1400.0 },
    uMuzzleScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
    uMuzzleFlash: { value: 0.0 },
    uNightFactor: { value: 0.0 },
    uRtxEnabled: { value: 1.0 },
    uRtxTier: { value: 3.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform sampler2D tEffect;
    uniform vec2 uResolution;
    uniform vec2 uEffectTexel;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform vec2 uMuzzleScreenPos;
    uniform float uMuzzleFlash;
    uniform float uNightFactor;
    uniform float uRtxEnabled;
    uniform float uRtxTier;

    varying vec2 vUv;

    vec3 sanitizeColor(vec3 c) {
      vec3 s = vec3(
        (c.r >= 0.0 && c.r < 65000.0) ? c.r : 0.0,
        (c.g >= 0.0 && c.g < 65000.0) ? c.g : 0.0,
        (c.b >= 0.0 && c.b < 65000.0) ? c.b : 0.0
      );
      return clamp(s, vec3(0.0), vec3(16.0));
    }

    float getLinearDepth(vec2 uv) {
      float fragCoordZ = clamp(texture2D(tDepth, clamp(uv, vec2(0.001), vec2(0.999))).x, 0.0, 1.0);
      float viewZ = perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
      float d = -viewZ;
      return (d >= uCameraNear && d <= uCameraFar * 1.1) ? d : uCameraFar;
    }

    float bilateralDepthWeight(float centerDepth, bool centerSky, float sampleDepth) {
      bool sampleSky = sampleDepth > (uCameraFar * 0.85);
      if (centerSky != sampleSky) return 0.02;
      if (centerSky) return 1.0;
      float sigma = max(0.35, centerDepth * 0.045);
      return exp(-abs(sampleDepth - centerDepth) / sigma);
    }

    void main() {
      vec3 baseCol = sanitizeColor(texture2D(tDiffuse, vUv).rgb);
      vec2 safeRes = max(uResolution, vec2(1.0));
      float centerDepth = getLinearDepth(vUv);
      bool isSky = centerDepth > (uCameraFar * 0.85);

      // 5-tap depth-aware bilateral upsample of scaled-resolution AO + SSR + GI + God-Rays
      vec4 eCenter = texture2D(tEffect, vUv);
      vec4 accum = vec4(sanitizeColor(eCenter.rgb), clamp(eCenter.a, 0.2, 1.0));
      float wSum = 1.0;

      vec2 uvR = clamp(vUv + vec2(uEffectTexel.x, 0.0), vec2(0.001), vec2(0.999));
      float wR = 0.65 * bilateralDepthWeight(centerDepth, isSky, getLinearDepth(uvR));
      vec4 eR = texture2D(tEffect, uvR);
      accum += vec4(sanitizeColor(eR.rgb), clamp(eR.a, 0.2, 1.0)) * wR;
      wSum += wR;

      vec2 uvL = clamp(vUv - vec2(uEffectTexel.x, 0.0), vec2(0.001), vec2(0.999));
      float wL = 0.65 * bilateralDepthWeight(centerDepth, isSky, getLinearDepth(uvL));
      vec4 eL = texture2D(tEffect, uvL);
      accum += vec4(sanitizeColor(eL.rgb), clamp(eL.a, 0.2, 1.0)) * wL;
      wSum += wL;

      vec2 uvU = clamp(vUv + vec2(0.0, uEffectTexel.y), vec2(0.001), vec2(0.999));
      float wU = 0.65 * bilateralDepthWeight(centerDepth, isSky, getLinearDepth(uvU));
      vec4 eU = texture2D(tEffect, uvU);
      accum += vec4(sanitizeColor(eU.rgb), clamp(eU.a, 0.2, 1.0)) * wU;
      wSum += wU;

      vec2 uvD = clamp(vUv - vec2(0.0, uEffectTexel.y), vec2(0.001), vec2(0.999));
      float wD = 0.65 * bilateralDepthWeight(centerDepth, isSky, getLinearDepth(uvD));
      vec4 eD = texture2D(tEffect, uvD);
      accum += vec4(sanitizeColor(eD.rgb), clamp(eD.a, 0.2, 1.0)) * wD;
      wSum += wD;

      vec4 upsampled = accum / max(wSum, 1e-4);
      float aoFactor = clamp(upsampled.a, 0.2, 1.0);
      vec3 addLight = sanitizeColor(upsampled.rgb);
      vec3 col = baseCol * aoFactor + addLight;

      if (uRtxEnabled > 0.5) {
        // Full-resolution Physically-Based Gunfire Optical Flash Illumination & Warm Lens Scatter
        if (uMuzzleFlash > 0.005) {
          vec2 mDiff = (vUv - uMuzzleScreenPos) * vec2(safeRes.x / safeRes.y, 1.0);
          float mDist = length(mDiff);
          float coreFlare = exp(-mDist * 8.5) * 0.78;
          float wideScatter = exp(-mDist * 2.1) * 0.32;
          float anamorphicStreak = exp(-abs(mDiff.y) * 28.0) * exp(-abs(mDiff.x) * 3.2) * 0.42;
          vec3 flashColor = mix(vec3(1.0, 0.56, 0.18), vec3(1.0, 0.94, 0.76), clamp(coreFlare * 2.0, 0.0, 1.0));
          col += flashColor * (coreFlare + wideScatter + anamorphicStreak) * uMuzzleFlash;
        }

        // Deep-Night Atmospheric Contrast (crisp cool-indigo moon shadow depth with zero milky lift)
        if (uNightFactor > 0.01 && !isSky) {
          float nightLuma = dot(col, vec3(0.299, 0.587, 0.114));
          float deepShadowMask = 1.0 - smoothstep(0.02, 0.24, nightLuma);
          float contrastAmt = uRtxTier > 3.5 ? 0.44 : (uRtxTier > 2.5 ? 0.38 : 0.28);
          col *= mix(vec3(1.0), vec3(0.76, 0.82, 0.96), deepShadowMask * uNightFactor * contrastAmt);
        }
      }

      gl_FragColor = vec4(sanitizeColor(col), 1.0);
    }
  `,
};

export class RtxLightingPipeline {
  private renderer: THREE.WebGLRenderer;
  private sceneRT: THREE.WebGLRenderTarget;
  private effectRT: THREE.WebGLRenderTarget;
  private composer: EffectComposer;
  private rtxPass: ShaderPass;
  private compositePass: ShaderPass;
  private bloomPass: UnrealBloomPass;
  private outputPass: OutputPass;
  private width = 1280;
  private height = 720;
  private effectScale = 0.67;
  private effectWidth = 858;
  private effectHeight = 482;
  private supported = true;
  private rtType: THREE.TextureDataType = THREE.HalfFloatType;
  private sunProjTmp = new THREE.Vector3();
  private muzzleProjTmp = new THREE.Vector3();

  constructor(renderer: THREE.WebGLRenderer, width: number, height: number) {
    this.renderer = renderer;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.effectWidth = Math.max(1, Math.round(this.width * this.effectScale));
    this.effectHeight = Math.max(1, Math.round(this.height * this.effectScale));

    const isWebGL2 = renderer.capabilities.isWebGL2;
    const hasHalfFloatRT =
      isWebGL2 &&
      (renderer.extensions.has('EXT_color_buffer_float') ||
        renderer.extensions.has('EXT_color_buffer_half_float'));
    this.supported = isWebGL2;
    this.rtType = hasHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.sceneRT = this.createSceneRenderTarget(this.width, this.height);
    this.effectRT = new THREE.WebGLRenderTarget(this.effectWidth, this.effectHeight, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: this.rtType,
      depthBuffer: false,
      stencilBuffer: false,
    });

    const composerRT = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: this.rtType,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.composer = new EffectComposer(renderer, composerRT);
    this.composer.setSize(this.width, this.height);

    this.rtxPass = new ShaderPass(RtxLightingEffectShader);
    this.rtxPass.material.blending = THREE.NoBlending;
    this.rtxPass.material.depthTest = false;
    this.rtxPass.material.depthWrite = false;
    this.rtxPass.clear = true;
    this.rtxPass.uniforms.tDepth.value = this.sceneRT.depthTexture;
    this.rtxPass.uniforms.uResolution.value.set(this.effectWidth, this.effectHeight);
    this.rtxPass.uniforms.uEffectScale.value = this.effectScale;

    this.compositePass = new ShaderPass(RtxCompositeShader);
    this.compositePass.material.blending = THREE.NoBlending;
    this.compositePass.material.depthTest = false;
    this.compositePass.material.depthWrite = false;
    this.compositePass.clear = true;
    this.compositePass.uniforms.tDepth.value = this.sceneRT.depthTexture;
    this.compositePass.uniforms.tEffect.value = this.effectRT.texture;
    this.compositePass.uniforms.uResolution.value.set(this.width, this.height);
    this.compositePass.uniforms.uEffectTexel.value.set(1 / this.effectWidth, 1 / this.effectHeight);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.34, // silky HDR strength
      0.48, // soft cinematic radius
      0.86  // high threshold so sunlit desert stays crisp while muzzle flashes/lamps bloom
    );

    this.outputPass = new OutputPass();

    this.composer.addPass(this.rtxPass);
    this.composer.addPass(this.compositePass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
  }

  private createSceneRenderTarget(w: number, h: number): THREE.WebGLRenderTarget {
    const depthTex = new THREE.DepthTexture(w, h);
    depthTex.format = THREE.DepthFormat;
    depthTex.type = THREE.UnsignedIntType;
    depthTex.minFilter = THREE.NearestFilter;
    depthTex.magFilter = THREE.NearestFilter;
    depthTex.generateMipmaps = false;

    return new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: this.rtType,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: depthTex,
    });
  }

  private syncEffectBufferSize(scale: number) {
    const clampedScale = THREE.MathUtils.clamp(scale, 0.25, 1.0);
    const ew = Math.max(1, Math.round(this.width * clampedScale));
    const eh = Math.max(1, Math.round(this.height * clampedScale));
    this.effectScale = clampedScale;
    if (ew !== this.effectWidth || eh !== this.effectHeight) {
      this.effectWidth = ew;
      this.effectHeight = eh;
      this.effectRT.setSize(ew, eh);
    }
    this.rtxPass.uniforms.uResolution.value.set(this.effectWidth, this.effectHeight);
    this.rtxPass.uniforms.uEffectScale.value = clampedScale;
    this.compositePass.uniforms.uEffectTexel.value.set(1 / this.effectWidth, 1 / this.effectHeight);
  }

  setSize(width: number, height: number, pixelRatio: number) {
    const rw = Math.max(1, Math.floor(width * pixelRatio));
    const rh = Math.max(1, Math.floor(height * pixelRatio));
    if (rw !== this.width || rh !== this.height) {
      this.width = rw;
      this.height = rh;
      // Rebuild sceneRT + attached DepthTexture cleanly so WebGL2 depth storage always matches exact size
      this.sceneRT.depthTexture?.dispose();
      this.sceneRT.dispose();
      this.sceneRT = this.createSceneRenderTarget(rw, rh);
      this.rtxPass.uniforms.tDepth.value = this.sceneRT.depthTexture;
      this.compositePass.uniforms.tDepth.value = this.sceneRT.depthTexture;
    }
    this.syncEffectBufferSize(this.effectScale);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.compositePass.uniforms.uResolution.value.set(rw, rh);
    // Half-resolution bloom mip chain saves 75% bloom GPU fillrate with identical soft glow!
    this.bloomPass.setSize(Math.max(1, rw >> 1), Math.max(1, rh >> 1));
  }

  render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    opts: {
      enabled: boolean;
      elapsed: number;
      sunWorldPos: THREE.Vector3;
      sunColor: THREE.Color;
      bounceColor: THREE.Color;
      sunVisible: boolean;
      muzzleWorldPos: THREE.Vector3;
      muzzleFlashIntensity: number;
      wetness?: number;
      nightFactor?: number;
      ambientOcclusion?: 'off' | 'low' | 'high';
      rtxQuality?: 'off' | 'low' | 'medium' | 'high' | 'ultra';
    }
  ) {
    const quality = opts.rtxQuality ?? (opts.enabled ? 'high' : 'off');
    const rtxTier =
      quality === 'ultra'
        ? 4
        : quality === 'high'
        ? 3
        : quality === 'medium'
        ? 2
        : quality === 'low'
        ? 1
        : 0;
    const rtxActive = opts.enabled && rtxTier > 0 && this.supported;
    const aoSetting = opts.ambientOcclusion ?? (rtxActive ? 'high' : 'off');
    const aoMode = aoSetting === 'high' ? 2 : aoSetting === 'low' ? 1 : 0;

    // ZERO post-processing GPU overhead when BOTH RTX and Ambient Occlusion are off (or WebGL2 unsupported)
    if (!this.supported || (!rtxActive && aoMode === 0)) {
      this.renderer.render(scene, camera);
      return;
    }

    // RAGE-style scaled-resolution effect buffer: 0.5x on Low/Medium (and AO-only), 0.67x on High, 0.85x on Ultra
    const targetEffectScale = !rtxActive
      ? aoMode === 2
        ? 0.67
        : 0.5
      : rtxTier === 4
      ? 0.85
      : rtxTier === 3
      ? 0.67
      : 0.5;
    this.syncEffectBufferSize(targetEffectScale);

    // 1. Render full 3D scene into full-res HDR color + hardware depth RenderTarget
    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.sceneRT);
    this.renderer.clear(true, true, true);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(prevTarget);

    // 2. Project live 3D Sun & Gun Muzzle into screen UV space (zero allocation!)
    const proj = this.sunProjTmp.copy(opts.sunWorldPos).project(camera);
    const sunUvX = proj.x * 0.5 + 0.5;
    const sunUvY = proj.y * 0.5 + 0.5;
    const sunInFront =
      opts.sunVisible &&
      Number.isFinite(sunUvX) &&
      Number.isFinite(sunUvY) &&
      proj.z < 1 &&
      proj.z > -1;
    const sunVisFactor = sunInFront
      ? THREE.MathUtils.clamp(1.2 - Math.hypot(sunUvX - 0.5, sunUvY - 0.5), 0, 1)
      : 0;

    const mProj = this.muzzleProjTmp.copy(opts.muzzleWorldPos).project(camera);
    const mUvX = mProj.x * 0.5 + 0.5;
    const mUvY = mProj.y * 0.5 + 0.5;
    const muzzleValid =
      opts.muzzleFlashIntensity > 0.005 &&
      Number.isFinite(mUvX) &&
      Number.isFinite(mUvY) &&
      mProj.z < 1 &&
      mProj.z > -1;

    const wet = THREE.MathUtils.clamp(opts.wetness ?? 0, 0, 1);
    const night = THREE.MathUtils.clamp(opts.nightFactor ?? 0, 0, 1);

    // 3. Pass 1: Scaled-resolution AO + SSR + RTGI + God-Rays -> effectRT
    const u = this.rtxPass.uniforms;
    u.tDiffuse.value = this.sceneRT.texture;
    u.tDepth.value = this.sceneRT.depthTexture;
    u.uCameraNear.value = camera.near;
    u.uCameraFar.value = camera.far;
    u.uSunScreenPos.value.set(sunInFront ? sunUvX : 0.5, sunInFront ? sunUvY : 0.5);
    u.uSunVisible.value = sunVisFactor;
    u.uSunColor.value.copy(opts.sunColor);
    u.uBounceColor.value.copy(opts.bounceColor);
    u.uWetness.value = wet;
    u.uNightFactor.value = night;
    u.uRtxEnabled.value = rtxActive ? 1.0 : 0.0;
    u.uRtxTier.value = rtxActive ? rtxTier : 0.0;
    u.uAoMode.value = aoMode;
    u.uTime.value = opts.elapsed;

    this.rtxPass.renderToScreen = false;
    this.rtxPass.render(this.renderer, this.effectRT, this.sceneRT, 0, false);

    // 4. Pass 2: Full-resolution depth-aware bilateral upsample & composite -> composer.writeBuffer
    const cu = this.compositePass.uniforms;
    cu.tDiffuse.value = this.sceneRT.texture;
    cu.tDepth.value = this.sceneRT.depthTexture;
    cu.tEffect.value = this.effectRT.texture;
    cu.uResolution.value.set(this.width, this.height);
    cu.uCameraNear.value = camera.near;
    cu.uCameraFar.value = camera.far;
    cu.uMuzzleScreenPos.value.set(muzzleValid ? mUvX : 0.5, muzzleValid ? mUvY : 0.5);
    cu.uMuzzleFlash.value = muzzleValid ? opts.muzzleFlashIntensity : 0;
    cu.uNightFactor.value = night;
    cu.uRtxEnabled.value = rtxActive ? 1.0 : 0.0;
    cu.uRtxTier.value = rtxActive ? rtxTier : 0.0;

    this.compositePass.renderToScreen = false;
    this.bloomPass.renderToScreen = false;
    this.outputPass.renderToScreen = true;
    this.compositePass.render(this.renderer, this.composer.writeBuffer, this.sceneRT, 0, false);
    this.composer.swapBuffers();

    // 5. Half-resolution HDR UnrealBloom (only when RTX active) + ACES OutputPass
    if (rtxActive) {
      const bloomMult =
        rtxTier === 4 ? 1.2 : rtxTier === 3 ? 1.0 : rtxTier === 2 ? 0.8 : 0.55;
      this.bloomPass.strength = (0.34 + wet * 0.16 + night * 0.32) * bloomMult;
      this.bloomPass.radius = 0.48 + night * 0.18 + (rtxTier === 4 ? 0.08 : 0);
      this.bloomPass.threshold = (rtxTier === 4 ? 0.82 : 0.86) - night * 0.28;
      this.bloomPass.render(this.renderer, this.composer.writeBuffer, this.composer.readBuffer, 0, false);
    }
    this.outputPass.render(this.renderer, this.composer.writeBuffer, this.composer.readBuffer, 0, false);
  }

  dispose() {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.effectRT.dispose();
    this.rtxPass.dispose();
    this.compositePass.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
  }
}
