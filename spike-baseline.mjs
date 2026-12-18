/**
 * The "today" column of the spike: the Chromium path, measured on the three scenes the spike uses.
 *
 * It launches a browser, loads the scenes page, and screenshots every frame of a five-second scene at
 * 30 fps - the work a render actually does - then reports setup time, per-frame time, work seconds per
 * video second, peak memory and whether two consecutive passes give the same frame byte for byte.
 */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const { renderScenesHtml } = await import('./src/modules/advertisements/scenes-engine.ts');
const { builtIn } = await import('./src/modules/advertisements/scene-theme.ts');

const FPS = 30, SECONDS = 5, FRAMES = FPS * SECONDS;
const scene = (components, narration, words) => ({ version:'scenes.v1', language:'ar', direction:'rtl', topic:'الأهرامات', theme: builtIn('dark'),
  scenes:[{ id:'s', section:'القصة', start:0, end:SECONDS, narration, words, components }] });
const w = (t) => t.split(/\s+/).filter(Boolean).map((x,i)=>[x,i*0.5,i*0.5+0.5]);

const CASES = {
  board: scene([{ kind:'board', justify:'عشرين ألف عامل', props:{ relation:'quantity', at:2, value:20000, noun:'عامل' } }],
    'المشروع الضخم ده اشتغل فيه حوالي عشرين ألف عامل على مدى عشرين سنة كاملة', w('المشروع الضخم ده اشتغل فيه حوالي عشرين ألف عامل على مدى عشرين سنة كاملة')),
  scale: scene([{ kind:'scale', justify:'وزن البلوكة', props:{ at:2, subject:'block', ratio:6, value:2.5, unit:'طن' } }],
    'وزن البلوكة في المتوسط اتنين ونص طن', w('وزن البلوكة في المتوسط اتنين ونص طن')),
  text: scene([{ kind:'kinetic', justify:'التغطية بالحجر الجيري الأبيض الناعم عشان يخلوا الهرم بيلمع والشمس تعكس عليه', props:{ at:1 } }],
    'بعد ما البناء خلص، جت مرحلة التغطية بالحجر الجيري الأبيض الناعم عشان يخلوا الهرم بيلمع والشمس تعكس عليه كأنه جبل من النور',
    w('بعد ما البناء خلص، جت مرحلة التغطية بالحجر الجيري الأبيض الناعم عشان يخلوا الهرم بيلمع والشمس تعكس عليه كأنه جبل من النور')),
};

const peakRss = (pid) => {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const m = status.match(/VmHWM:\s+(\d+) kB/);
    return m ? Math.round(Number(m[1]) / 1024) : null;
  } catch { return null; }
};

const run = async (name, project) => {
  const setupStart = Date.now();
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

  const html = renderScenesHtml(project, { width: 1280, height: 720 });
  await page.setContent(html, { waitUntil: 'load' });
  // tsx compiles the engine with esbuild, whose keepNames leaves __name calls inside its functions.
  // The built dist the worker runs has none, so this only exists to make the source measure the same.
  await page.evaluate(() => { window.__name = (f) => f; });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForTimeout(1500);
  const seekable = await page.evaluate(() => typeof window.__seek);
  if (seekable !== 'function') throw new Error(`the page never exposed __seek (got ${seekable})`);
  const setupMs = Date.now() - setupStart;
  // Playwright's own metric rather than /proc: it reports the renderer's heap, and the pid is not
  // exposed across the driver boundary.
  const memory = await (async () => {
    const session = await page.context().newCDPSession(page);
    await session.send('Performance.enable');
    const metrics = await session.send('Performance.getMetrics');
    const heap = metrics.metrics.find((m) => m.name === 'JSHeapUsedSize');
    return heap ? Math.round(heap.value / (1024 * 1024)) : null;
  })();

  const pass = async () => {
    const started = Date.now();
    let first = null, last = null;
    for (let i = 0; i < FRAMES; i += 1) {
      await page.evaluate((t) => window.__seek(t), (i / FPS));
      const buffer = await page.screenshot({ type: 'png' });
      if (i === 10) first = buffer;
      if (i === FRAMES - 1) last = buffer;
    }
    return { ms: Date.now() - started, frame: first, lastFrame: last };
  };
  const a = await pass();
  const b = await pass();
  await browser.close();
  return {
    scene: name,
    setup_s: +(setupMs / 1000).toFixed(2),
    frames: FRAMES,
    pass_ms: a.ms,
    per_frame_ms: +(a.ms / FRAMES).toFixed(1),
    work_per_video_s: +((a.ms / 1000) / SECONDS).toFixed(2),
    peak_mb: memory,
    identical: a.frame && b.frame ? a.frame.equals(b.frame) : null,
  };
};

const out = [];
for (const [name, project] of Object.entries(CASES)) out.push(await run(name, project));
console.log(JSON.stringify(out, null, 2));
