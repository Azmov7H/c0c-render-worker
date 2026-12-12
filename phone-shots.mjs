/**
 * Screenshot the project workspace at phone widths, with the API stubbed.
 *
 * The overlap and the clipped button only happen at a real viewport width, so this renders the real
 * app (real layout, real components) and answers every API call from fixtures instead of a server.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const outDir = process.argv[2] ?? '/tmp/phone';
const sizes = [
    { name: '390x844', width: 390, height: 844 },
    { name: '360x740', width: 360, height: 740 },
];

const user = { id: 'user-1', email: 'a@b.test', firstName: 'Ali', lastName: 'Nagy', plan: 'starter', onboardingCompleted: true };
const project = {
    _id: 'project-1',
    id: 'project-1',
    title: 'Next js',
    idea: 'اشرح Next.js',
    description: null,
    platform: 'youtube',
    tone: 'educational',
    status: 'draft',
    contentFormat: null,
    durationSeconds: 88,
    language: 'ar',
    createdAt: '2026-12-10T20:00:00.000Z',
    updatedAt: '2026-12-10T23:58:00.000Z',
    ownerId: 'user-1',
    userId: 'user-1',
    role: 'owner',
    myRole: 'owner',
    identity: null,
};
const ad = {
    id: 'ad-1',
    _id: 'ad-1',
    projectId: 'project-1',
    status: 'ready',
    aspectRatio: '16:9',
    contentLanguage: 'ar',
    direction: 'rtl',
    typographyProfile: 'modern',
    captions: true,
    onVideoText: false,
    languageSource: 'content-detected',
    languageConfidence: 0.92,
    languageConfirmed: true,
    voiceSource: 'uploaded',
    voiceLanguage: 'en',
    voiceover: null,
    audioAssetId: null,
    audioAnalysis: null,
    motionVersion: 3,
    compositionHash: 'hash-1',
    motionGeneratedBy: 'ai',
    motionFallbackReason: null,
    imageDegradation: null,
    renderStale: false,
    videoStyle: 'images',
    typeface: 'tajawal',
    drawnWith: 'motion',
    drawFallbackReason: null,
    latestRenderJobId: null,
    posterUrl: null,
    mp4Url: 'https://res.cloudinary.com/demo/video/upload/v1/ad.mp4',
    lastRenderedAt: '2026-12-11T00:09:00.000Z',
    createdAt: '2026-12-10T23:50:00.000Z',
    updatedAt: '2026-12-11T00:09:00.000Z',
};
const detail = {
    advertisement: ad,
    project,
    script: { id: 'script-1', sections: [], updatedAt: '2026-12-10T23:50:00.000Z' },
    images: [],
    audio: null,
    voiceover: null,
    plan: { resolution: '720p', fps: 30, watermark: true },
    renderJobs: [],
};

const routes = [
    [/\/auth\/me$/, () => ({ success: true, data: { user } })],
    [/\/auth\/session$/, () => ({ success: true, data: { user } })],
    [/\/projects\/project-1\/members/, () => ({ success: true, data: [] })],
    [/\/projects\/project-1\/preparation/, () => ({ success: true, data: { steps: [], resources: [], ready: false } })],
    [/\/projects\/project-1(\?|$)/, () => ({ success: true, data: project })],
    [/\/advertisements\/ad-1(\?|$)/, () => ({ success: true, data: detail })],
    [/\/advertisements\?/, () => ({ success: true, data: [ad] })],
    [/\/advertisements$/, () => ({ success: true, data: [ad] })],
    [/\/notifications/, () => ({ success: true, data: [] })],
    [/\/credits|wallet|balance/, () => ({ success: true, data: { balance: 94, currency: 'credit' } })],
];

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const written = [];
for (const size of sizes) {
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 2 });
    await context.addCookies([
        { name: 'auth_session', value: 'stub-session', domain: '127.0.0.1', path: '/' },
        { name: 'NEXT_LOCALE', value: 'ar', domain: '127.0.0.1', path: '/' },
    ]);
    await context.addInitScript(() => {
        window.localStorage.setItem('theme', 'dark');
        document.documentElement.classList.add('dark');
    });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
    await page.route('**/api/v1/**', async (route) => {
        const url = route.request().url();
        console.log('API', route.request().method(), url.replace('http://127.0.0.1:3000', ''));
        const hit = routes.find(([pattern]) => pattern.test(url));
        const body = hit ? hit[1]() : { success: true, data: null };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto('http://127.0.0.1:3000/ar/projects/project-1', { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(1500);
    const file = `${outDir}/${process.argv[3] ?? 'shot'}-${size.name}.png`;
    await page.screenshot({ path: file, fullPage: true });
    written.push({ file, url: page.url() });
    await context.close();
}
await browser.close();
console.log(JSON.stringify(written, null, 1));
