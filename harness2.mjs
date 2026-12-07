import { chromium } from 'playwright';
import { readFile, writeFile } from 'fs/promises';
import { parseMotionProject } from './dist/modules/advertisements/motion.schema.js';
import { renderMotionHtml, buildCaptionChunks } from './dist/modules/advertisements/motion-engine.js';
import { deriveIdentity } from './dist/modules/advertisements/identity.js';

const payload = JSON.parse(await readFile('/tmp/comp.json', 'utf8'));
const parsed = parseMotionProject(payload.composition);
if (!parsed.success) { console.error('parse failed', JSON.stringify(parsed.error.issues.slice(0,5))); process.exit(1); }
const motion = parsed.data;
const fps = 30, width = 1280, height = 720;
const brand = (payload.project && payload.project.title || '').trim();
const identity = brand ? deriveIdentity({ name: brand, language: motion.contentLanguage }) : undefined;
const introSec = identity ? 2.4 : 0;
const captions = buildCaptionChunks(payload.ad.audioAnalysis && payload.ad.audioAnalysis.segments);
const totalSec = introSec + motion.totalDurationSec;
const totalFrames = Math.max(1, Math.ceil(totalSec * fps));
const html = renderMotionHtml(motion, { width, height, fps, autoplay: false, watermark: true, identity, introSec, captions });
await writeFile('/tmp/worker/frames/doc.html', html);
const start = Number(process.argv[2] || 0);
const end = Math.min(Number(process.argv[3] || totalFrames), totalFrames);
console.log(JSON.stringify({ brand, introSec, totalSec, totalFrames, captions: captions.length, start, end }));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
await p.setContent(html, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.__seek === 'function', null, { timeout: 20000 });
const t0 = Date.now();
for (let f = start; f < end; f += 1) {
  await p.evaluate((tt) => window.__seek(tt), f / fps);
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await p.screenshot({ path: `/tmp/worker/frames/f${String(f).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 92, animations: 'disabled' });
  if (f % 100 === 0) console.log('frame', f, Math.round((Date.now() - t0) / 1000) + 's');
}
await b.close();
console.log('chunk done', start, end, Math.round((Date.now() - t0) / 1000) + 's');
