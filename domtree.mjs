import { chromium } from 'playwright';
import { readFile } from 'fs/promises';
import { scenesProjectSchema } from './dist/modules/advertisements/scenes.schema.js';
import { renderScenesHtml } from './dist/modules/advertisements/scenes-engine.js';
import { builtIn } from './dist/modules/advertisements/scene-theme.js';
const payload = JSON.parse(await readFile('/tmp/drawn.json', 'utf8'));
const images = JSON.parse(await readFile('/tmp/skyimages.json', 'utf8'));
const project = scenesProjectSchema.parse({ ...payload, theme: payload.theme ?? builtIn('dark') });
const html = renderScenesHtml(project, { width: 1280, height: 720, fps: 30, images, captions: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.setContent(html, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.__seek === 'function');
await p.evaluate(async () => { window.__seek(35.3); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
const tree = await p.evaluate(() => {
  const out = [];
  const walk = (el, d) => {
    if (d > 4) return;
    const r = el.getBoundingClientRect();
    out.push('  '.repeat(d) + el.tagName + '.' + (el.className || '').toString().slice(0, 28) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' @' + Math.round(r.left) + ',' + Math.round(r.top));
    [...el.children].slice(0, 6).forEach((c) => walk(c, d + 1));
  };
  const scene = [...document.querySelectorAll('.scene')].find((e) => e.getClientRects().length && e.getBoundingClientRect().width > 0);
  if (scene) walk(scene, 0);
  return out.slice(0, 30);
});
console.log(tree.join('\n'));
await b.close();
