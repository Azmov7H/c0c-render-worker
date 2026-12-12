import { chromium } from 'playwright';
import fs from 'node:fs';

const outDir = process.argv[2] || '/tmp/phone';
const tag = process.argv[3] || 'after';
const url = process.argv[4] || 'http://127.0.0.1:3000/ar/phone-harness';
fs.mkdirSync(outDir, { recursive: true });

const sizes = [
    { w: 390, h: 844 },
    { w: 360, h: 740 },
];

const browser = await chromium.launch();
for (const { w, h } of sizes) {
    const context = await browser.newContext({
        viewport: { width: w, height: h },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        colorScheme: 'dark',
    });
    await context.addCookies([
        { name: 'auth_session', value: 'stub-session', domain: '127.0.0.1', path: '/' },
        { name: 'NEXT_LOCALE', value: 'ar', domain: '127.0.0.1', path: '/' },
        { name: 'theme', value: 'dark', domain: '127.0.0.1', path: '/' },
    ]);
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch((e) => console.log('NAV', e.message));
    await page.waitForTimeout(2000);
    await page.screenshot({ path: `${outDir}/${tag}-${w}x${h}.png`, fullPage: true });

    const probe = await page.evaluate(() => {
        const headers = Array.from(document.querySelectorAll('header'));
        const header = headers.find((el) => el.className.includes('rounded-2xl')) || headers[0];
        const hr = header ? header.getBoundingClientRect() : null;
        const buttons = Array.from(header ? header.querySelectorAll('button') : []).map((b) => {
            const r = b.getBoundingClientRect();
            return {
                label: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 28),
                left: Math.round(r.left),
                right: Math.round(r.right),
                top: Math.round(r.top),
            };
        });
        const outside = [];
        if (hr) {
            for (const el of Array.from(header.querySelectorAll('*'))) {
                const r = el.getBoundingClientRect();
                if (r.width === 0) continue;
                if (r.left < hr.left - 1 || r.right > hr.right + 1) {
                    outside.push({
                        tag: el.tagName.toLowerCase(),
                        text: (el.textContent || '').trim().slice(0, 24),
                        left: Math.round(r.left),
                        right: Math.round(r.right),
                    });
                }
            }
        }
        return {
            docScrollW: document.documentElement.scrollWidth,
            clientW: document.documentElement.clientWidth,
            header: hr ? { left: Math.round(hr.left), right: Math.round(hr.right) } : null,
            buttons,
            outside: outside.slice(0, 6),
            outsideCount: outside.length,
            headers: headers.map((el) => {
                const r = el.getBoundingClientRect();
                const kids = Array.from(el.querySelectorAll('button')).map((b) => {
                    const br = b.getBoundingClientRect();
                    return {
                        label: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 24),
                        cls: b.className.includes('w-full') ? 'has-w-full' : 'no-w-full',
                        left: Math.round(br.left),
                        right: Math.round(br.right),
                        top: Math.round(br.top),
                    };
                });
                return {
                    cls: el.className.slice(0, 40),
                    left: Math.round(r.left),
                    right: Math.round(r.right),
                    h: Math.round(r.height),
                    kids,
                };
            }),
        };
    });
    console.log(`${w}x${h}`, JSON.stringify(probe));
    await context.close();
}
await browser.close();
