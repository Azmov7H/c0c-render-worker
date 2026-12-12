/**
 * Draw the 6.0s frame of one advertisement's composition twice: as the worker draws it today with
 * captions off (an empty caption list), and as it should draw it (captions false). Read-only.
 */
import { chromium } from 'playwright';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { parseMotionProject } from './dist/modules/advertisements/motion.schema.js';
import { renderMotionHtml } from './dist/modules/advertisements/motion-engine.js';
import { openingFor } from './dist/modules/advertisements/opening.js';
import { captionsForRender } from './dist/modules/advertisements/chunk-captions.js';

const [compositionPath, outDir, seconds] = process.argv.slice(2);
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
const t = Number(seconds ?? 6);

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

const variants = [
    // What the worker used to pass when the ad switched captions off: an empty list.
    { name: 'before', captions: [] },
    // What the worker passes now, through the same function it calls.
    { name: 'after', captions: captionsForRender(false, []) },
];

const out = [];
for (const variant of variants) {
    const html = renderMotionHtml(motion, {
        width: config.width,
        height: config.height,
        fps: config.fps,
        autoplay: false,
        watermark: config.watermark,
        identity,
        opening: openingFor(identity),
        introSec,
        captions: variant.captions,
        onVideoText: false,
    });
    await writeFile(`${outDir}/${variant.name}-document.html`, html);
    const page = await browser.newPage({ viewport: { width: config.width, height: config.height } });
    await page.setContent(html, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.__seek === 'function', null, { timeout: 20000 });
    await page.evaluate(async (s) => {
        window.__seek(s);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, t);
    const file = `${outDir}/captions-off-${variant.name}-${t}.png`;
    await page.screenshot({ path: file });
    // What text the frame carries, measured from the DOM rather than guessed from the picture.
    const text = await page.evaluate(() =>
        Array.from(document.querySelectorAll('body *'))
            .filter((el) => el.children.length === 0 && (el.textContent || '').trim())
            .map((el) => (el.textContent || '').trim())
            .filter((value, index, all) => all.indexOf(value) === index)
    );
    out.push({ variant: variant.name, file, text });
    await page.close();
}
await browser.close();
console.log(JSON.stringify(out, null, 2));
