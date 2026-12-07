import { chromium } from 'playwright';
import { readFile } from 'fs/promises';
import { scenesProjectSchema } from './dist/modules/advertisements/scenes.schema.js';
import { renderScenesHtml } from './dist/modules/advertisements/scenes-engine.js';
const payload = JSON.parse(await readFile('/tmp/proof/lens.json','utf8'));
const images = JSON.parse(await readFile('/tmp/proof/shot.json','utf8'));
const project = scenesProjectSchema.parse(payload);
const html = renderScenesHtml(project, { width: 1280, height: 720, fps: 30, images });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.setContent(html, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.__seek === 'function');
const info = await p.evaluate(async () => {
  window.__seek(5.6); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const lens = document.querySelector('.wlens'); const li = lens.querySelector('img');
  const cs = getComputedStyle(lens); const ci = getComputedStyle(li);
  const ring = document.querySelector('.wring'); const pr = getComputedStyle(document.querySelector('.wshot > img'));
  return { lensZ: cs.zIndex, ringZ: getComputedStyle(ring).zIndex, pageZ: pr.zIndex, pagePos: pr.position, pageIsolation: pr.isolation, lensIso: cs.isolation, bg: cs.backgroundColor, bgVar: getComputedStyle(document.getElementById('stage')).getPropertyValue('--surface-raised'),
    li: { complete: li.complete, nat: [li.naturalWidth, li.naturalHeight], srcHead: (li.currentSrc||'').slice(0,30), opacity: ci.opacity, visibility: ci.visibility, display: ci.display, zIndex: ci.zIndex, w: ci.width, h: ci.height } };
});
console.log(JSON.stringify(info));
await p.evaluate(() => { document.querySelector('.wlens img').style.background = 'red'; });
await p.screenshot({ path: '/downloads/dbg-red.png', clip: { x: 270, y: 175, width: 160, height: 160 } });
await b.close();
