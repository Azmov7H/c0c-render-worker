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
const found = await p.evaluate(() => {
  const out = [];
  document.querySelectorAll('*').forEach((el) => {
    if (el.children.length === 0 && /القوس/.test(el.textContent || '') && el.getBoundingClientRect().width > 0) {
      const r = el.getBoundingClientRect();
      out.push({ tag: el.tagName, cls: String(el.className), text: (el.textContent || '').slice(0, 30), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), parent: String(el.parentElement && el.parentElement.className) });
    }
  });
  return out;
});
console.log(JSON.stringify(found, null, 1).slice(0, 900));
await b.close();
