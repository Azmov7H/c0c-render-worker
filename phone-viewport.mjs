import { chromium } from 'playwright';
import fs from 'node:fs';

const outDir = process.argv[2] || '/tmp/phone';
const tag = process.argv[3] || 'topbar';
const url = process.argv[4] || 'http://127.0.0.1:3000/ar/phone-harness';
fs.mkdirSync(outDir, { recursive: true });

const sizes = [
    { w: 390, h: 844 },
    { w: 360, h: 740 },
    { w: 295, h: 640 },
];

const browser = await chromium.launch();
for (const { w, h } of sizes) {
    const context = await browser.newContext({
        viewport: { width: w, height: h },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
    });
    await context.addCookies([
        { name: 'auth_session', value: 'stub-session', domain: '127.0.0.1', path: '/' },
        { name: 'NEXT_LOCALE', value: 'ar', domain: '127.0.0.1', path: '/' },
    ]);
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch((e) => console.log('NAV', e.message));
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${outDir}/${tag}-${w}x${h}.png`, fullPage: true });

    const probe = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const bad = [];
        for (const el of Array.from(document.body.querySelectorAll('*'))) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const style = getComputedStyle(el);
            if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
            if (r.left < -1 || r.right > vw + 1) {
                const chain = [];
                let n = el;
                for (let i = 0; i < 3 && n; i++) { chain.push(n.tagName.toLowerCase() + (n.className && typeof n.className === 'string' ? '.' + n.className.split(/\s+/).slice(0, 3).join('.') : '')); n = n.parentElement; }
                bad.push({
                    tag: el.tagName.toLowerCase(),
                    cls: typeof el.className === 'string' ? el.className.slice(0, 90) : '',
                    chain: chain.join(' < '),
                    text: (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40),
                    left: Math.round(r.left),
                    right: Math.round(r.right),
                    w: Math.round(r.width),
                });
            }
        }
        const bar = document.querySelector('header');
        const barKids = bar
            ? Array.from(bar.querySelectorAll('a,button')).map((b) => {
                  const r = b.getBoundingClientRect();
                  return {
                      label: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 18),
                      left: Math.round(r.left),
                      right: Math.round(r.right),
                      shown: r.width > 0,
                  };
              })
            : [];
        return {
            vw,
            scrollW: document.documentElement.scrollWidth,
            outsideCount: bad.length,
            outside: bad.slice(0, 12),
            barKids,
        };
    });
    console.log(`${w}x${h}`, JSON.stringify(probe));
    await context.close();
}
await browser.close();
