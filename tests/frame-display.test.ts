import { chromium, type Browser } from 'playwright';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { deriveProjectIdentity } from '../src/modules/advertisements/identity';
import { renderMotionHtml } from '../src/modules/advertisements/motion-engine';
import type { MotionProject } from '../src/modules/advertisements/motion.schema';
import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { SCENES_SCHEMA_VERSION } from '../src/modules/advertisements/scenes.schema';

/**
 * What the frame actually shows, not what the document says it could show.
 *
 * The chip was decided correctly and its element was in the DOM with the right text, and it was still
 * never on screen: the scene object handed to the seek loop did not carry it, so it stayed
 * display:none for the whole video. A test that calls the decision function passes that. Only a
 * document that is actually run, seeked into a scene, and asked for its computed display catches it.
 *
 * So this file runs the real documents in a real browser and asserts the display state of the chip
 * and the channel mark at two different seeks: on the scene they belong to, and off it.
 */
const BASE = { width: 1280, height: 720, fps: 25 };

const plan = () => ({
    version: SCENES_SCHEMA_VERSION,
    language: 'ar' as const,
    direction: 'rtl' as const,
    topic: 'المفاعل',
    theme: {
        name: 'Avyra dark',
        background: '#07090b',
        surface: '#161618',
        surfaceRaised: '#27272a',
        accent: '#b38bf9',
        positive: '#34d399',
        warning: '#f59e0b',
        danger: '#f43e5c',
        text: '#ffffff',
        textMuted: '#a1a1aa',
        displayFont: 'Space Grotesk',
        monoFont: 'DejaVu Sans Mono',
    },
    scenes: [
        {
            id: 's1',
            section: 'القصة',
            start: 0,
            end: 5,
            narration: 'كيف يعمل المفاعل',
            words: [
                ['كيف', 0, 0.5],
                ['يعمل', 0.5, 1],
                ['المفاعل', 1, 1.5],
            ],
            components: [
                { kind: 'kinetic', props: { words: [{ text: 'كيف', at: 0 }] } },
                { kind: 'term', props: { text: 'المفاعل النووي' } },
            ],
            backdrop: { query: 'reactor', dim: 0.72 },
        },
        {
            id: 's2',
            section: 'القصة',
            start: 5,
            end: 10,
            narration: 'ثم يبرد',
            words: [
                ['ثم', 5, 5.5],
                ['يبرد', 5.5, 6],
            ],
            components: [{ kind: 'kinetic', props: { words: [{ text: 'ثم', at: 5 }] } }],
            backdrop: { query: 'reactor', dim: 0.72 },
        },
    ],
});

const motion = () =>
    ({
        schemaVersion: 'motion.v1',
        contentLanguage: 'ar',
        totalDurationSec: 8,
        scenes: ['scene-1', 'scene-2'].map((id, index) => ({
            sceneId: id,
            id,
            intent: 'a beat',
            durationSec: 4,
            language: 'ar',
            direction: 'rtl',
            term: index === 0 ? 'المفاعل النووي' : 'التبريد',
            transitionIn: { type: 'fade', durationSec: 0.3 },
            transitionOut: { type: 'fade', durationSec: 0.3 },
            layers: [],
        })),
    }) as unknown as MotionProject;

let browser: Browser;
let directory: string;

const open = async (html: string, name: string) => {
    const file = join(directory, `${name}.html`);
    writeFileSync(file, html, 'utf8');
    const page = await browser.newPage({ viewport: { width: BASE.width, height: BASE.height } });
    await page.goto(`file://${file}`);
    await page.waitForFunction(() => typeof (window as unknown as { __seek?: unknown }).__seek === 'function');
    return page;
};

const displayAt = async (page: Awaited<ReturnType<typeof open>>, selector: string, at: number) => {
    await page.evaluate((t) => (window as unknown as { __seek: (t: number) => void }).__seek(t), at);
    await page.waitForTimeout(120);
    return page.evaluate((sel) => {
        const node = document.querySelector(sel);
        if (!node) return { display: 'missing', height: 0 };
        const box = node.getBoundingClientRect();
        return { display: getComputedStyle(node).display, height: Math.round(box.height) };
    }, selector);
};

beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'frame-display-'));
    browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
}, 60_000);

afterAll(async () => {
    await browser?.close();
});

describe('what the frame displays', () => {
    it('shows the scenes chip on its own scene and hides it on the next one', async () => {
        const page = await open(
            renderScenesHtml(plan() as never, { ...BASE, captions: false, mark: 'أسئلة نص الليل' }),
            'scenes'
        );

        const on = await displayAt(page, '[data-chip="s1"]', 1);
        const off = await displayAt(page, '[data-chip="s1"]', 6);

        expect(on.display, 'the chip on its own scene').not.toBe('none');
        expect(on.height).toBeGreaterThan(0);
        expect(off.display, 'the chip once its scene has gone').toBe('none');

        // The channel mark is on the picture for the whole video in this engine.
        const mark = await displayAt(page, '#channel-mark', 6);
        expect(mark.display).not.toBe('none');
        expect(mark.height).toBeGreaterThan(0);
        await page.close();
    }, 60_000);

    it('shows the motion chip and the channel mark of the scene it is showing, and only those', async () => {
        const page = await open(
            renderMotionHtml(motion(), {
                ...BASE,
                autoplay: false,
                watermark: false,
                captions: false,
                identity: { ...deriveProjectIdentity({ platform: 'youtube', channelName: 'أسئلة نص الليل' }) },
            } as unknown as Parameters<typeof renderMotionHtml>[1]),
            'motion'
        );

        // Inside scene one: its chip and its mark are on, the other scene's are off.
        // An identity brings the 2.4s intro, so scene one runs from 2.4s. Inside it: its chip and its
        // mark are on, the other scene's are off.
        const chip1 = await displayAt(page, '[data-chip="scene-1"]', 3.5);
        const mark1 = await displayAt(page, '[data-mark="scene-1"]', 3.5);
        const chip2 = await displayAt(page, '[data-chip="scene-2"]', 3.5);
        const mark2 = await displayAt(page, '[data-mark="scene-2"]', 3.5);
        expect(chip1.display, 'scene one chip').not.toBe('none');
        expect(chip1.height).toBeGreaterThan(0);
        expect(mark1.display, 'scene one mark').not.toBe('none');
        expect(chip2.display, 'scene two chip while scene one plays').toBe('none');
        expect(mark2.display, 'scene two mark while scene one plays').toBe('none');

        // Inside scene two: the other way round.
        const chip1b = await displayAt(page, '[data-chip="scene-1"]', 8);
        const chip2b = await displayAt(page, '[data-chip="scene-2"]', 8);
        const mark1b = await displayAt(page, '[data-mark="scene-1"]', 8);
        const mark2b = await displayAt(page, '[data-mark="scene-2"]', 8);
        expect(chip1b.display, 'scene one chip once it has gone').toBe('none');
        expect(chip2b.display, 'scene two chip').not.toBe('none');
        expect(chip2b.height).toBeGreaterThan(0);
        expect(mark1b.display, 'scene one mark once it has gone').toBe('none');
        expect(mark2b.display, 'scene two mark').not.toBe('none');
        await page.close();
    }, 60_000);
});
