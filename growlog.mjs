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
const lines = [];
p.on('console', (m) => { const t = m.text(); if (/^union /.test(t)) lines.push(t); });
p.on('pageerror', (e) => lines.push('ERR ' + String(e).slice(0, 160)));
await p.setContent(html, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.__seek === 'function', null, { timeout: 20000 });
for (const sc of project.scenes) {
  const mid = (sc.start + sc.end) / 2;
  await p.evaluate(async (t) => { window.__seek(t); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }, mid);
  await p.waitForTimeout(120);
}
console.log('LOGLINES', lines.length);
for (const l of lines) console.log(l);
await b.close();
