import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const plan = JSON.parse(readFileSync('/tmp/plan.json','utf8'));
const cues = JSON.parse(readFileSync('/tmp/cues.json','utf8'));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('file:///tmp/scenes.html');
await page.waitForTimeout(1200);
const out = [];
for (const c of cues) {
  const scene = plan.scenes.find(s => s.id === c.id);
  const words = scene.words || [];
  const idx = Math.min(c.at, Math.max(0, words.length - 1));
  const cueT = words.length ? words[idx][1] : scene.start;
  for (const off of [0.4, 2.0]) {
    const t = Math.min(scene.end - 0.2, cueT + off);
    await page.evaluate((tt) => window.__seek(tt), t);
    await page.waitForTimeout(260);
    const file = `/tmp/shots/${c.id}-${c.comp}-${t.toFixed(1)}.png`;
    await page.screenshot({ path: file });
    out.push({ id: c.id, comp: c.comp, t: Number(t.toFixed(1)), file });
  }
}
writeFileSync('/tmp/shots/index.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.slice(0, 12)));
await browser.close();
