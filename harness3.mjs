import { chromium } from 'playwright';
import { readFile, writeFile } from 'fs/promises';
import { scenesProjectSchema } from './dist/modules/advertisements/scenes.schema.js';
import { renderScenesHtml } from './dist/modules/advertisements/scenes-engine.js';
import { builtIn } from './dist/modules/advertisements/scene-theme.js';

const file = process.argv[2] || '/tmp/scenes.json';
const prefix = process.argv[3] || 's';
const start = Number(process.argv[4] || 0);
const end = Number(process.argv[5] || 30);
const payload = JSON.parse(await readFile(file, 'utf8'));
const project = scenesProjectSchema.parse({ ...payload, theme: payload.theme ?? builtIn('dark') });
const fps = 30, width = 1280, height = 720;
const html = renderScenesHtml(project, { width, height, fps });
await writeFile('/tmp/worker/frames/scenes.html', html);
console.log(JSON.stringify({ scenes: project.scenes.length, start, end }));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
await p.setContent(html, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.__seek === 'function', null, { timeout: 20000 });
for (let f = start; f < end; f += 1) {
  await p.evaluate(async (tt) => {
    window.__seek(tt);
    await (window.__seekSettled ? window.__seekSettled() : Promise.resolve());
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, f / fps);
  await p.screenshot({ path: `/tmp/worker/frames/${prefix}${String(f).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 92, animations: 'disabled' });
}
await b.close();
console.log('done', start, end);
