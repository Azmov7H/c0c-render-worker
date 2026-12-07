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
const out = await p.evaluate(async () => {
  window.__seek(5.6); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const shot = document.querySelector('.wshot'); const pic = shot.querySelector('img');
  const lens = document.querySelector('.wlens'); const li = lens.querySelector('img');
  const R = (e) => { const r = e.getBoundingClientRect(); return {l:+r.left.toFixed(1),t:+r.top.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1)}; };
  const cs = getComputedStyle(li);
  return { shot: R(shot), pic: R(pic), nat: [pic.naturalWidth, pic.naturalHeight], lens: R(lens), lensImg: R(li),
    fit: cs.objectFit, pos: cs.objectPosition, liStyle: {left: li.style.left, top: li.style.top, w: li.style.width, h: li.style.height} };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
