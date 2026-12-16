import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Serves root `Assets/` (`assets/`) files AND saves Photo Mode PNG screenshots directly into `screenshots/` */
function rootAssetsAndScreenshotsPlugin(): Plugin {
  const resolveAssetsDir = (): string => {
    const capitalized = path.resolve(process.cwd(), 'Assets');
    if (fs.existsSync(capitalized) && fs.statSync(capitalized).isDirectory()) {
      return capitalized;
    }
    return path.resolve(process.cwd(), 'assets');
  };
  const screenshotsDir = path.resolve(process.cwd(), 'screenshots');

  const handleSaveScreenshot = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== 'POST') return next();
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const maxBytes = 40 * 1024 * 1024; // 40 MB safety cap for 4K PNGs
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes <= maxBytes) chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        if (totalBytes > maxBytes) {
          res.statusCode = 413;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Screenshot payload too large' }));
          return;
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          dataUrl?: string;
          filename?: string;
        };
        const dataUrl = body.dataUrl ?? '';
        const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
        if (!match) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Invalid PNG data URL' }));
          return;
        }
        const safeBase = (body.filename ?? `red-mesa-${Date.now()}.png`)
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .replace(/\.+$/, '');
        const finalName = safeBase.toLowerCase().endsWith('.png') ? safeBase : `${safeBase}.png`;
        fs.mkdirSync(screenshotsDir, { recursive: true });
        const fullPath = path.resolve(screenshotsDir, finalName);
        if (!fullPath.startsWith(screenshotsDir)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Invalid filename' }));
          return;
        }
        const pngBuf = Buffer.from(match[1], 'base64');
        fs.writeFileSync(fullPath, pngBuf);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            ok: true,
            filename: finalName,
            folder: 'screenshots',
            bytes: pngBuf.length,
          })
        );
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Save failed' }));
      }
    });
  };

  const copyDirRecursive = (srcDir: string, dstDir: string) => {
    fs.mkdirSync(dstDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const src = path.join(srcDir, entry.name);
      const dst = path.join(dstDir, entry.name);
      if (entry.isDirectory()) {
        copyDirRecursive(src, dst);
      } else if (entry.isFile()) {
        fs.copyFileSync(src, dst);
      }
    }
  };

  const handleStaticAssets = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(req.url.split('?')[0]);
    } catch {
      return next();
    }
    const rel = decodedPath.replace(/^\/+/, '');
    if (!rel) return next();
    const resolvedBase = resolveAssetsDir();
    const full = path.resolve(resolvedBase, rel);
    if (
      full.startsWith(resolvedBase + path.sep) &&
      fs.existsSync(full) &&
      fs.statSync(full).isFile()
    ) {
      const lower = full.toLowerCase();
      if (lower.endsWith('.mp3')) res.setHeader('Content-Type', 'audio/mpeg');
      else if (lower.endsWith('.wav')) res.setHeader('Content-Type', 'audio/wav');
      else if (lower.endsWith('.ogg')) res.setHeader('Content-Type', 'audio/ogg');
      else if (lower.endsWith('.png')) res.setHeader('Content-Type', 'image/png');
      else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) res.setHeader('Content-Type', 'image/jpeg');
      else if (lower.endsWith('.webp')) res.setHeader('Content-Type', 'image/webp');
      else if (lower.endsWith('.json')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
      else if (lower.endsWith('.txt')) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
      if (req.method === 'HEAD') {
        res.statusCode = 200;
        res.end();
        return;
      }
      fs.createReadStream(full).pipe(res);
      return;
    }
    next();
  };

  const handleNpcInteractionsApi = (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void
  ) => {
    if ((req.method ?? 'GET').toUpperCase() !== 'GET') return next();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    try {
      const npcInteractionsDir = path.resolve(resolveAssetsDir(), "NPC's");
      const npcInteractionsTextPath = path.resolve(npcInteractionsDir, 'NPC Interactions.txt');
      const files: { filename: string; url: string }[] = [];
      if (fs.existsSync(npcInteractionsDir) && fs.statSync(npcInteractionsDir).isDirectory()) {
        for (const entry of fs.readdirSync(npcInteractionsDir, { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          const lower = entry.name.toLowerCase();
          if (!lower.endsWith('.mp3') && !lower.endsWith('.wav') && !lower.endsWith('.ogg')) {
            continue;
          }
          files.push({
            filename: entry.name,
            url: `./assets/NPC's/${encodeURIComponent(entry.name)}`,
          });
        }
        files.sort((a, b) => a.filename.localeCompare(b.filename));
      }

      let interactionsText = '';
      try {
        if (fs.existsSync(npcInteractionsTextPath) && fs.statSync(npcInteractionsTextPath).isFile()) {
          interactionsText = fs.readFileSync(npcInteractionsTextPath, 'utf8').replace(/^\uFEFF/, '');
        }
      } catch {
        interactionsText = '';
      }

      sendJson(res, 200, { ok: true, files, interactionsText });
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        files: [],
        interactionsText: '',
        error: err instanceof Error ? err.message : 'Failed to scan NPC interaction audio folder',
      });
    }
  };

  return {
    name: 'red-mesa-assets-and-screenshots',
    configureServer(server) {
      server.middlewares.use('/api/save-screenshot', handleSaveScreenshot);
      server.middlewares.use('/api/npc-interactions', handleNpcInteractionsApi);
      server.middlewares.use('/assets', handleStaticAssets);
      server.middlewares.use('/Assets', handleStaticAssets);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/save-screenshot', handleSaveScreenshot);
      server.middlewares.use('/api/npc-interactions', handleNpcInteractionsApi);
      server.middlewares.use('/assets', handleStaticAssets);
      server.middlewares.use('/Assets', handleStaticAssets);
    },
    closeBundle() {
      const srcAssetsDir = resolveAssetsDir();
      const outAssets = path.resolve(process.cwd(), 'dist', 'assets');
      if (!fs.existsSync(srcAssetsDir)) return;
      copyDirRecursive(srcAssetsDir, outAssets);
    },
  };
}

const CURRENT_GAME_VERSION = '1.7.0';
const CURRENT_SAVE_SCHEMA_VERSION = 5;

const FRONTIER_REGIONS = [
  { name: 'Cinder Ridge Camp', x: -1380, z: 1100 },
  { name: 'Hollow Creek Crossing', x: -450, z: 440 },
  { name: 'Drybone Gulch', x: 115, z: -35 },
  { name: 'Copper Wells', x: -1060, z: -750 },
  { name: 'Silver Spur', x: 1100, z: 950 },
  { name: 'Redrock Canyon', x: 980, z: -800 },
  { name: 'Ironwood Rail Depot', x: 1600, z: -1540 },
] as const;

function sanitizeSlotId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

function sanitizeVersionTag(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return 'legacy';
  const cleaned = String(raw)
    .trim()
    .replace(/^v+/i, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return cleaned || 'legacy';
}

function resolveSafePath(baseDir: string, filename: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, filename);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;
  return resolvedTarget;
}

function inferRegionName(snap: Record<string, unknown>): string {
  const px = typeof snap.playerX === 'number' && Number.isFinite(snap.playerX) ? snap.playerX : -1380;
  const pz = typeof snap.playerZ === 'number' && Number.isFinite(snap.playerZ) ? snap.playerZ : 1100;
  let bestName: string = FRONTIER_REGIONS[0].name;
  let bestDist = Infinity;
  for (const r of FRONTIER_REGIONS) {
    const d = Math.hypot(px - r.x, pz - r.z);
    if (d < bestDist) {
      bestDist = d;
      bestName = r.name;
    }
  }
  return bestName;
}

function inferCompletionPercent(snap: Record<string, unknown>): number {
  const regions = Array.isArray(snap.discoveredRegions) ? snap.discoveredRegions.length : 1;
  const interiors = Array.isArray(snap.visitedInteriors) ? snap.visitedInteriors.length : 0;
  const relics = Array.isArray(snap.collectedRelics) ? snap.collectedRelics.length : 0;
  const chapter = typeof snap.chapter === 'number' && Number.isFinite(snap.chapter) ? snap.chapter : 1;
  const chaptersCompleted = Math.min(5, Math.max(0, chapter - 1));
  const weapons = Array.isArray(snap.ownedWeapons) ? snap.ownedWeapons.length : 1;
  const horses = Array.isArray(snap.ownedHorses) ? snap.ownedHorses.length : 1;
  const poker = typeof snap.pokerHandsWon === 'number' && snap.pokerHandsWon > 0 ? 3 : 0;
  const haircuts = typeof snap.haircutsTaken === 'number' && snap.haircutsTaken > 0 ? 2 : 0;
  const trainRides = typeof snap.trainRidesTaken === 'number' && snap.trainRidesTaken > 0 ? 3 : 0;

  const score =
    (Math.min(7, regions) / 7) * 20 +
    (Math.min(9, interiors) / 9) * 20 +
    (Math.min(12, relics) / 12) * 25 +
    (chaptersCompleted / 5) * 15 +
    (Math.min(4, weapons) / 4) * 6 +
    (Math.min(4, horses) / 4) * 6 +
    poker +
    haircuts +
    trainRides;
  return Math.min(100, Math.max(0, Math.round(score)));
}

function inferGameVersion(snap: Record<string, unknown>, schemaVersion: number): string {
  if (typeof snap.gameVersion === 'string' && snap.gameVersion.trim().length > 0) {
    return snap.gameVersion.trim();
  }
  if (schemaVersion <= 1) return '1.0.0';
  if (schemaVersion === 2) return '1.4.0';
  if (schemaVersion === 3) return '1.5.0';
  if (schemaVersion === 4) return '1.6.0';
  return CURRENT_GAME_VERSION;
}

function buildDiskSlotMetadata(slotId: string, snap: Record<string, unknown>, fallbackMtimeMs: number) {
  const schemaVersion =
    typeof snap.version === 'number' && Number.isFinite(snap.version) ? Math.floor(snap.version) : 1;
  const gameVersion = inferGameVersion(snap, schemaVersion);
  const savedAt =
    typeof snap.savedAt === 'number' && Number.isFinite(snap.savedAt) ? snap.savedAt : fallbackMtimeMs;
  const slotName =
    typeof snap.slotName === 'string' && snap.slotName.trim().length > 0 ? snap.slotName.trim() : slotId;
  const chapter =
    typeof snap.chapter === 'number' && Number.isFinite(snap.chapter)
      ? Math.max(1, Math.min(6, Math.round(snap.chapter)))
      : 1;
  const money =
    typeof snap.money === 'number' && Number.isFinite(snap.money) ? Math.max(0, Math.round(snap.money)) : 140;
  const isLegacy = schemaVersion < CURRENT_SAVE_SCHEMA_VERSION || gameVersion !== CURRENT_GAME_VERSION;

  return {
    slotId,
    slotName,
    gameVersion,
    schemaVersion,
    savedAt,
    chapter,
    regionName: inferRegionName(snap),
    money,
    completionPercent: inferCompletionPercent(snap),
    isLegacy,
    snapshot: snap,
  };
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.end(JSON.stringify(payload));
}

function readJsonBody(
  req: IncomingMessage,
  maxBytes: number,
  onSuccess: (body: Record<string, unknown>) => void,
  onError: (statusCode: number, message: string) => void
) {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  req.on('data', (chunk: Buffer) => {
    totalBytes += chunk.length;
    if (totalBytes <= maxBytes) chunks.push(chunk);
  });
  req.on('end', () => {
    if (totalBytes > maxBytes) {
      onError(413, 'Request payload too large');
      return;
    }
    try {
      const text = Buffer.concat(chunks).toString('utf8');
      const parsed: unknown = text ? JSON.parse(text) : {};
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        onError(400, 'Expected a JSON object body');
        return;
      }
      onSuccess(parsed as Record<string, unknown>);
    } catch {
      onError(400, 'Invalid JSON body');
    }
  });
  req.on('error', () => {
    onError(500, 'Failed reading request stream');
  });
}

/** Disk-backed versioned Save / Load API storing JSON files directly in `<projectRoot>/Saves/` */
function savesDiskApiPlugin(): Plugin {
  const savesDir = path.resolve(process.cwd(), 'Saves');
  const backupsDir = path.resolve(savesDir, 'backups');

  const handleSavesApi = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const method = (req.method ?? 'GET').toUpperCase();
    const rawUrl = (req.url ?? '/').split('?')[0];
    const cleanPath = rawUrl.replace(/\/+$/, '') || '/';

    // GET /api/saves — list all *.json saves in Saves/ (ignoring backups/)
    if (method === 'GET' && cleanPath === '/') {
      try {
        fs.mkdirSync(savesDir, { recursive: true });
        const entries = fs.readdirSync(savesDir, { withFileTypes: true });
        const slots = [];
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          if (!entry.name.toLowerCase().endsWith('.json')) continue;
          const fullPath = resolveSafePath(savesDir, entry.name);
          if (!fullPath) continue;
          try {
            const stat = fs.statSync(fullPath);
            const rawText = fs.readFileSync(fullPath, 'utf8');
            const parsed: unknown = JSON.parse(rawText);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
            const slotId = entry.name.slice(0, -5);
            slots.push(buildDiskSlotMetadata(slotId, parsed as Record<string, unknown>, stat.mtimeMs));
          } catch {
            // Skip malformed JSON files gracefully
          }
        }
        slots.sort((a, b) => b.savedAt - a.savedAt);
        sendJson(res, 200, {
          ok: true,
          savesDir: 'Saves',
          currentGameVersion: CURRENT_GAME_VERSION,
          currentSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
          slots,
        });
      } catch (err) {
        sendJson(res, 500, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to list Saves folder',
        });
      }
      return;
    }

    // POST /api/saves/write — write { slotId, snapshot } to Saves/<sanitizedSlotId>.json
    if (method === 'POST' && cleanPath === '/write') {
      readJsonBody(
        req,
        5 * 1024 * 1024,
        (body) => {
          try {
            const safeSlotId = sanitizeSlotId(body.slotId);
            if (!safeSlotId) {
              sendJson(res, 400, { ok: false, error: 'Invalid or empty slotId' });
              return;
            }
            const snapshot = body.snapshot;
            if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
              sendJson(res, 400, { ok: false, error: 'Missing valid snapshot object' });
              return;
            }
            fs.mkdirSync(savesDir, { recursive: true });
            const filename = `${safeSlotId}.json`;
            const targetPath = resolveSafePath(savesDir, filename);
            if (!targetPath) {
              sendJson(res, 400, { ok: false, error: 'Invalid save path' });
              return;
            }
            const payload = JSON.stringify(snapshot, null, 2);
            const tmpPath = `${targetPath}.${Date.now()}.tmp`;
            try {
              fs.writeFileSync(tmpPath, payload, 'utf8');
              fs.renameSync(tmpPath, targetPath);
            } catch {
              try {
                if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
              } catch {
                // Ignore temp cleanup error
              }
              fs.writeFileSync(targetPath, payload, 'utf8');
            }
            const record = buildDiskSlotMetadata(
              safeSlotId,
              snapshot as Record<string, unknown>,
              Date.now()
            );
            sendJson(res, 200, {
              ok: true,
              slotId: safeSlotId,
              filename,
              folder: 'Saves',
              record,
            });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : 'Failed to write save file',
            });
          }
        },
        (code, message) => sendJson(res, code, { ok: false, error: message })
      );
      return;
    }

    // POST /api/saves/backup — archive untouched Saves/<slotId>.json to Saves/backups/<slotId>_v<oldVer>_<timestamp>.json
    if (method === 'POST' && cleanPath === '/backup') {
      readJsonBody(
        req,
        5 * 1024 * 1024,
        (body) => {
          try {
            const safeSlotId = sanitizeSlotId(body.slotId);
            if (!safeSlotId) {
              sendJson(res, 400, { ok: false, error: 'Invalid or empty slotId' });
              return;
            }
            const srcPath = resolveSafePath(savesDir, `${safeSlotId}.json`);
            const hasExistingFile =
              !!srcPath && fs.existsSync(srcPath) && fs.statSync(srcPath).isFile();
            const rawFallbackSnap =
              body.rawSnapshot && typeof body.rawSnapshot === 'object' && !Array.isArray(body.rawSnapshot)
                ? (body.rawSnapshot as Record<string, unknown>)
                : null;

            if (!hasExistingFile && !rawFallbackSnap) {
              sendJson(res, 404, { ok: false, error: 'Original save file not found for backup' });
              return;
            }

            let oldVerTag = body.oldVersion ? sanitizeVersionTag(body.oldVersion) : '';
            if (!oldVerTag) {
              try {
                const rawExisting = hasExistingFile && srcPath
                  ? (JSON.parse(fs.readFileSync(srcPath, 'utf8')) as Record<string, unknown>)
                  : (rawFallbackSnap as Record<string, unknown>);
                const schemaVer =
                  typeof rawExisting.version === 'number' && Number.isFinite(rawExisting.version)
                    ? Math.floor(rawExisting.version)
                    : 1;
                oldVerTag = sanitizeVersionTag(inferGameVersion(rawExisting, schemaVer));
              } catch {
                oldVerTag = 'legacy';
              }
            }

            fs.mkdirSync(backupsDir, { recursive: true });
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
            const backupFilename = `${safeSlotId}_v${oldVerTag}_${timestamp}.json`;
            const backupPath = resolveSafePath(backupsDir, backupFilename);
            if (!backupPath) {
              sendJson(res, 400, { ok: false, error: 'Invalid backup filename' });
              return;
            }

            if (hasExistingFile && srcPath) {
              fs.copyFileSync(srcPath, backupPath);
            } else {
              fs.writeFileSync(backupPath, JSON.stringify(rawFallbackSnap, null, 2), 'utf8');
            }
            sendJson(res, 200, {
              ok: true,
              slotId: safeSlotId,
              backupFilename,
              backupPath: `Saves/backups/${backupFilename}`,
            });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : 'Failed to back up save file',
            });
          }
        },
        (code, message) => sendJson(res, code, { ok: false, error: message })
      );
      return;
    }

    // DELETE /api/saves/:slotId — delete Saves/<slotId>.json
    if (method === 'DELETE' && cleanPath.startsWith('/') && cleanPath.length > 1) {
      try {
        const segment = decodeURIComponent(cleanPath.slice(1));
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(segment)) {
          sendJson(res, 400, { ok: false, error: 'Invalid slotId' });
          return;
        }
        const targetPath = resolveSafePath(savesDir, `${segment}.json`);
        if (!targetPath || !fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
          sendJson(res, 404, { ok: false, error: 'Save slot not found' });
          return;
        }
        fs.unlinkSync(targetPath);
        sendJson(res, 200, { ok: true, slotId: segment });
      } catch (err) {
        sendJson(res, 500, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to delete save file',
        });
      }
      return;
    }

    next();
  };

  return {
    name: 'red-mesa-saves-disk-api',
    configureServer(server) {
      server.middlewares.use('/api/saves', handleSavesApi);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/saves', handleSavesApi);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), rootAssetsAndScreenshotsPlugin(), savesDiskApiPlugin()],
  server: {
    port: 5173,
    strictPort: false,
  },
});
