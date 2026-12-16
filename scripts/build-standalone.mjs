import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'dist-standalone');
const jsPath = path.join(outDir, 'bundle.js');
const cssPath = path.join(outDir, 'bundle.css');
const targetHtml = path.join(root, 'Play Red Mesa.html');

function resolveAssetsInfo() {
  const capitalized = path.join(root, 'Assets');
  if (fs.existsSync(capitalized) && fs.statSync(capitalized).isDirectory()) {
    return { dir: capitalized, folderName: 'Assets' };
  }
  const lowercase = path.join(root, 'assets');
  return { dir: lowercase, folderName: 'assets' };
}

const { dir: assetsDir, folderName: assetsFolderName } = resolveAssetsInfo();

const lodTreeSrc = path.join(assetsDir, 'World', 'LOD Tree.png');
const lodTreeSmall = path.join(outDir, 'lod-tree-384.png');
const grassSrc = path.join(assetsDir, 'World', 'grass.png');
const grassSmall = path.join(outDir, 'grass-384.png');

function escapeInlineScript(code) {
  return code.replace(/<\/script/gi, '<\\/script');
}

function buildEmbeddedPngScript(srcPath, smallPath, w, h, globalVar, label) {
  if (!fs.existsSync(srcPath)) {
    console.warn(`Texture not found for embedding (${label}): ${srcPath}`);
    return '';
  }
  try {
    if (process.platform === 'win32') {
      const psCmd = [
        'Add-Type -AssemblyName System.Drawing;',
        `$src = [System.Drawing.Image]::FromFile('${srcPath.replace(/'/g, "''")}');`,
        `$w = ${w}; $h = ${h};`,
        '$dst = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb);',
        '$g = [System.Drawing.Graphics]::FromImage($dst);',
        '$g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality;',
        '$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;',
        '$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality;',
        '$g.Clear([System.Drawing.Color]::Transparent);',
        '$g.DrawImage($src, 0, 0, $w, $h);',
        `$dst.Save('${smallPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png);`,
        '$g.Dispose(); $dst.Dispose(); $src.Dispose();',
      ].join(' ');
      execFileSync('powershell.exe', ['-NoProfile', '-Command', psCmd], { stdio: 'ignore' });
    }
    const imgBuf = fs.existsSync(smallPath) ? fs.readFileSync(smallPath) : fs.readFileSync(srcPath);
    const dataUri = `data:image/png;base64,${imgBuf.toString('base64')}`;
    console.log(`Embedded ${label} data URI (${(imgBuf.length / 1024).toFixed(1)} KB)`);
    return `window.${globalVar} = ${JSON.stringify(dataUri)};\n`;
  } catch (err) {
    console.warn(`Could not embed ${label} data URI, will use relative path:`, err);
    return '';
  }
}

function buildEmbeddedNpcInteractionsScript() {
  const npcDir = path.join(assetsDir, "NPC's");
  const txtPath = path.join(npcDir, 'NPC Interactions.txt');
  const files = [];

  if (fs.existsSync(npcDir) && fs.statSync(npcDir).isDirectory()) {
    for (const entry of fs.readdirSync(npcDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (!lower.endsWith('.mp3') && !lower.endsWith('.wav') && !lower.endsWith('.ogg')) continue;
      files.push({
        filename: entry.name,
        url: `./${assetsFolderName}/NPC's/${encodeURIComponent(entry.name)}`,
      });
    }
    files.sort((a, b) => a.filename.localeCompare(b.filename));
  }

  let interactionsText = '';
  try {
    if (fs.existsSync(txtPath) && fs.statSync(txtPath).isFile()) {
      interactionsText = fs.readFileSync(txtPath, 'utf8').replace(/^\uFEFF/, '');
    }
  } catch (err) {
    console.warn('Could not read NPC Interactions.txt:', err);
  }

  const payload = { files, interactionsText };
  console.log(
    `Embedded __RED_MESA_NPC_INTERACTIONS__ (${files.length} audio file(s), ${interactionsText.length} chars transcript)`
  );
  return `window.__RED_MESA_NPC_INTERACTIONS__ = ${escapeInlineScript(JSON.stringify(payload))};\n`;
}

// Downscale `Assets/World/LOD Tree.png` & `Assets/World/grass.png` and embed as compact data URIs so
// `Play Red Mesa.html` works directly over `file://` without browser WebGL cross-origin texture taint errors!
const embeddedGlobalsScript =
  buildEmbeddedPngScript(lodTreeSrc, lodTreeSmall, 384, 512, '__RED_MESA_LOD_TREE_DATA_URL__', 'LOD Tree.png') +
  buildEmbeddedPngScript(grassSrc, grassSmall, 384, 384, '__RED_MESA_GRASS_DATA_URL__', 'grass.png') +
  buildEmbeddedNpcInteractionsScript();

const jsCode = fs.readFileSync(jsPath, 'utf8');
const cssCode = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf8') : '';

// Escape closing script tags defensively inside bundled JS
const safeJs = escapeInlineScript(jsCode);

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Red Mesa: Dust &amp; Redemption</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500;600&family=Lora:ital,wght@0,400;0,500;0,600;1,400&display=swap"
      rel="stylesheet"
    />
    <style>
${cssCode}
    </style>
  </head>
  <body class="bg-[#14110F] text-[#F3ECE2] overflow-hidden select-none">
    <div id="root"></div>
    <script>
${embeddedGlobalsScript}${safeJs}
    </script>
  </body>
</html>
`;

fs.writeFileSync(targetHtml, html, 'utf8');
const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`Built standalone playable file: ${targetHtml} (${kb} KB)`);

// Clean up temporary dist-standalone/ directory so project root stays spotless
try {
  fs.rmSync(outDir, { recursive: true, force: true });
  console.log(`Cleaned temporary build directory: ${outDir}`);
} catch (err) {
  console.warn(`Could not remove temporary directory ${outDir}:`, err);
}
