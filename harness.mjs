import { chromium } from 'playwright';
import { readFile, writeFile } from 'fs/promises';
import { parseMotionProject } from './dist/modules/advertisements/motion.schema.js';
import { renderMotionHtml } from './dist/modules/advertisements/motion-engine.js';

const payload = JSON.parse(await readFile('/tmp/comp.json', 'utf8'));
const parsed = parseMotionProject(payload.composition);
if (!parsed.success) {
  console.error('parse failed', JSON.stringify(parsed.error.issues.slice(0, 5)));
  process.exit(1);
}
const motion = parsed.data;
const fps = 30, width = 1280, height = 720;
const html = renderMotionHtml(motion, { width, height, fps, autoplay: false, watermark: true });
await writeFile('/tmp/worker/frames/doc.html', html);
const times = process.argv.slice(2).map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
await p.setContent(html, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.__seek === 'function', null, { timeout: 20000 });
for (const t of times) {
  await p.evaluate((tt) => window.__seek(tt), t);
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await p.screenshot({ path: `/tmp/worker/frames/t${t.toFixed(2)}.jpg`, type: 'jpeg', quality: 92, animations: 'disabled' });
  console.log('frame', t);
}
await b.close();
console.log('done');
