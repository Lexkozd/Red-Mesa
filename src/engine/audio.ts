import type { SurfaceType } from './terrain';
import type { WeaponId } from './economy';

const MAIN_MENU_THEME_URL = './Assets/Music/Main%20Menu%20Theme.mp3';
const AMBIENT_SOUNDTRACK_URL = './Assets/Music/Walk%20in%20the%20Wild.mp3';

const SFX_URLS = {
  train: './Assets/Train/train.mp3',
  trainHiss: './Assets/Train/train%20hiss.mp3',
  trainWhistle: './Assets/Train/train%20whistle.mp3',
  gunshot: './Assets/Misc/rifleandpistol.mp3',
  reload: './Assets/Misc/revolverreload.mp3',
  horseGallop: './Assets/Player/horsegallop.mp3',
  horseNeigh: './Assets/Player/horseneigh.mp3',
  npcAskGunStore: "./Assets/NPC's/Interaction-wheresthenearestgunstore.wav",
} as const;

type SfxKey = keyof typeof SFX_URLS;

const ONE_SHOT_POOL_SIZES: Record<Exclude<SfxKey, 'train' | 'horseGallop'>, number> = {
  gunshot: 8,
  trainHiss: 2,
  trainWhistle: 2,
  reload: 2,
  horseNeigh: 2,
  npcAskGunStore: 2,
};

type OneShotSfxKey = keyof typeof ONE_SHOT_POOL_SIZES;

export class FrontierAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voiceLimiter: DynamicsCompressorNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private deadEyeGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private heartbeatTimer = 0;
  private npcVoiceDuckTimer = 0;

  // WebAudio pre-fetched & decoded MP3 buffers (used on Vite/HTTP for zero-latency overlapping & true pitch shift)
  private rawBuffers = new Map<SfxKey, ArrayBuffer>();
  private decodedBuffers = new Map<SfxKey, AudioBuffer>();
  private decodingKeys = new Set<SfxKey>();
  private fetchStarted = false;

  // HTMLAudioElement pools for one-shot MP3s (seamless fallback on file:// standalone & prior to decode)
  private sfxPools = new Map<OneShotSfxKey, HTMLAudioElement[]>();
  private sfxPoolCursor = new Map<OneShotSfxKey, number>();
  private sfxHtmlFailed = new Set<SfxKey>();

  // Dynamic NPC voice / audio URL caches (supports arbitrary .mp3/.wav/.ogg dropped into assets/NPC's/)
  private dynamicRawBuffers = new Map<string, ArrayBuffer>();
  private dynamicDecodedBuffers = new Map<string, AudioBuffer>();
  private dynamicFetchingUrls = new Set<string>();
  private dynamicDecodingUrls = new Set<string>();
  private dynamicHtmlPool = new Map<string, HTMLAudioElement>();

  // Looping Main Menu theme ("Main Menu Theme.mp3") — plays on title screen & fades out slowly in-game!
  private mainMenuMusic: HTMLAudioElement | null = null;
  private menuMusicCurrentVol = 0;
  private menuMusicShouldPlay = false;

  // Looping open-world ambient soundtrack ("Walk in the Wild")
  private ambientMusic: HTMLAudioElement | null = null;
  private musicCurrentVol = 0;
  private musicShouldPlay = false;

  // Looping realistic spatial steam train sound ("assets/train.mp3") modulated by distance & velocity!
  private trainAudio: HTMLAudioElement | null = null;
  private trainLoopSource: AudioBufferSourceNode | null = null;
  private trainLoopGain: GainNode | null = null;
  private trainCurrentVol = 0;
  private trainCurrentRate = 0.52;

  // Looping realistic horse gallop sound ("assets/horsegallop.mp3") modulated by speed & land contact!
  private horseGallopAudio: HTMLAudioElement | null = null;
  private gallopLoopSource: AudioBufferSourceNode | null = null;
  private gallopLoopGain: GainNode | null = null;
  private gallopCurrentVol = 0;
  private gallopCurrentRate = 0.85;

  muted = false;
  volume = 0.72;
  musicVolume = 0.65;

  private disablePreservesPitch(el: HTMLAudioElement) {
    try {
      if ('preservesPitch' in el) {
        (el as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = false;
      }
      const prefixed = el as unknown as {
        mozPreservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
      };
      prefixed.mozPreservesPitch = false;
      prefixed.webkitPreservesPitch = false;
    } catch {
      // Ignore browsers that do not expose preservesPitch flags
    }
  }

  private ensureMainMenuMusic() {
    if (this.mainMenuMusic || typeof Audio === 'undefined') return;
    try {
      const audio = new Audio(MAIN_MENU_THEME_URL);
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0;
      audio.muted = this.muted;
      this.mainMenuMusic = audio;
    } catch {
      // Ignore audio element creation errors in restricted environments
    }
  }

  private tryPlayMainMenuMusic() {
    this.ensureMainMenuMusic();
    if (!this.mainMenuMusic || !this.menuMusicShouldPlay) return;
    if (this.mainMenuMusic.paused) {
      const playPromise = this.mainMenuMusic.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Will retry cleanly on the next user interaction
        });
      }
    }
  }

  private ensureAmbientMusic() {
    if (this.ambientMusic || typeof Audio === 'undefined') return;
    try {
      const audio = new Audio(AMBIENT_SOUNDTRACK_URL);
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0;
      audio.muted = this.muted;
      this.ambientMusic = audio;
    } catch {
      // Ignore audio element creation errors in restricted environments
    }
  }

  private tryPlayAmbientMusic() {
    this.ensureAmbientMusic();
    if (!this.ambientMusic || !this.musicShouldPlay) return;
    if (this.ambientMusic.paused) {
      const playPromise = this.ambientMusic.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Will retry cleanly on the next user interaction
        });
      }
    }
  }

  private ensureTrainAudio() {
    if (this.trainAudio || typeof Audio === 'undefined') return;
    try {
      const audio = new Audio(SFX_URLS.train);
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0;
      audio.muted = this.muted;
      this.disablePreservesPitch(audio);
      audio.addEventListener('error', () => {
        this.sfxHtmlFailed.add('train');
      });
      this.trainAudio = audio;
    } catch {
      this.sfxHtmlFailed.add('train');
    }
  }

  private ensureHorseGallopAudio() {
    if (this.horseGallopAudio || typeof Audio === 'undefined') return;
    try {
      const audio = new Audio(SFX_URLS.horseGallop);
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0;
      audio.muted = this.muted;
      this.disablePreservesPitch(audio);
      audio.addEventListener('error', () => {
        this.sfxHtmlFailed.add('horseGallop');
      });
      this.horseGallopAudio = audio;
    } catch {
      this.sfxHtmlFailed.add('horseGallop');
    }
  }

  private ensureSfxPool(key: OneShotSfxKey): HTMLAudioElement[] {
    const existing = this.sfxPools.get(key);
    if (existing) return existing;
    if (typeof Audio === 'undefined') return [];

    const poolSize = ONE_SHOT_POOL_SIZES[key];
    const url = SFX_URLS[key];
    const pool: HTMLAudioElement[] = [];

    for (let i = 0; i < poolSize; i++) {
      try {
        const audio = new Audio(url);
        audio.preload = 'auto';
        audio.volume = 0;
        audio.muted = this.muted;
        this.disablePreservesPitch(audio);
        audio.addEventListener('error', () => {
          this.sfxHtmlFailed.add(key);
        });
        pool.push(audio);
      } catch {
        this.sfxHtmlFailed.add(key);
        break;
      }
    }

    this.sfxPools.set(key, pool);
    this.sfxPoolCursor.set(key, 0);
    return pool;
  }

  private canFetchAssets(): boolean {
    if (typeof fetch !== 'function' || typeof window === 'undefined') return false;
    // Skip fetch on file:// standalone builds so Chromium never logs CORS errors; HTMLAudio handles file:// natively
    return window.location?.protocol !== 'file:';
  }

  private decodeBuffer(key: SfxKey, raw: ArrayBuffer) {
    if (!this.ctx || this.decodedBuffers.has(key) || this.decodingKeys.has(key)) return;
    this.decodingKeys.add(key);
    try {
      // Slice so the stored ArrayBuffer remains reusable if decodeAudioData detaches it
      const copy = raw.slice(0);
      this.ctx
        .decodeAudioData(copy)
        .then((decoded) => {
          this.decodedBuffers.set(key, decoded);
          this.decodingKeys.delete(key);
        })
        .catch(() => {
          this.decodingKeys.delete(key);
        });
    } catch {
      this.decodingKeys.delete(key);
    }
  }

  private decodePendingBuffers() {
    if (!this.ctx) return;
    for (const [key, raw] of this.rawBuffers) {
      if (!this.decodedBuffers.has(key)) {
        this.decodeBuffer(key, raw);
      }
    }
    for (const [url, raw] of this.dynamicRawBuffers) {
      if (!this.dynamicDecodedBuffers.has(url)) {
        this.decodeDynamicBuffer(url, raw);
      }
    }
  }

  private decodeDynamicBuffer(url: string, raw: ArrayBuffer) {
    if (!this.ctx || this.dynamicDecodedBuffers.has(url) || this.dynamicDecodingUrls.has(url)) return;
    this.dynamicDecodingUrls.add(url);
    const copy = raw.slice(0);
    this.ctx
      .decodeAudioData(copy)
      .then((decoded) => {
        this.dynamicDecodedBuffers.set(url, decoded);
      })
      .catch(() => {
        // Fallback to HTMLAudioElement if decode fails
      })
      .finally(() => {
        this.dynamicDecodingUrls.delete(url);
      });
  }

  private normalizeAudioUrl(rawUrl: string): string {
    return rawUrl.replace(/^\.\/assets\//i, './Assets/').replace(/ /g, '%20');
  }

  preloadDynamicUrls(urls: string[]): void {
    if (!urls || urls.length === 0) return;
    for (let i = 0; i < urls.length; i++) {
      const rawUrl = urls[i];
      if (!rawUrl) continue;
      const url = this.normalizeAudioUrl(rawUrl);
      if (this.canFetchAssets() && !this.dynamicRawBuffers.has(url) && !this.dynamicFetchingUrls.has(url)) {
        this.dynamicFetchingUrls.add(url);
        fetch(url)
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.arrayBuffer();
          })
          .then((buf) => {
            this.dynamicRawBuffers.set(url, buf);
            if (this.ctx) {
              this.decodeDynamicBuffer(url, buf);
            }
          })
          .catch(() => {
            // Graceful fallback to HTMLAudioElement
          })
          .finally(() => {
            this.dynamicFetchingUrls.delete(url);
          });
      }
      if (!this.dynamicHtmlPool.has(url) && typeof Audio !== 'undefined') {
        try {
          const el = new Audio(url);
          el.preload = 'auto';
          el.muted = this.muted;
          this.dynamicHtmlPool.set(url, el);
        } catch {
          // Ignore Audio creation errors
        }
      }
    }
  }

  playAudioUrl(rawUrl: string, gain = 1.75): number {
    const DEFAULT_CLIP_DURATION = 5.2;
    if (!rawUrl) return DEFAULT_CLIP_DURATION;
    const url = this.normalizeAudioUrl(rawUrl);
    const buf = this.dynamicDecodedBuffers.get(url);
    const existingEl = this.dynamicHtmlPool.get(url);
    const knownDuration =
      buf && Number.isFinite(buf.duration) && buf.duration > 0.2
        ? buf.duration
        : existingEl && Number.isFinite(existingEl.duration) && existingEl.duration > 0.2
        ? existingEl.duration
        : DEFAULT_CLIP_DURATION;
    if (this.muted) return knownDuration;
    const safeGain = Number.isFinite(gain) ? Math.max(0, Math.min(2.2, gain)) : 1.75;
    if (safeGain <= 0.002) return knownDuration;

    // 1. WebAudio decoded buffer (1.75x default voice boost through soft limiter + smooth music ducking!)
    if (this.ctx && this.masterGain && buf) {
      try {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        const now = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(safeGain, now);
        src.connect(g).connect(this.voiceLimiter ?? this.masterGain);
        src.start(now);
        const clipDur =
          Number.isFinite(buf.duration) && buf.duration > 0.2 ? buf.duration : DEFAULT_CLIP_DURATION;
        this.npcVoiceDuckTimer = Math.max(this.npcVoiceDuckTimer, clipDur + 0.6);
        return clipDur;
      } catch {
        // Fall through to HTMLAudio fallback
      }
    }

    // Ensure background WebAudio fetch/decode is kicked off for future plays
    if (this.dynamicRawBuffers.has(url)) {
      if (this.ctx) {
        this.decodeDynamicBuffer(url, this.dynamicRawBuffers.get(url)!);
      }
    } else {
      this.preloadDynamicUrls([url]);
    }

    // 2. HTMLAudioElement fallback (full clear volume + music ducking!)
    let el = existingEl;
    if (!el && typeof Audio !== 'undefined') {
      try {
        el = new Audio(url);
        el.preload = 'auto';
        this.dynamicHtmlPool.set(url, el);
      } catch {
        return knownDuration;
      }
    }
    if (!el) return knownDuration;
    try {
      el.muted = this.muted;
      el.volume = Math.max(0, Math.min(1, Math.min(1, safeGain) * Math.max(this.volume, 0.85)));
      el.currentTime = 0;
      const clipDur =
        Number.isFinite(el.duration) && el.duration > 0.2 ? el.duration : DEFAULT_CLIP_DURATION;
      this.npcVoiceDuckTimer = Math.max(this.npcVoiceDuckTimer, clipDur + 0.6);
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
      return clipDur;
    } catch {
      // Ignore playback restriction
      return knownDuration;
    }
  }

  private fetchAllSfxBuffers(): Promise<void> {
    if (this.fetchStarted || !this.canFetchAssets()) return Promise.resolve();
    this.fetchStarted = true;

    const keys = Object.keys(SFX_URLS) as SfxKey[];
    const tasks = keys.map((key) =>
      fetch(SFX_URLS[key])
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((buf) => {
          this.rawBuffers.set(key, buf);
          if (this.ctx) {
            this.decodeBuffer(key, buf);
          }
        })
        .catch(() => {
          // Graceful fallback to HTMLAudioElement pool / procedural synth
        })
    );

    return Promise.race([
      Promise.all(tasks).then(() => undefined),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 1500);
      }),
    ]);
  }

  /**
   * Plays a preloaded one-shot MP3 via WebAudio (preferred when decoded) or pooled HTMLAudioElement
   * (on file:// standalone or while decoding). Returns false only if the asset failed to load/decode.
   */
  private playSfxOneShot(key: OneShotSfxKey, relativeGain: number, playbackRate = 1.0): boolean {
    if (this.muted) return true;
    const safeGain = Number.isFinite(relativeGain) ? relativeGain : 0;
    const vol = Math.max(0, Math.min(1, safeGain));
    if (vol <= 0.002) return true;
    const safeRate = Number.isFinite(playbackRate) ? playbackRate : 1.0;
    const rate = Math.max(0.45, Math.min(2.0, safeRate));

    // 1. WebAudio AudioBufferSourceNode: sample-accurate overlapping playback & true pitch shift
    const buf = this.decodedBuffers.get(key);
    if (this.ctx && this.masterGain && buf) {
      try {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        const now = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.setValueAtTime(rate, now);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(vol, now);
        src.connect(g).connect(this.masterGain);
        src.start(now);
        return true;
      } catch {
        // Fall through to HTMLAudio pool
      }
    }

    // 2. Pooled HTMLAudioElement: works reliably on file:// Play Red Mesa.html & before decode completes
    if (this.sfxHtmlFailed.has(key)) return false;
    const pool = this.ensureSfxPool(key);
    if (pool.length === 0) return false;

    let chosen: HTMLAudioElement | null = null;
    for (let i = 0; i < pool.length; i++) {
      const candidate = pool[i];
      if (!candidate.error && (candidate.paused || candidate.ended)) {
        chosen = candidate;
        break;
      }
    }
    if (!chosen) {
      const cursor = this.sfxPoolCursor.get(key) ?? 0;
      chosen = pool[cursor % pool.length];
      this.sfxPoolCursor.set(key, (cursor + 1) % pool.length);
    }
    if (!chosen || chosen.error) {
      this.sfxHtmlFailed.add(key);
      return false;
    }

    try {
      this.disablePreservesPitch(chosen);
      chosen.muted = this.muted;
      chosen.volume = Math.max(0, Math.min(1, vol * this.volume));
      // Keep HTMLAudio playbackRate >= 0.5 so Chromium never auto-mutes slow rates
      try {
        chosen.playbackRate = Math.max(0.5, Math.min(2.0, rate));
      } catch {
        // Ignore browser playbackRate limits
      }
      try {
        chosen.currentTime = 0;
      } catch {
        // Ignore seek errors on unbuffered streams
      }
      const p = chosen.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  private startTrainWebLoop(buf: AudioBuffer, initialVol: number, initialRate: number) {
    if (!this.ctx || !this.masterGain || this.trainLoopSource) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.setValueAtTime(initialRate, now);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(Math.max(0, initialVol), now);
      src.connect(gain).connect(this.masterGain);
      src.start(now);
      this.trainLoopSource = src;
      this.trainLoopGain = gain;
    } catch {
      this.stopTrainWebLoop();
    }
  }

  private stopTrainWebLoop() {
    if (this.trainLoopSource) {
      try {
        this.trainLoopSource.stop();
      } catch {
        // Ignore already-stopped source
      }
      try {
        this.trainLoopSource.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.trainLoopSource = null;
    }
    if (this.trainLoopGain) {
      try {
        this.trainLoopGain.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.trainLoopGain = null;
    }
  }

  private startGallopWebLoop(buf: AudioBuffer, initialVol: number, initialRate: number) {
    if (!this.ctx || !this.masterGain || this.gallopLoopSource) return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.setValueAtTime(initialRate, now);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(Math.max(0, initialVol), now);
      src.connect(gain).connect(this.masterGain);
      src.start(now);
      this.gallopLoopSource = src;
      this.gallopLoopGain = gain;
    } catch {
      this.stopGallopWebLoop();
    }
  }

  private stopGallopWebLoop() {
    if (this.gallopLoopSource) {
      try {
        this.gallopLoopSource.stop();
      } catch {
        // Ignore already-stopped source
      }
      try {
        this.gallopLoopSource.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.gallopLoopSource = null;
    }
    if (this.gallopLoopGain) {
      try {
        this.gallopLoopGain.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.gallopLoopGain = null;
    }
  }

  /**
   * Pre-buffers soundtrack, locomotive, weapon, and horse audio assets during the loading screen
   * so entering the world, firing weapons, galloping, or approaching a train never causes an audio hitch.
   */
  preloadAssets(): Promise<void> {
    this.ensureMainMenuMusic();
    this.ensureAmbientMusic();
    this.ensureTrainAudio();
    this.ensureHorseGallopAudio();

    const oneShotKeys = Object.keys(ONE_SHOT_POOL_SIZES) as OneShotSfxKey[];
    const primaryOneShots: HTMLAudioElement[] = [];
    for (const key of oneShotKeys) {
      const pool = this.ensureSfxPool(key);
      if (pool.length > 0) primaryOneShots.push(pool[0]);
    }

    const elements = [
      this.mainMenuMusic,
      this.ambientMusic,
      this.trainAudio,
      this.horseGallopAudio,
      ...primaryOneShots,
    ].filter((a): a is HTMLAudioElement => a !== null);

    const waitReady = (el: HTMLAudioElement) =>
      new Promise<void>((resolve) => {
        if (el.readyState >= 2) {
          resolve();
          return;
        }
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          el.removeEventListener('canplay', done);
          el.removeEventListener('loadeddata', done);
          el.removeEventListener('error', done);
          resolve();
        };
        el.addEventListener('canplay', done, { once: true });
        el.addEventListener('loadeddata', done, { once: true });
        el.addEventListener('error', done, { once: true });
        try {
          el.load();
        } catch {
          done();
        }
        // Cap audio pre-buffer wait so offline/restricted browsers never stall loading
        window.setTimeout(done, 1200);
      });

    const htmlPreload =
      elements.length > 0 ? Promise.all(elements.map(waitReady)).then(() => undefined) : Promise.resolve();
    const webPreload = this.fetchAllSfxBuffers();

    return Promise.all([htmlPreload, webPreload]).then(() => undefined);
  }

  /**
   * Drives realistic looping `assets/train.mp3` audio with smooth distance attenuation AND
   * velocity-matched tempo + pitch scaling (0.42 station crawl -> 1.18 express speed),
   * cleanly fading to silence when stopped (`speedRatio < 0.015`).
   */
  updateTrainAudio(
    dt: number,
    distanceToPlayer: number,
    speedRatio: number,
    boarded: boolean,
    isPlaying: boolean
  ) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.25, dt) : 0;
    const safeDist = Number.isFinite(distanceToPlayer) ? Math.max(0, distanceToPlayer) : 99999;
    const safeSpeedRatio = Number.isFinite(speedRatio) ? speedRatio : 0;

    const maxHearDist = 560;
    const clampedSpeed = Math.max(0, Math.min(1.5, safeSpeedRatio));
    const isMoving = clampedSpeed >= 0.015;
    const withinRange = isPlaying && !this.muted && (boarded || safeDist < maxHearDist);
    const shouldSound = withinRange && isMoving;

    const distAtten = boarded
      ? 0.92
      : Math.pow(Math.max(0, 1 - safeDist / maxHearDist), 1.75);

    // Smoothly ramp from silence at speedRatio <= 0.015 up to full express rumble
    let speedFactor = 0;
    if (isMoving) {
      const normSpeed = Math.min(1, (clampedSpeed - 0.015) / 0.985);
      speedFactor = Math.min(1, Math.pow(normSpeed, 0.55) * 0.92 + 0.08 * Math.min(1, normSpeed * 8));
    }

    const targetRelVol = shouldSound ? Math.max(0, Math.min(1, 0.88 * distAtten * speedFactor)) : 0;
    const fadeSpeed = shouldSound ? 4.5 : 5.8;
    if (!Number.isFinite(this.trainCurrentVol)) this.trainCurrentVol = 0;
    this.trainCurrentVol += (targetRelVol - this.trainCurrentVol) * Math.min(1, safeDt * fadeSpeed);
    if (!shouldSound && this.trainCurrentVol < 0.002) {
      this.trainCurrentVol = 0;
    }

    // Scale both tempo AND pitch smoothly with locomotive speed (0.42 station crawl -> 1.18 express)
    const rateNorm = Math.min(1.15, clampedSpeed);
    const targetRate = Math.max(0.42, Math.min(1.32, 0.42 + rateNorm * 0.76));
    if (!Number.isFinite(this.trainCurrentRate)) this.trainCurrentRate = targetRate;
    this.trainCurrentRate += (targetRate - this.trainCurrentRate) * Math.min(1, safeDt * 6.5);

    // Prefer WebAudio AudioBufferSourceNode when decoded & running for artifact-free pitch/tempo shift
    const webBuf =
      this.ctx && this.masterGain && this.ctx.state === 'running'
        ? this.decodedBuffers.get('train')
        : undefined;

    if (webBuf && this.ctx) {
      // Ensure HTMLAudio fallback is silent & paused so it never double-plays
      if (this.trainAudio && !this.trainAudio.paused) {
        this.trainAudio.volume = 0;
        this.trainAudio.pause();
      }

      if (shouldSound || this.trainCurrentVol > 0.002) {
        if (!this.trainLoopSource) {
          this.startTrainWebLoop(webBuf, this.trainCurrentVol, this.trainCurrentRate);
        }
        if (this.trainLoopSource && this.trainLoopGain) {
          const now = this.ctx.currentTime;
          this.trainLoopGain.gain.setTargetAtTime(this.trainCurrentVol, now, 0.06);
          this.trainLoopSource.playbackRate.setTargetAtTime(targetRate, now, 0.085);
        }
      } else if (this.trainLoopSource) {
        this.stopTrainWebLoop();
      }
      return;
    }

    // Fallback to HTMLAudioElement (file:// Play Red Mesa.html or prior to WebAudio decode)
    if (this.trainLoopSource) {
      this.stopTrainWebLoop();
    }
    this.ensureTrainAudio();
    if (!this.trainAudio || this.sfxHtmlFailed.has('train')) return;

    this.disablePreservesPitch(this.trainAudio);

    if (shouldSound && this.trainAudio.paused) {
      const p = this.trainAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }

    this.trainAudio.volume = Math.max(0, Math.min(1, this.trainCurrentVol * this.volume));
    this.trainAudio.muted = this.muted;

    // Keep HTMLAudio playbackRate >= 0.5 so Chromium never auto-mutes slow station crawls
    const htmlRate = Math.max(0.5, Math.min(1.32, this.trainCurrentRate));
    if (Math.abs(this.trainAudio.playbackRate - htmlRate) > 0.012) {
      try {
        this.trainAudio.playbackRate = htmlRate;
      } catch {
        // Ignore browser playbackRate limits
      }
    }

    if (!shouldSound && this.trainCurrentVol <= 0.003 && !this.trainAudio.paused) {
      this.trainAudio.pause();
    }
  }

  /**
   * Smoothly loops `assets/horsegallop.mp3` when the horse is galloping/cantering on land
   * (`active && !isSwimming && speed > 4.5`), scaling volume and playbackRate (`0.78..1.25`)
   * with speed, and cleanly fading/pausing when walking slowly, stopped, swimming, paused, or in main menu.
   */
  updateHorseGallop(
    dt: number,
    speed: number,
    maxSpeed: number,
    active: boolean,
    isSwimming = false
  ) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.25, dt) : 0;
    const absSpeed = Number.isFinite(speed) ? Math.abs(speed) : 0;
    const safeMaxSpeed = Number.isFinite(maxSpeed) ? maxSpeed : 21.8;
    const shouldGallop = active && !this.muted && !isSwimming && absSpeed > 4.5;
    const effectiveMax = Math.max(8, safeMaxSpeed);
    const gallopT = Math.max(0, Math.min(1, (absSpeed - 4.5) / Math.max(1, effectiveMax - 4.5)));

    const targetRelVol = shouldGallop
      ? Math.max(0, Math.min(1, (0.28 + 0.62 * Math.pow(gallopT, 0.7)) * 0.72))
      : 0;
    const fadeSpeed = shouldGallop ? 7.5 : 9.5;
    if (!Number.isFinite(this.gallopCurrentVol)) this.gallopCurrentVol = 0;
    this.gallopCurrentVol += (targetRelVol - this.gallopCurrentVol) * Math.min(1, safeDt * fadeSpeed);
    if (!shouldGallop && this.gallopCurrentVol < 0.003) {
      this.gallopCurrentVol = 0;
    }

    const targetRate = 0.78 + gallopT * (1.25 - 0.78);
    if (!Number.isFinite(this.gallopCurrentRate)) this.gallopCurrentRate = targetRate;
    this.gallopCurrentRate += (targetRate - this.gallopCurrentRate) * Math.min(1, safeDt * 8.0);

    const webBuf =
      this.ctx && this.masterGain && this.ctx.state === 'running'
        ? this.decodedBuffers.get('horseGallop')
        : undefined;

    if (webBuf && this.ctx) {
      if (this.horseGallopAudio && !this.horseGallopAudio.paused) {
        this.horseGallopAudio.volume = 0;
        this.horseGallopAudio.pause();
      }

      if (shouldGallop || this.gallopCurrentVol > 0.003) {
        if (!this.gallopLoopSource) {
          this.startGallopWebLoop(webBuf, this.gallopCurrentVol, this.gallopCurrentRate);
        }
        if (this.gallopLoopSource && this.gallopLoopGain) {
          const now = this.ctx.currentTime;
          this.gallopLoopGain.gain.setTargetAtTime(this.gallopCurrentVol, now, 0.05);
          this.gallopLoopSource.playbackRate.setTargetAtTime(targetRate, now, 0.075);
        }
      } else if (this.gallopLoopSource) {
        this.stopGallopWebLoop();
      }
      return;
    }

    // Fallback to HTMLAudioElement (file:// standalone or before WebAudio decode)
    if (this.gallopLoopSource) {
      this.stopGallopWebLoop();
    }
    this.ensureHorseGallopAudio();
    if (!this.horseGallopAudio || this.sfxHtmlFailed.has('horseGallop')) return;

    this.disablePreservesPitch(this.horseGallopAudio);

    if (shouldGallop && this.horseGallopAudio.paused) {
      const p = this.horseGallopAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }

    this.horseGallopAudio.volume = Math.max(0, Math.min(1, this.gallopCurrentVol * this.volume));
    this.horseGallopAudio.muted = this.muted;

    if (Math.abs(this.horseGallopAudio.playbackRate - this.gallopCurrentRate) > 0.012) {
      try {
        this.horseGallopAudio.playbackRate = Math.max(0.5, Math.min(1.35, this.gallopCurrentRate));
      } catch {
        // Ignore browser playbackRate limits
      }
    }

    if (!shouldGallop && this.gallopCurrentVol <= 0.003 && !this.horseGallopAudio.paused) {
      this.horseGallopAudio.pause();
    }
  }

  setMainMenuMusicActive(active: boolean) {
    this.menuMusicShouldPlay = active;
    if (active) {
      this.tryPlayMainMenuMusic();
    }
  }

  setAmbientMusicActive(active: boolean) {
    this.musicShouldPlay = active;
    if (active) {
      this.tryPlayAmbientMusic();
    }
  }

  unlock() {
    this.ensureMainMenuMusic();
    this.ensureAmbientMusic();
    this.tryPlayMainMenuMusic();
    this.tryPlayAmbientMusic();
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.decodePendingBuffers();
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      // Soft limiter for boosted NPC dialogue voices so they cut clearly above music without clipping
      try {
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -4;
        comp.knee.value = 12;
        comp.ratio.value = 4;
        comp.attack.value = 0.004;
        comp.release.value = 0.12;
        comp.connect(this.masterGain);
        this.voiceLimiter = comp;
      } catch {
        this.voiceLimiter = null;
      }

      // Shared 2-second noise buffer for wind, hooves, shotgun blasts, water splashes, fallbacks
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.08 * white) / 1.08;
        data[i] = white * 0.5 + lastOut * 1.4;
      }

      // Continuous frontier canyon wind bed
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffer;
      windSrc.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 340;
      this.windFilter.Q.value = 1.6;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.05;
      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSrc.start();

      // Continuous Dead Eye warm sub-bass drone (muted unless Dead Eye active)
      const droneOsc = this.ctx.createOscillator();
      droneOsc.type = 'sine';
      droneOsc.frequency.value = 54;
      this.deadEyeGain = this.ctx.createGain();
      this.deadEyeGain.gain.value = 0;
      droneOsc.connect(this.deadEyeGain);
      this.deadEyeGain.connect(this.masterGain);
      droneOsc.start();

      // Decode any MP3 buffers pre-fetched during loading (or kick off fetch if not yet started)
      if (!this.fetchStarted) {
        this.fetchAllSfxBuffers().catch(() => {});
      }
      this.decodePendingBuffers();
    } catch {
      // Ignore Web Audio restriction errors
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
    }
    if (this.mainMenuMusic) {
      this.mainMenuMusic.muted = m;
    }
    if (this.ambientMusic) {
      this.ambientMusic.muted = m;
    }
    if (this.trainAudio) {
      this.trainAudio.muted = m;
    }
    if (this.horseGallopAudio) {
      this.horseGallopAudio.muted = m;
    }
    for (const pool of this.sfxPools.values()) {
      for (const el of pool) {
        el.muted = m;
      }
    }
    for (const el of this.dynamicHtmlPool.values()) {
      el.muted = m;
    }
  }

  setVolume(v: number) {
    if (!Number.isFinite(v)) return;
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
    if (this.mainMenuMusic && this.menuMusicShouldPlay && !this.muted) {
      this.menuMusicCurrentVol = Math.max(0, Math.min(1, this.volume * this.musicVolume * 0.72));
      this.mainMenuMusic.volume = this.menuMusicCurrentVol;
    }
    if (this.ambientMusic && this.musicShouldPlay && !this.muted) {
      this.musicCurrentVol = Math.max(0, Math.min(1, this.volume * this.musicVolume * 0.65));
      this.ambientMusic.volume = this.musicCurrentVol;
    }
    if (this.trainAudio && !this.trainAudio.paused && !this.muted) {
      this.trainAudio.volume = Math.max(0, Math.min(1, this.trainCurrentVol * this.volume));
    }
    if (this.horseGallopAudio && !this.horseGallopAudio.paused && !this.muted) {
      this.horseGallopAudio.volume = Math.max(0, Math.min(1, this.gallopCurrentVol * this.volume));
    }
  }

  setMusicVolume(v: number) {
    if (!Number.isFinite(v)) return;
    this.musicVolume = Math.max(0, Math.min(1, v));
    if (this.mainMenuMusic && this.menuMusicShouldPlay && !this.muted) {
      this.menuMusicCurrentVol = Math.max(0, Math.min(1, this.volume * this.musicVolume * 0.72));
      this.mainMenuMusic.volume = this.menuMusicCurrentVol;
    }
    if (this.ambientMusic && this.musicShouldPlay && !this.muted) {
      this.musicCurrentVol = Math.max(0, Math.min(1, this.volume * this.musicVolume * 0.65));
      this.ambientMusic.volume = this.musicCurrentVol;
    }
  }

  updateAmbience(
    dt: number,
    elapsed: number,
    deadEyeActive: boolean,
    speedRatio: number,
    nearCampfire: boolean,
    isRoaming = true,
    nearSaloonPiano = false,
    isMainMenu = false
  ) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.25, dt) : 0;
    const safeElapsed = Number.isFinite(elapsed) ? elapsed : 0;
    const safeSpeedRatio = Number.isFinite(speedRatio) ? Math.max(0, Math.min(2, speedRatio)) : 0;

    // 1. Looping Main Menu Theme — plays on the Main Menu & fades out slowly once the player enters the game!
    this.menuMusicShouldPlay = isMainMenu;
    this.ensureMainMenuMusic();
    if (this.mainMenuMusic) {
      if (isMainMenu && this.mainMenuMusic.paused && !this.muted) {
        this.tryPlayMainMenuMusic();
      }
      const targetMenuVol =
        isMainMenu && !this.muted
          ? Math.max(0, Math.min(1, this.volume * this.musicVolume * 0.72))
          : 0;
      // Gentle swell on menu (dt * 0.9), slow cinematic fade-out (~5-6s) when entering the world (dt * 0.36)!
      const menuFadeRate = Math.min(1, safeDt * (isMainMenu ? 0.9 : 0.36));
      this.menuMusicCurrentVol += (targetMenuVol - this.menuMusicCurrentVol) * menuFadeRate;
      this.mainMenuMusic.volume = Math.max(0, Math.min(1, this.menuMusicCurrentVol));
      if (!isMainMenu && this.menuMusicCurrentVol < 0.003 && !this.mainMenuMusic.paused) {
        this.mainMenuMusic.pause();
        this.mainMenuMusic.currentTime = 0;
        this.menuMusicCurrentVol = 0;
      }
    }

    if (this.npcVoiceDuckTimer > 0) {
      this.npcVoiceDuckTimer = Math.max(0, this.npcVoiceDuckTimer - safeDt);
    }

    // 2. Smoothly fade in and duck the looping "Walk in the Wild" open-world ambient soundtrack!
    this.musicShouldPlay = isRoaming;
    this.ensureAmbientMusic();
    if (this.ambientMusic) {
      if (isRoaming && this.ambientMusic.paused && !this.muted) {
        this.tryPlayAmbientMusic();
      }
      const voiceDuck = this.npcVoiceDuckTimer > 0 ? 0.22 : 1.0;
      const baseDuck = !isRoaming ? 0 : deadEyeActive ? 0.28 : nearSaloonPiano ? 0.24 : 1.0;
      const duckFactor = baseDuck * voiceDuck;
      const targetMusicVol = this.muted ? 0 : Math.max(0, Math.min(1, this.volume * this.musicVolume * 0.65 * duckFactor));
      // Fast duck down when NPC speaks (dt * 6.0), smooth recovery when speech finishes!
      const crossingFromMenu = isRoaming && this.menuMusicCurrentVol > 0.02;
      const duckingDown = this.npcVoiceDuckTimer > 0 && targetMusicVol < this.musicCurrentVol;
      const fadeRate = Math.min(1, safeDt * (duckingDown ? 6.0 : crossingFromMenu ? 0.38 : isRoaming ? 1.15 : 0.85));
      this.musicCurrentVol += (targetMusicVol - this.musicCurrentVol) * fadeRate;
      this.ambientMusic.volume = Math.max(0, Math.min(1, this.musicCurrentVol));
      if (!isRoaming && this.musicCurrentVol < 0.004 && !this.ambientMusic.paused) {
        this.ambientMusic.pause();
      }
    }

    if (!this.ctx || !this.windGain || !this.windFilter || !this.deadEyeGain) return;
    const now = this.ctx.currentTime;

    // Modulate wind with ride speed & natural gusts
    const gust = 0.5 + 0.5 * Math.sin(safeElapsed * 0.27) * Math.cos(safeElapsed * 0.13);
    const targetWindGain = deadEyeActive ? 0.015 : 0.032 + gust * 0.032 + safeSpeedRatio * 0.05;
    const targetWindFreq = deadEyeActive ? 160 : 280 + gust * 220 + safeSpeedRatio * 280;
    this.windGain.gain.setTargetAtTime(targetWindGain, now, 0.18);
    this.windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.2);

    // Dead Eye sub drone + rhythmic heartbeat
    this.deadEyeGain.gain.setTargetAtTime(deadEyeActive ? 0.14 : 0, now, 0.12);
    if (deadEyeActive) {
      this.heartbeatTimer -= safeDt;
      if (this.heartbeatTimer <= 0) {
        this.playHeartbeat();
        this.heartbeatTimer = 0.88;
      }
    } else {
      this.heartbeatTimer = 0;
    }

    // Occasional campfire crackle near Cinder Ridge Camp
    if (nearCampfire && !deadEyeActive && Math.random() < safeDt * 4.5) {
      this.playCampfirePop();
    }
  }

  playHoofbeat(surface: SurfaceType, intensity = 0.8) {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const gainScale = Math.min(1.2, intensity) * 0.22;

    if (surface === 'water') {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1150 + Math.random() * 450, now);
      filt.Q.value = 1.1;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainScale * 0.9, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      src.connect(filt).connect(g).connect(this.masterGain);
      src.start(now, Math.random() * 1.2, 0.2);
      return;
    }

    // Low hoof thud
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    const baseFreq = surface === 'wood' ? 195 : surface === 'rock' ? 245 : surface === 'grass' ? 92 : 128;
    osc.type = surface === 'wood' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(baseFreq * (0.9 + Math.random() * 0.2), now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.08);
    og.gain.setValueAtTime(gainScale * (surface === 'wood' ? 0.95 : 0.72), now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(og).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.095);

    // Grit / clop transient
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = surface === 'rock' ? 1750 : surface === 'wood' ? 920 : 620;
    filt.Q.value = 2.0;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(gainScale * 0.55, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    src.connect(filt).connect(ng).connect(this.masterGain);
    src.start(now, Math.random() * 1.2, 0.08);
  }

  /**
   * Plays `rifleandpistol.mp3` with subtle weapon-specific pitch tuning for all revolvers, pistols,
   * and rifles (supporting clean overlapping shots), while retaining the booming 12-gauge scattergun
   * blast for the Coach Shotgun.
   */
  playGunshot(isEnemy = false, isDeadEye = false, weaponId?: WeaponId | (string & {})) {
    if (this.muted) return;

    const weaponKey = weaponId as string | undefined;
    const isShotgun = weaponKey === 'coach_shotgun' || weaponKey === 'shotgun';
    if (isShotgun) {
      this.playShotgunBlast(isEnemy, isDeadEye);
      return;
    }

    let baseRate = 1.04;
    if (isEnemy) {
      baseRate = 0.92 + Math.random() * 0.13;
    } else if (weaponKey === 'schofield') {
      baseRate = 1.06;
    } else if (weaponKey === 'volcanic') {
      baseRate = 1.0;
    } else if (weaponKey === 'winchester' || weaponKey === 'carbine' || weaponKey === 'repeater') {
      baseRate = 0.94;
    } else if (weaponKey === 'sniper') {
      baseRate = 0.82;
    }

    if (isDeadEye) {
      baseRate *= 0.68;
    }

    // Subtle organic jitter so rapid bursts feel alive
    const rate = Math.max(0.5, baseRate * (0.97 + Math.random() * 0.06));
    const gain = isEnemy ? 0.38 : isDeadEye ? 0.86 : 0.94;

    if (this.playSfxOneShot('gunshot', gain, rate)) {
      return;
    }

    // Procedural fallback only if `rifleandpistol.mp3` fails to load/decode
    this.playGunshotSynthFallback(isEnemy, isDeadEye);
  }

  private playShotgunBlast(isEnemy: boolean, isDeadEye: boolean) {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = isEnemy ? 0.34 : 0.82;

    // Deep 12-gauge chest-rattling breech boom
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isDeadEye ? 92 : 138, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.24);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(vol * 1.05, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(og).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);

    // Wide scattergun blast wave + booming canyon echo tail
    const blastSrc = this.ctx.createBufferSource();
    blastSrc.buffer = this.noiseBuffer;
    const lowFilt = this.ctx.createBiquadFilter();
    lowFilt.type = 'lowpass';
    lowFilt.frequency.setValueAtTime(isDeadEye ? 1150 : isEnemy ? 1900 : 4600, now);
    lowFilt.frequency.exponentialRampToValueAtTime(240, now + 0.58);
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(vol * 1.1, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.64);
    blastSrc.connect(lowFilt).connect(bg).connect(this.masterGain);
    blastSrc.start(now, Math.random() * 0.6, 0.68);

    // Crisp mid-band barrel snap
    const snapSrc = this.ctx.createBufferSource();
    snapSrc.buffer = this.noiseBuffer;
    const midFilt = this.ctx.createBiquadFilter();
    midFilt.type = 'bandpass';
    midFilt.frequency.setValueAtTime(isDeadEye ? 620 : 1250, now);
    midFilt.Q.value = 0.9;
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(vol * 0.72, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    snapSrc.connect(midFilt).connect(sg).connect(this.masterGain);
    snapSrc.start(now, Math.random() * 0.8, 0.18);
  }

  private playGunshotSynthFallback(distant: boolean, deadEye: boolean) {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = distant ? 0.24 : 0.58;

    // Punchy breech thump
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(deadEye ? 110 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(vol * 0.9, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(og).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);

    // Sharp powder crack + canyon echo tail
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(deadEye ? 950 : distant ? 1500 : 3800, now);
    filt.frequency.exponentialRampToValueAtTime(340, now + 0.42);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(vol, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    src.connect(filt).connect(ng).connect(this.masterGain);
    src.start(now, Math.random() * 0.8, 0.5);
  }

  playDeadEyeMark() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playDeadEyeEnter() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.32);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  /**
   * Plays `revolverreload.mp3` for revolver/sidearm reloads (`schofield`, `volcanic`, or default),
   * and clean mechanical metallic reload sounds for long guns (`coach_shotgun`, `winchester`).
   */
  playReload(weaponId?: WeaponId | (string & {})) {
    if (this.muted) return;

    const weaponKey = weaponId as string | undefined;
    const isSidearm = !weaponKey || weaponKey === 'schofield' || weaponKey === 'volcanic';

    if (isSidearm) {
      const rate = weaponKey === 'volcanic' ? 0.94 : 1.0;
      if (this.playSfxOneShot('reload', 0.84, rate)) {
        return;
      }
      // Procedural revolver fallback only if `revolverreload.mp3` fails to load/decode
      this.playRevolverReloadSynthFallback();
      return;
    }

    if (weaponKey === 'coach_shotgun' || weaponKey === 'shotgun') {
      this.playShotgunReloadSynth();
      return;
    }

    this.playRepeaterReloadSynth();
  }

  private playRevolverReloadSynthFallback() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 6; i++) {
      const t = now + i * 0.14;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1100 + i * 75, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.07, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.045);
    }
  }

  private playShotgunReloadSynth() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Break-open latch clack, two heavy 12-gauge shell insertions, and crisp barrel lock snap
    const cues: Array<{ t: number; freq: number; endFreq: number; dur: number; vol: number; type: OscillatorType }> = [
      { t: 0.0, freq: 620, endFreq: 240, dur: 0.06, vol: 0.14, type: 'triangle' },
      { t: 0.12, freq: 310, endFreq: 160, dur: 0.08, vol: 0.15, type: 'sine' },
      { t: 0.42, freq: 440, endFreq: 210, dur: 0.07, vol: 0.16, type: 'triangle' },
      { t: 0.68, freq: 470, endFreq: 220, dur: 0.07, vol: 0.16, type: 'triangle' },
      { t: 1.02, freq: 880, endFreq: 340, dur: 0.065, vol: 0.18, type: 'square' },
    ];
    for (const c of cues) {
      const t = now + c.t;
      const osc = this.ctx.createOscillator();
      osc.type = c.type;
      osc.frequency.setValueAtTime(c.freq, t);
      osc.frequency.exponentialRampToValueAtTime(c.endFreq, t + c.dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(c.vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + c.dur + 0.01);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + c.dur + 0.02);
    }
  }

  private playRepeaterReloadSynth() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Brisk brass side-gate shell clicks followed by crisp lever-action chambering clack-clack
    for (let i = 0; i < 4; i++) {
      const t = now + i * 0.16;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(980 + i * 55, t);
      osc.frequency.exponentialRampToValueAtTime(420, t + 0.045);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.055);
    }
    // Lever rack down & snap back up
    for (const [offset, fStart, fEnd] of [
      [0.74, 720, 320],
      [0.88, 1280, 560],
    ] as const) {
      const t = now + offset;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(fStart, t);
      osc.frequency.exponentialRampToValueAtTime(fEnd, t + 0.055);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.1, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.065);
    }
  }

  playWhistle() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1580, now);
    osc.frequency.linearRampToValueAtTime(2120, now + 0.14);
    osc.frequency.linearRampToValueAtTime(1740, now + 0.28);
    osc.frequency.linearRampToValueAtTime(2280, now + 0.44);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.04);
    g.gain.setValueAtTime(0.16, now + 0.36);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.54);
  }

  /**
   * Plays realistic `assets/horseneigh.mp3` with slight natural pitch variation
   * (falling back to procedural synth only if the asset fails to load/decode).
   */
  playHorseWhinny() {
    if (this.muted) return;
    const rate = 0.94 + Math.random() * 0.12;
    if (this.playSfxOneShot('horseNeigh', 0.82, rate)) {
      return;
    }
    this.playHorseSnort();
  }

  playHorseNeigh() {
    this.playHorseWhinny();
  }

  playHorseSnort() {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(480, now);
    filt.frequency.linearRampToValueAtTime(260, now + 0.25);
    filt.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(filt).connect(g).connect(this.masterGain);
    src.start(now, 0.2, 0.3);
  }

  playDuelBell() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [330, 662, 995];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(f === 330 ? 0.25 : 0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.8);
      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 1.85);
    }
  }

  playThunder() {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(160, now);
    filt.frequency.exponentialRampToValueAtTime(48, now + 2.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.22);
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.6);
    src.connect(filt).connect(g).connect(this.masterGain);
    src.start(now, Math.random() * 0.4, 2.7);
  }

  playTrainChug(distance: number) {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const atten = Math.max(0, 1 - distance / 220);
    if (atten <= 0.02) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 340 + atten * 240;
    filt.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16 * atten * atten, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(filt).connect(g).connect(this.masterGain);
    src.start(now, Math.random() * 1.2, 0.18);
  }

  /**
   * Plays pressurized steam hiss (`assets/train hiss.mp3`) with distance attenuation
   * for braking, station arrival, and periodic idle steam release.
   */
  playTrainHiss(distanceToPlayer: number, boarded = false) {
    if (this.muted) return;
    const safeDist = Number.isFinite(distanceToPlayer) ? Math.max(0, distanceToPlayer) : 99999;
    const maxHearDist = 340;
    const atten = boarded
      ? 0.86
      : Math.pow(Math.max(0, 1 - safeDist / maxHearDist), 1.6);
    if (!boarded && atten <= 0.02) return;

    const rate = 0.94 + Math.random() * 0.12;
    if (this.playSfxOneShot('trainHiss', atten * 0.8, rate)) {
      return;
    }

    // Procedural pressurized steam hiss fallback only if `train hiss.mp3` fails to load/decode
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'highpass';
    filt.frequency.setValueAtTime(1600, now);
    filt.frequency.exponentialRampToValueAtTime(900, now + 0.95);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22 * atten, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    src.connect(filt).connect(g).connect(this.masterGain);
    src.start(now, Math.random() * 0.5, 1.1);
  }

  /**
   * Plays realistic locomotive whistle (`assets/train whistle.mp3`) with distance attenuation,
   * falling back to the multi-chime synth only if the MP3 fails to load/decode.
   */
  playTrainWhistle(distanceToPlayer: number, boarded = false) {
    if (this.muted) return;
    const safeDist = Number.isFinite(distanceToPlayer) ? Math.max(0, distanceToPlayer) : 99999;
    const maxHearDist = 680;
    const atten = boarded
      ? 0.92
      : Math.pow(Math.max(0, 1 - safeDist / maxHearDist), 1.45);
    if (!boarded && atten <= 0.02) return;

    const rate = 0.98 + Math.random() * 0.04;
    if (this.playSfxOneShot('trainWhistle', atten * 0.9, rate)) {
      return;
    }

    // Procedural multi-chime fallback only if `train whistle.mp3` fails to load/decode
    if (!this.ctx || !this.masterGain) return;
    const synthAtten = boarded ? 0.95 : Math.max(0.05, 1 - safeDist / 320);
    const now = this.ctx.currentTime;
    const freqs = [311.13, 392.0, 466.16];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f * 0.98, now);
      osc.frequency.linearRampToValueAtTime(f, now + 0.12);
      osc.frequency.setValueAtTime(f, now + 1.15);
      osc.frequency.linearRampToValueAtTime(f * 0.96, now + 1.65);
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 1100;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.08 * synthAtten, now + 0.14);
      g.gain.setValueAtTime(0.075 * synthAtten, now + 1.1);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.75);
      osc.connect(filt).connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 1.8);
    }
  }

  private pianoStep = 0;

  playSaloonPianoNote() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Authentic honky-tonk Western saloon ragtime progression (C major / G7 / A7 / D7)
    const bassNotes = [130.81, 196.0, 146.83, 196.0, 130.81, 164.81, 174.61, 196.0];
    const melodyNotes = [523.25, 659.25, 587.33, 783.99, 659.25, 523.25, 587.33, 659.25, 783.99, 659.25, 587.33, 523.25];
    const step = this.pianoStep++;

    const voicePianoDuck = this.npcVoiceDuckTimer > 0 ? 0.22 : 1.0;
    const playKey = (freq: number, vol: number, detuneCents: number) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = detuneCents;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(Math.max(0.002, vol * voicePianoDuck), now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.36);
    };

    // Slight honky-tonk upright piano detune for unmistakable 1899 saloon vibe!
    if (step % 2 === 0) {
      const bf = bassNotes[(step >> 1) % bassNotes.length];
      playKey(bf, 0.075, -6);
      playKey(bf * 2, 0.045, 7);
    }
    const mf = melodyNotes[step % melodyNotes.length];
    playKey(mf, 0.065, 9);
    playKey(mf, 0.04, -8);
  }

  playWesternChord() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // D minor frontier guitar strum (D3, A3, D4, F4)
    const notes = [146.83, 220.0, 293.66, 349.23];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const filt = this.ctx!.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(1600, t);
      filt.frequency.exponentialRampToValueAtTime(380, t + 1.4);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
      osc.connect(filt).connect(g).connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 1.65);
    });
  }

  private playHeartbeat() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (const offset of [0, 0.21]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(64, now + offset);
      osc.frequency.exponentialRampToValueAtTime(36, now + offset + 0.13);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(offset === 0 ? 0.26 : 0.18, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.15);
      osc.connect(g).connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.16);
    }
  }

  playNpcVoiceLine(id: 'ask_gun_store'): void {
    if (this.muted) return;
    if (id === 'ask_gun_store') {
      this.playAudioUrl(SFX_URLS.npcAskGunStore);
    }
  }

  playPunch(hit: boolean) {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    // Crisp leather-glove air whoosh
    const whooshSrc = this.ctx.createBufferSource();
    whooshSrc.buffer = this.noiseBuffer;
    const whooshFilt = this.ctx.createBiquadFilter();
    whooshFilt.type = 'bandpass';
    whooshFilt.Q.value = 1.6;
    whooshFilt.frequency.setValueAtTime(280, now);
    whooshFilt.frequency.exponentialRampToValueAtTime(920, now + 0.045);
    whooshFilt.frequency.exponentialRampToValueAtTime(210, now + 0.13);
    const whooshGain = this.ctx.createGain();
    whooshGain.gain.setValueAtTime(0.001, now);
    whooshGain.gain.linearRampToValueAtTime(hit ? 0.14 : 0.2, now + 0.028);
    whooshGain.gain.exponentialRampToValueAtTime(0.001, now + 0.135);
    whooshSrc.connect(whooshFilt).connect(whooshGain).connect(this.masterGain);
    whooshSrc.start(now, Math.random() * 0.8, 0.14);

    if (hit) {
      // Meaty Western fist-impact thud + leather crack
      const thudOsc = this.ctx.createOscillator();
      thudOsc.type = 'triangle';
      thudOsc.frequency.setValueAtTime(145 + Math.random() * 18, now + 0.012);
      thudOsc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      const thudGain = this.ctx.createGain();
      thudGain.gain.setValueAtTime(0.46, now + 0.012);
      thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      thudOsc.connect(thudGain).connect(this.masterGain);
      thudOsc.start(now + 0.012);
      thudOsc.stop(now + 0.17);

      const slapSrc = this.ctx.createBufferSource();
      slapSrc.buffer = this.noiseBuffer;
      const slapFilt = this.ctx.createBiquadFilter();
      slapFilt.type = 'lowpass';
      slapFilt.frequency.setValueAtTime(1350, now + 0.01);
      slapFilt.frequency.exponentialRampToValueAtTime(240, now + 0.09);
      const slapGain = this.ctx.createGain();
      slapGain.gain.setValueAtTime(0.38, now + 0.01);
      slapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      slapSrc.connect(slapFilt).connect(slapGain).connect(this.masterGain);
      slapSrc.start(now + 0.01, Math.random() * 0.9, 0.1);
    }
  }

  /** Crisp filtered water plop & spray splash for bullets hitting Hollow Creek or wading/swimming */
  playWaterSplash(intensity = 1.0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const safeInt = Number.isFinite(intensity) ? Math.max(0.2, Math.min(2.0, intensity)) : 1.0;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const now = this.ctx.currentTime;

    // 1. Acoustic water-cavity bubble "plop" (fast upward pitch blip)
    const plopOsc = this.ctx.createOscillator();
    plopOsc.type = 'sine';
    const baseFreq = 190 + Math.random() * 65;
    plopOsc.frequency.setValueAtTime(baseFreq, now);
    plopOsc.frequency.exponentialRampToValueAtTime(baseFreq * 2.65, now + 0.065);
    const plopGain = this.ctx.createGain();
    plopGain.gain.setValueAtTime(0.001, now);
    plopGain.gain.linearRampToValueAtTime(0.24 * safeInt, now + 0.009);
    plopGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    plopOsc.connect(plopGain).connect(this.masterGain);
    plopOsc.start(now);
    plopOsc.stop(now + 0.095);

    // 2. Band-passed spray burst sweeping from sharp droplet hiss down into settling water wash
    const spraySrc = this.ctx.createBufferSource();
    spraySrc.buffer = this.noiseBuffer;
    const sprayFilt = this.ctx.createBiquadFilter();
    sprayFilt.type = 'bandpass';
    sprayFilt.frequency.setValueAtTime(2400 + Math.random() * 450, now);
    sprayFilt.frequency.exponentialRampToValueAtTime(620, now + 0.28 * Math.min(1.4, safeInt));
    sprayFilt.Q.value = 1.15;
    const sprayGain = this.ctx.createGain();
    const sprayDur = 0.24 + 0.14 * Math.min(1.5, safeInt);
    sprayGain.gain.setValueAtTime(0.001, now);
    sprayGain.gain.linearRampToValueAtTime(0.32 * Math.min(1.35, safeInt), now + 0.015);
    sprayGain.gain.exponentialRampToValueAtTime(0.001, now + sprayDur);
    spraySrc.connect(sprayFilt).connect(sprayGain).connect(this.masterGain);
    spraySrc.start(now, Math.random() * 0.9, sprayDur + 0.03);
  }

  private playCampfirePop() {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'highpass';
    filt.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    src.connect(filt).connect(g).connect(this.masterGain);
    src.start(now, Math.random() * 1.2, 0.05);
  }

  dispose() {
    this.stopTrainWebLoop();
    this.stopGallopWebLoop();

    if (this.mainMenuMusic) {
      this.mainMenuMusic.pause();
      this.mainMenuMusic.src = '';
      this.mainMenuMusic = null;
    }
    if (this.ambientMusic) {
      this.ambientMusic.pause();
      this.ambientMusic.src = '';
      this.ambientMusic = null;
    }
    if (this.trainAudio) {
      this.trainAudio.pause();
      this.trainAudio.src = '';
      this.trainAudio = null;
    }
    if (this.horseGallopAudio) {
      this.horseGallopAudio.pause();
      this.horseGallopAudio.src = '';
      this.horseGallopAudio = null;
    }
    for (const pool of this.sfxPools.values()) {
      for (const el of pool) {
        el.pause();
        el.src = '';
      }
    }
    for (const el of this.dynamicHtmlPool.values()) {
      el.pause();
      el.src = '';
    }
    this.dynamicHtmlPool.clear();
    this.dynamicRawBuffers.clear();
    this.dynamicDecodedBuffers.clear();
    this.dynamicFetchingUrls.clear();
    this.dynamicDecodingUrls.clear();
    this.sfxPools.clear();
    this.sfxPoolCursor.clear();
    this.rawBuffers.clear();
    this.decodedBuffers.clear();
    this.decodingKeys.clear();

    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.voiceLimiter = null;
    this.npcVoiceDuckTimer = 0;
  }
}
