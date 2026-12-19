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
await p.waitForFunction(() => typeof window.__seek === 'function', null, { timeout: 20000 });
for (const sc of project.scenes) {
  const mid = (sc.start + sc.end) / 2;
  const r = await p.evaluate(async (t) => {
    window.__seek(t);
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const root = document.querySelector('[data-scene="' + t + '"]');
    return null;
  }, mid);
  await p.waitForTimeout(100);
}
// direct measurement per scene, both with and without the backdrop
const out = await p.evaluate(() => {
  const res = [];
  const scenes = [...document.querySelectorAll('.scene, [class*=scene]')].filter((e) => e.querySelectorAll('*').length > 3);
  return scenes.length;
});
const measured = await p.evaluate(async () => {
  const rows = [];
  const all = [...document.querySelectorAll('*')].filter((e) => e.dataset && e.dataset.unionScale);
  return all.length;
});
console.log('scenes with unionScale', measured);
const detail = await p.evaluate(async () => {
  const rows = [];
  const seen = new Set();
  const nodes = [...document.querySelectorAll('[data-unionscale], [data-unionScale]')];
  return nodes.length;
});
console.log('detail', detail);
await b.close();
