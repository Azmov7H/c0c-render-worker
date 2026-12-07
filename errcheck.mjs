import { chromium } from 'playwright';
import { readFile } from 'fs/promises';
import { scenesProjectSchema } from '/tmp/worker/dist/modules/advertisements/scenes.schema.js';
import { renderScenesHtml } from '/tmp/worker/dist/modules/advertisements/scenes-engine.js';
const file = process.argv[2];
const payload = JSON.parse(await readFile(file, 'utf8'));
const images = JSON.parse(await readFile('/tmp/proof/shot.json', 'utf8'));
let project;
try { project = scenesProjectSchema.parse(payload); } catch (e) { console.log('SCHEMA', JSON.stringify(e.issues).slice(0, 500)); process.exit(0); }
const html = renderScenesHtml(project, { width: 1280, height: 720, fps: 30, images });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message, (e.stack||'').split('\n').slice(0,3).join(' | ')));
await p.setContent(html, { waitUntil: 'load' });
await p.waitForTimeout(900);
console.log(file, 'seek?', await p.evaluate(() => typeof window.__seek));
await b.close();
