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
  const chain = [];
  for (let e = li; e && e.id !== 'stage'; e = e.parentElement) {
    const c = getComputedStyle(e);
    chain.push([e.className || e.tagName, c.opacity, c.filter, c.mixBlendMode, c.backdropFilter]);
  }
  return chain;
});
console.log(JSON.stringify(info));
await p.evaluate(() => { const s = document.querySelector('.wshot'); s.querySelector(':scope > img').style.visibility='hidden'; document.querySelector('.wring').style.visibility='hidden'; document.querySelector('.whl').style.visibility='hidden'; document.querySelector('.wcur').style.visibility='hidden'; });
const r = await p.evaluate(() => { const r = document.querySelector('.wlens').getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2, r.width]; });
await p.screenshot({ path: '/downloads/dbg-copy2.png', clip: { x: r[0]-r[2]/2-4, y: r[1]-r[2]/2-4, width: r[2]+8, height: r[2]+8 } });
await b.close();
