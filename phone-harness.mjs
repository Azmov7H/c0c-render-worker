import { chromium } from 'playwright';
import fs from 'node:fs';

const outDir = process.argv[2] || '/tmp/phone';
const tag = process.argv[3] || 'before';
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
    await context.addInitScript(() => {
        try { window.localStorage.setItem('theme', 'dark'); } catch {}
    });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 160)); });
    await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch((e) => console.log('NAV', e.message));
    await page.waitForTimeout(2500);
    const path = `${outDir}/${tag}-${w}x${h}.png`;
    await page.screenshot({ path, fullPage: true });
    const doc = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        h: document.documentElement.scrollHeight,
        text: document.body.innerText.slice(0, 200).replace(/\n/g, ' | '),
    }));
    console.log(`${w}x${h}`, JSON.stringify(doc));
    await context.close();
}
await browser.close();
