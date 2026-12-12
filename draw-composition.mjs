/**
 * Draw one advertisement's stored composition with this repository's engine, and screenshot the
 * frames at the given seconds. Read-only: it never touches the database or the network beyond the
 * photographs the composition already points at.
 */
import { chromium } from 'playwright';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { parseMotionProject } from './dist/modules/advertisements/motion.schema.js';
import { renderMotionHtml } from './dist/modules/advertisements/motion-engine.js';
import { openingFor } from './dist/modules/advertisements/opening.js';

const [compositionPath, outDir, ...times] = process.argv.slice(2);
const payload = JSON.parse(await readFile(compositionPath, 'utf8'));
const config = JSON.parse(await readFile('/tmp/comp/job-config.json', 'utf8'));
const parsed = parseMotionProject(payload.motion);
if (!parsed.success) {
    console.error(JSON.stringify(parsed.error.issues.slice(0, 3)));
    process.exit(1);
}
const motion = parsed.data;
const identity = config.identity;
const introSec = 2.4;
const html = renderMotionHtml(motion, {
    width: config.width,
    height: config.height,
    fps: config.fps,
    autoplay: false,
    watermark: config.watermark,
    identity,
    opening: openingFor(identity),
    introSec,
    captions: config.captions === false ? false : [],
    onVideoText: payload.onVideoText === true,
});
await mkdir(outDir, { recursive: true });
await writeFile(`${outDir}/document.html`, html);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: config.width, height: config.height } });
await page.setContent(html, { waitUntil: 'load' });
await page.waitForFunction(() => typeof window.__seek === 'function', null, { timeout: 20000 });
const out = [];
for (const t of times.map(Number)) {
    await page.evaluate(async (seconds) => {
        window.__seek(seconds);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, t);
    const file = `${outDir}/new-${t}.png`;
    await page.screenshot({ path: file });
    out.push({ t, file });
}
await browser.close();
console.log(JSON.stringify({ scenes: motion.scenes.length, out }));
