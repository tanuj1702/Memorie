import { build } from 'esbuild';
import { transform as transformCss } from 'lightningcss';
import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';

const rootDir = process.cwd();
const distAssetsDir = path.join(rootDir, 'dist', 'assets');

if (!fs.existsSync(distAssetsDir)) {
  console.error('dist/assets not found. Run "npm run build" first.');
  process.exit(1);
}

const cssFile = fs.readdirSync(distAssetsDir).find((f) => f.endsWith('.css'));
if (!cssFile) {
  console.error('Built CSS file not found in dist/assets.');
  process.exit(1);
}
const rawCss = fs.readFileSync(path.join(distAssetsDir, cssFile), 'utf8');

/**
 * Unwrap Tailwind v4 @layer blocks in strict cascade order (properties -> theme -> base -> components -> utilities)
 * so older PC browsers, embedded WebViews, and restricted file:// viewers never drop the stylesheet
 * and fall back to unstyled black-and-white HTML.
 */
function flattenLayersForOffline(cssInput) {
  const root = postcss.parse(cssInput);
  const layerOrder = ['properties', 'theme', 'base', 'components', 'utilities'];
  const buckets = new Map(layerOrder.map((name) => [name, []]));
  const extraLayerNodes = [];
  const otherNodes = [];

  root.nodes.forEach((node) => {
    if (node.type === 'atrule' && node.name === 'layer') {
      const name = node.params.trim();
      if (!node.nodes || node.nodes.length === 0) {
        return; // drop bare @layer order declarations
      }
      if (buckets.has(name)) {
        node.nodes.forEach((child) => buckets.get(name).push(child.clone()));
      } else {
        node.nodes.forEach((child) => extraLayerNodes.push(child.clone()));
      }
    } else {
      otherNodes.push(node.clone());
    }
  });

  const out = postcss.root();
  for (const name of layerOrder) {
    for (const child of buckets.get(name)) {
      out.append(child);
    }
  }
  for (const child of extraLayerNodes) {
    out.append(child);
  }
  for (const child of otherNodes) {
    out.append(child);
  }
  return out.toString();
}

const flattenedCss = flattenLayersForOffline(rawCss);

// Lower modern CSS syntax (oklch, color-mix, 8-digit hex, rgb(from ...)) for broad PC browser compatibility.
const transformed = transformCss({
  filename: cssFile,
  code: Buffer.from(flattenedCss, 'utf8'),
  minify: true,
  targets: {
    chrome: 85 << 16,
    edge: 85 << 16,
    firefox: 78 << 16,
    safari: 14 << 16,
  },
});

const safeCss = Buffer.from(transformed.code)
  .toString('utf8')
  .replace(/<\/style/gi, '<\\/style');

// Inline critical romantic base colors outside all build transforms so the page is never black/white.
const criticalCss = [
  'html,body{background-color:#FAF2F3;color:#2D1920;margin:0;padding:0;min-height:100vh;',
  'font-family:"Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,system-ui,sans-serif;}',
  '.memories-fallback-card{max-width:460px;margin:14vh auto;padding:28px 24px;border-radius:18px;',
  'background:#FFF9FA;border:1px solid #EAD3D9;color:#2D1920;text-align:center;',
  'box-shadow:0 10px 30px rgba(159,46,82,0.08);}',
  '.memories-fallback-card h1{margin:0 0 10px;font-family:Georgia,"Times New Roman",serif;font-size:26px;color:#9F2E52;}',
  '.memories-fallback-card p{margin:0 0 8px;font-size:14px;line-height:1.55;color:#63444F;}',
  '.memories-fallback-card pre{margin:14px 0 0;padding:10px 12px;border-radius:10px;background:#FDF2F5;',
  'border:1px solid #ECC0CE;color:#6B1A35;font-size:12px;text-align:left;white-space:pre-wrap;word-break:break-word;}',
].join('');

const result = await build({
  entryPoints: [path.join(rootDir, 'src', 'main-offline.tsx')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2018'],
  jsx: 'automatic',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  write: false,
});

const jsContent = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const errorGuardScript = `(function(){
  function showOfflineError(msg){
    var root=document.getElementById('root');
    if(!root||root.getAttribute('data-mounted')==='1')return;
    var wrap=document.createElement('div');
    wrap.className='memories-fallback-card';
    var h=document.createElement('h1');
    h.textContent='Memories';
    var p=document.createElement('p');
    p.textContent='Please extract the ZIP folder first, then open Memories-Offline.html in Chrome, Edge, or Firefox.';
    wrap.appendChild(h);
    wrap.appendChild(p);
    if(msg){
      var pre=document.createElement('pre');
      pre.textContent=String(msg);
      wrap.appendChild(pre);
    }
    root.innerHTML='';
    root.appendChild(wrap);
  }
  window.addEventListener('error',function(e){
    showOfflineError(e&&e.message?e.message:'Script could not run in this viewer.');
  });
  window.addEventListener('unhandledrejection',function(e){
    var r=e&&e.reason;
    showOfflineError(r&&r.message?r.message:String(r||''));
  });
})();`;

const html = `<!doctype html>
<html lang="en" style="background-color:#FAF2F3;color:#2D1920;">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>Memories — Private Keepsake Folders</title>
    <meta name="description" content="Private offline-first keepsake folders for photos, videos, and notes. Opens locally on PC and Android without internet." />
    <meta name="theme-color" content="#9F2E52" />
    <meta name="memories-standalone" content="1" />
    <style>${criticalCss}</style>
    <style>${safeCss}</style>
  </head>
  <body style="background-color:#FAF2F3;color:#2D1920;margin:0;min-height:100vh;" class="antialiased">
    <div id="root">
      <noscript>
        <div class="memories-fallback-card">
          <h1>Memories</h1>
          <p>This viewer blocked JavaScript. Please extract the ZIP folder first, then double-click <strong>Memories-Offline.html</strong> to open it in Chrome, Edge, or Firefox.</p>
        </div>
      </noscript>
    </div>
    <script>${errorGuardScript}</script>
    <script>${jsContent}</script>
  </body>
</html>
`;

const distDir = path.join(rootDir, 'dist');
const distOut = path.join(distDir, 'Memories-Offline.html');
const distCheckOut = path.join(distDir, 'Memories-offline-check.js');

const checkJs =
  "if (window.location.protocol === 'file:' && !/Memories-Offline\\.html$/i.test(window.location.pathname)) { window.location.replace('./Memories-Offline.html'); }\n";

fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(distOut, html, 'utf8');
fs.writeFileSync(distCheckOut, checkJs, 'utf8');

// Remove any generated copies outside dist/ (and legacy FolioVault outputs) so the project tree stays clean.
for (const oldPath of [
  path.join(rootDir, 'Memories-Offline.html'),
  path.join(rootDir, 'Memories-offline-check.js'),
  path.join(rootDir, 'public', 'Memories-Offline.html'),
  path.join(rootDir, 'public', 'Memories-offline-check.js'),
  path.join(rootDir, 'FolioVault-Offline.html'),
  path.join(rootDir, 'public', 'FolioVault-Offline.html'),
  path.join(distDir, 'FolioVault-Offline.html'),
]) {
  if (fs.existsSync(oldPath)) {
    fs.unlinkSync(oldPath);
  }
}

const kb = Math.round(Buffer.byteLength(html, 'utf8') / 1024);
console.log(`Built standalone offline app: dist/Memories-Offline.html (${kb} KB, flattened @layer, ES2018)`);
