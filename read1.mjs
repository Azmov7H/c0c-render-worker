import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'fs';
import { scenesProjectSchema } from './dist/modules/advertisements/scenes.schema.js';
import { prepareScenesForDraw } from './dist/modules/advertisements/scene-draw-plan.js';
import { renderScenesHtml } from './dist/modules/advertisements/scenes-engine.js';

const raw = JSON.parse(readFileSync('/tmp/proj.json','utf8'));
let parsed = scenesProjectSchema.parse(raw);
let prep = prepareScenesForDraw(parsed, null);
const project = prep.project ?? prep.scenesProject ?? prep;
const html = renderScenesHtml(project, { width:1280, height:720, fps:30, autoplay:false });
writeFileSync('/tmp/read1.html', html);
const b = await chromium.launch({ executablePath:'/usr/bin/google-chrome', args:['--no-sandbox'] });
const p = await b.newPage({ viewport:{width:1280,height:720} });
await p.setContent(html, { waitUntil:'load' });
await p.waitForFunction(() => typeof window.__seek === 'function', null, { timeout:20000 });
for (const t of [1.2, 5.0, 27.0]) {
  await p.evaluate((tt)=>window.__seek(tt), t);
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const info = await p.evaluate(() => {
    const scenes=[...document.querySelectorAll('.scene')];
    const vis=scenes.map((s,i)=>({i,display:getComputedStyle(s).display,op:getComputedStyle(s).opacity,brd:s.querySelectorAll('.brd').length}));
    const brds=[...document.querySelectorAll('.brd')].map(w=>({parent:w.parentElement&&w.parentElement.className, disp:getComputedStyle(w).display, inScene:!!w.closest('.scene'), sceneIdx:[...document.querySelectorAll('.scene')].indexOf(w.closest('.scene'))}));
    return {visible:vis.filter(v=>v.display!=='none'), brds:brds.slice(0,8)};
  });
  console.log('T', t, JSON.stringify(info).slice(0,900));
}
await b.close();
