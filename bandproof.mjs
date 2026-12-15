import { chromium } from 'playwright';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { scenesProjectSchema } from './dist/modules/advertisements/scenes.schema.js';
import { renderScenesHtml } from './dist/modules/advertisements/scenes-engine.js';
import { builtIn } from './dist/modules/advertisements/scene-theme.js';

/**
 * The caption strip, drawn from the real engine document at real frame sizes.
 *
 * Two frames of one plan: one with a caption (strip reserved, picture ends where it starts) and one
 * with captions off (no strip, picture takes it back). Geometry is measured, not eyeballed, and the
 * frames are saved so a person can look at them.
 */
const payload = JSON.parse(await readFile('/tmp/mix36.json', 'utf8'));
const project = scenesProjectSchema.parse({ ...payload, theme: payload.theme ?? builtIn('dark') });
const imagesFile = process.argv[2];
const images = imagesFile ? JSON.parse(await readFile(imagesFile, 'utf8')) : {};
const outDir = process.argv[3] || '/downloads';
await mkdir(outDir, { recursive: true });

const sizes = [
    { name: 'wide', width: 1280, height: 720 },
    { name: 'tall', width: 1080, height: 1920 },
];

const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const report = [];
for (const size of sizes) {
    const bandPx = Math.round(size.height * 0.19);
    for (const mode of [
        { name: 'captioned', options: { captionBandPx: bandPx, captions: true } },
        { name: 'captions-off', options: { captionBandPx: 0, captions: false } },
    ]) {
        const html = renderScenesHtml(project, { width: size.width, height: size.height, fps: 30, images, ...mode.options });
        const p = await b.newPage({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1 });
        await p.setContent(html, { waitUntil: 'load' });
        await p.waitForFunction(() => typeof window.__seek === 'function', null, { timeout: 20000 });
        // A moment inside a scene that has a caption on it: walk the plan's scene starts.
        let at = null;
        for (const scene of project.scenes) {
            const t = scene.start + Math.min(1.2, Math.max(0.2, (scene.end - scene.start) / 2));
            const text = await p.evaluate(async (tt) => {
                window.__seek(tt);
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const pill = document.querySelector('.caps .pill');
                return (pill && pill.textContent) || '';
            }, t);
            if (text.trim()) { at = t; break; }
        }
        if (at === null) at = project.scenes[0].start + 1;
        const geometry = await p.evaluate(async (tt) => {
            window.__seek(tt);
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height), width: Math.round(r.width) }; };
            const scenes = [...document.querySelectorAll('.scene')].filter((s) => s.style.display !== 'none');
            const caps = document.querySelector('.caps');
            const pill = document.querySelector('.caps .pill');
            return {
                stage: rect(document.getElementById('stage')),
                // The scene carries a scale transform for its push, so the layout box is what says
                // where the picture actually ends. The rect would read short by the zoom.
                scene: rect(scenes[0]),
                sceneLayout: scenes[0] ? { top: scenes[0].offsetTop, height: scenes[0].offsetHeight, bottomCss: getComputedStyle(scenes[0]).bottom } : null,
                caps: rect(caps),
                capsLayout: caps ? { top: caps.offsetTop, height: caps.offsetHeight } : null,
                pill: rect(pill),
                captionText: (pill && pill.textContent || '').trim(),
                banded: document.getElementById('stage').className,
            };
        }, at);
        const file = `${outDir}/band-${size.name}-${mode.name}.jpg`;
        await p.screenshot({ path: file, type: 'jpeg', quality: 92, animations: 'disabled' });
        report.push({ size: size.name, mode: mode.name, at: Number(at.toFixed(2)), bandPx, file, ...geometry });
        await p.close();
    }
}
await b.close();
await writeFile('/tmp/band-proof.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
