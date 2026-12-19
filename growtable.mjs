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
const logs = [];
p.on('console', (m) => { const t = m.text(); if (/^union /.test(t)) logs.push(t); });
await p.setContent(html, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.__seek === 'function', null, { timeout: 20000 });
const rows = [];
for (const sc of project.scenes) {
  const mid = (sc.start + sc.end) / 2;
  await p.evaluate(async (t) => { window.__seek(t); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }, mid);
  await p.waitForTimeout(80);
  const row = await p.evaluate(() => {
    const root = [...document.querySelectorAll('*')].find((e) => e.dataset && e.dataset.unionScale !== undefined && e.getClientRects().length && e.querySelectorAll('*').length > 2 && getComputedStyle(e).display !== 'none');
    if (!root) return null;
    const box = root.getBoundingClientRect();
    const bb = (filter) => {
      let t = Infinity, bo = -Infinity, l = Infinity, r = -Infinity, n = 0;
      root.querySelectorAll('*').forEach((el) => {
        if (!el.getClientRects().length) return;
        const st = getComputedStyle(el);
        if (st.visibility === 'hidden' || Number(st.opacity) === 0) return;
        if (filter && !filter(el)) return;
        const q = el.getBoundingClientRect();
        if (!q.height || !q.width) return;
        t = Math.min(t, q.top); bo = Math.max(bo, q.bottom); l = Math.min(l, q.left); r = Math.max(r, q.right); n += 1;
      });
      return Number.isFinite(t) ? { h: Math.round(bo - t), w: Math.round(r - l), n } : null;
    };
    const all = bb(null);
    const noPhoto = bb((el) => el.tagName !== 'IMG' && !/bd|backdrop|photo|shade/i.test(el.className || ''));
    return { box: { h: Math.round(box.height), w: Math.round(box.width) }, all, noPhoto, scale: root.dataset.unionScale };
  });
  rows.push([sc.id, row]);
}
console.log('LOGS', logs.length, logs.slice(0, 4).join(' | '));
for (const [id, r] of rows) console.log(id, JSON.stringify(r));
await b.close();
