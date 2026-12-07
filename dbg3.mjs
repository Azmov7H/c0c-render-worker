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
const out = await p.evaluate(async () => {
  window.__seek(5.6); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const shot = document.querySelector('.wshot'); const pic = shot.querySelector('img');
  const lens = document.querySelector('.wlens'); const li = lens.querySelector('img');
  const R = (e) => { const r = e.getBoundingClientRect(); return [+r.left.toFixed(2), +r.top.toFixed(2), +r.width.toFixed(2), +r.height.toFixed(2)]; };
  return { lensProp: window.__PLANLENS || null, shotRect: R(shot), picRect: R(pic), picOff: [pic.offsetLeft, pic.offsetTop, pic.offsetWidth, pic.offsetHeight],
    lensRect: R(lens), lensStyle: [lens.style.left, lens.style.top, lens.style.width], copyRect: R(li), copyStyle: [li.style.left, li.style.top, li.style.width, li.style.height],
    copyNat: [li.naturalWidth, li.naturalHeight], fit: getComputedStyle(li).objectFit, pos: getComputedStyle(li).objectPosition };
});
console.log(JSON.stringify(out));
await b.close();
