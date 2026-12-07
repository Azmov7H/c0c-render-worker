import { chromium } from 'playwright';
import { readFile } from 'fs/promises';
import { scenesProjectSchema } from './dist/modules/advertisements/scenes.schema.js';
import { renderScenesHtml } from './dist/modules/advertisements/scenes-engine.js';
const payload = JSON.parse(await readFile('/tmp/proof/lensdbg.json','utf8'));
const images = JSON.parse(await readFile('/tmp/proof/shot.json','utf8'));
const project = scenesProjectSchema.parse(payload);
const html = renderScenesHtml(project, { width: 1280, height: 720, fps: 30, images });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.setContent(html, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.__seek === 'function');
const clip = { x: 600, y: 385, width: 230, height: 230 };
await p.evaluate(async () => { window.__seek(5.6); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); });
await p.screenshot({ path: '/downloads/d5-visible.png', clip });
const z = await p.evaluate(() => {
  const shot = document.querySelector('.wshot'); const lens = document.querySelector('.wlens');
  const cs = getComputedStyle(lens); const ci = getComputedStyle(lens.querySelector('img'));
  const cp = getComputedStyle(shot.querySelector(':scope > img'));
  return { lensZ: cs.zIndex, lensPos: cs.position, lensOpacity: cs.opacity, lensBg: cs.backgroundColor, lensFilter: cs.filter,
    copyZ: ci.zIndex, copyPos: ci.position, copyOpacity: ci.opacity, copyFilter: ci.filter, copyFit: ci.objectFit,
    pagePos: cp.position, pageZ: cp.zIndex, pageFilter: cp.filter, pageOpacity: cp.opacity, pageTransform: cp.transform,
    lensTransform: cs.transform, shotPos: getComputedStyle(shot).position };
});
console.log(JSON.stringify(z));
await p.evaluate(() => { document.querySelector('.wshot').querySelector(':scope > img').style.visibility = 'hidden'; });
await p.screenshot({ path: '/downloads/d5-hidden.png', clip });
await b.close();
