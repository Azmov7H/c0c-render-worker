import { chromium } from 'playwright';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { scenesProjectSchema } from './dist/modules/advertisements/scenes.schema.js';
import { renderScenesHtml } from './dist/modules/advertisements/scenes-engine.js';
import { builtIn } from './dist/modules/advertisements/scene-theme.js';

const file = process.argv[2] || '/tmp/mix36.json';
const prefix = process.argv[3] || 'm';
const start = Number(process.argv[4] || 0);
const end = Number(process.argv[5] || 30);
const imagesFile = process.argv[6];
const outDir = process.argv[7] || '/tmp/frames36';
const payload = JSON.parse(await readFile(file, 'utf8'));
const images = imagesFile ? JSON.parse(await readFile(imagesFile, 'utf8')) : {};
const project = scenesProjectSchema.parse({ ...payload, theme: payload.theme ?? builtIn('dark') });
const fps = Number(process.env.FPS || 30), width = 1280, height = 720;
await mkdir(outDir, { recursive: true });
const html = renderScenesHtml(project, { width, height, fps, images });
await writeFile('/tmp/worker/frames/scenes36.html', html);
console.log(JSON.stringify({ scenes: project.scenes.length, start, end, images: Object.keys(images) }));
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
  await p.screenshot({ path: `${outDir}/${prefix}${String(f).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 92, animations: 'disabled' });
  if (f % 120 === 0) console.log('frame', f);
}
const fits = await p.evaluate(() => window.__CAPFIT__ || []);
const worst = [...fits].sort((a, b) => a.fs - b.fs || b.width - a.width).slice(0, 6);
console.log('CAPFIT', JSON.stringify({ groups: fits.length, worst }));
await b.close();
console.log('done', start, end);
