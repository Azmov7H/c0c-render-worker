import { chromium } from 'playwright';
import fs from 'node:fs';

const outDir = '/tmp/phone';
const tag = process.argv[2] || 'pending';
const url = 'http://127.0.0.1:3000/ar/phone-harness';
fs.mkdirSync(outDir, { recursive: true });

const prep = {
    success: true,
    data: {
        id: 'prep-1',
        projectId: 'project-1',
        userId: 'user-1',
        status: 'completed',
        context: {
            title: 'حملة إعلانية',
            idea: 'متجر إلكتروني',
            language: 'ar',
            direction: 'rtl',
            generatedAt: '2026-01-01T00:00:00.000Z',
        },
        contentPackageReady: true,
        progress: { percent: 100, completed: 4, total: 4 },
        resources: [],
        updatedAt: '2026-01-02T00:00:00.000Z',
    },
};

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
    });
    await context.addCookies([
        { name: 'auth_session', value: 'stub-session', domain: '127.0.0.1', path: '/' },
        { name: 'NEXT_LOCALE', value: 'ar', domain: '127.0.0.1', path: '/' },
    ]);
    const page = await context.newPage();
    page.on('requestfailed', (r) => { if (!r.url().includes('_next')) console.log('FAILED', r.url().slice(0, 90), r.failure()?.errorText); });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => console.log('NAV', e.message));
    await page.waitForTimeout(2500);

    const cta = page.getByRole('button', { name: /توليد/ }).first();
    console.log('prep-text', await page.locator('#generate-preparation-state').count());
    const enabled = await cta.isEnabled().catch(() => false);
    console.log(`${w}x${h} cta-enabled=${enabled}`);
    if (enabled) await cta.click().catch((e) => console.log('CLICK', e.message));
    await page.waitForTimeout(3000);

    const state = await page.evaluate(() => {
        const bar = Array.from(document.querySelectorAll('header')).find((el) => el.className.includes('rounded-2xl'));
        const text = bar ? bar.innerText.replace(/\n+/g, ' | ').slice(0, 220) : 'no header';
        return { text, h: bar ? Math.round(bar.getBoundingClientRect().height) : 0 };
    });
    console.log(`${w}x${h} header="${state.text}" height=${state.h}`);
    await page.screenshot({ path: `${outDir}/${tag}-${w}x${h}.png`, fullPage: true });
    await context.close();
}
await browser.close();
