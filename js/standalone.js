// Builds a stand-alone copy of VeloRow (a .zip) that runs from any website, outside Claude.
// Inside Claude the app sits in a protected frame where browsers block Bluetooth; on its own
// web address it can connect to the Wattbike and rower, and Android can install it as an app.
const MANIFEST = {
  name: 'VeloRow', short_name: 'VeloRow', start_url: './', scope: './', display: 'fullscreen', orientation: 'any',
  background_color: '#14161a', theme_color: '#14161a',
  icons: [{ src: 'assets/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'assets/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: 'assets/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
};
// caches what you ride so courses open quickly next time
const SW = `const C = 'velorow-v1';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(C).then(async c => { try { const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; } catch (err) { const m = await c.match(e.request); if (m) return m; throw err; } }));
});`;
const README = `VeloRow – stand-alone version
==============================

This folder is the whole VeloRow app. Put it on any website (free options below), open that
address in Chrome on your Android phone, and install it. Running on its own address, it can
connect to your Wattbike and rowing machine over Bluetooth.

Easiest: Netlify Drop (free)
1. On a computer, unzip this file.
2. Go to https://app.netlify.com/drop and sign up (free).
3. Drag the whole unzipped "VeloRow" folder onto the page.
4. You get an address like https://something.netlify.app – open it on your phone in Chrome.
5. Chrome menu (three dots) > Install app (or Add to Home screen).

Your profile, history and records were copied into this download (velorow-save.json),
so the stand-alone app starts where you left off.
`;

export async function buildStandalone(save, onProgress) {
  const JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm')).default;
  const zip = new JSZip(), root = zip.folder('VeloRow');
  const list = await (await fetch('./assets/files.json')).json();
  let idx = await (await fetch('./index.html')).text();
  idx = idx.replace('</head>', `<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="assets/icon-192.png"><link rel="apple-touch-icon" href="assets/icon-512.png">
<script>if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));</script>
</head>`);
  root.file('index.html', idx);
  root.file('manifest.webmanifest', JSON.stringify(MANIFEST, null, 2));
  root.file('sw.js', SW);
  root.file('README.txt', README);
  root.file('velorow-save.json', JSON.stringify(save));
  let done = 0, q = list.slice();
  const worker = async () => {
    while (q.length) {
      const path = q.shift(), r = await fetch('./' + path);
      if (!r.ok) throw new Error('Could not fetch ' + path);
      const buf = await r.arrayBuffer();
      root.file(path, buf, { compression: /\.(json|js|html)$/.test(path) ? 'DEFLATE' : 'STORE' });
      onProgress?.(++done / list.length * 0.85);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return zip.generateAsync({ type: 'blob' }, m => onProgress?.(0.85 + m.percent / 100 * 0.15));
}

// stand-alone copy: on first run, pick up the progress that was saved into the download
export async function importBundledSave(key) {
  try {
    if (localStorage.getItem(key) || location.hostname.endsWith('claude.ai') || location.hostname.endsWith('claudeusercontent.com')) return false;
    const r = await fetch('./velorow-save.json'); if (!r.ok) return false;
    localStorage.setItem(key, await r.text()); return true;
  } catch { return false; }
}
