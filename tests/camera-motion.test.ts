// The camera moves exist so a photograph does not sit still like a slide. That is a claim about
// pixels, so it is checked in pixels: the same scene is drawn at the start and at the end of its
// move, the two frames must differ, and the photo must still cover the whole frame at both ends.
import { chromium, type Page } from 'playwright';
import { describe, expect, it } from 'vitest';

import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';
import { SCENES_SCHEMA_VERSION, validateScenesProject } from '../src/modules/advertisements/scenes.schema';

const WIDTH = 720;
const HEIGHT = 1280;
const BACKGROUND = '#09090b';
const SCENE_SECONDS = 4;

/** A busy picture, not a gradient: a move across a flat wash is invisible. */
const PHOTO =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">' +
            '<rect width="1600" height="900" fill="#3f4a55"/>' +
            Array.from({ length: 60 }, (_, i) => {
                const fill = ['#c8642f', '#2f8cc8', '#e0d5a8', '#6f4f8f', '#2f8c5a'][i % 5];
                return `<circle cx="${(i * 137) % 1600}" cy="${(i * 211) % 900}" r="${
                    40 + (i % 5) * 30
                }" fill="${fill}" fill-opacity="0.75"/>`;
            }).join('') +
            '</svg>'
    );

const theme = {
    name: 'Avyra dark',
    background: BACKGROUND,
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
};

/**
 * The engine picks a scene's camera move by its index in the plan, so a scene is put on the move
 * under test by placing that many scenes before it.
 */
const documentFor = (moveIndex: number): string => {
    const scene = (id: string, index: number, withPhoto: boolean) => ({
        id,
        section: withPhoto ? 'القصة' : 'المشكلة',
        start: index * SCENE_SECONDS,
        end: (index + 1) * SCENE_SECONDS,
        narration: 'صورة',
        words: [['صورة', 0.1, 0.6]],
        components: [{ kind: 'kinetic', props: { words: [{ text: 'صورة', at: 0 }] } }],
        ...(withPhoto ? { backdrop: { query: 'photo', dim: 0.55 } } : {}),
    });
    const scenes = Array.from({ length: moveIndex }, (_, i) => scene(`fill-${i}`, i, false));
    scenes.push(scene(`camera-${moveIndex}`, moveIndex, true));
    const parsed = validateScenesProject({
        version: SCENES_SCHEMA_VERSION,
        language: 'ar',
        direction: 'rtl',
        topic: 'حركة الكاميرا',
        theme,
        scenes,
    });
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    return renderScenesHtml(parsed.project, { width: WIDTH, height: HEIGHT, images: { photo: PHOTO } });
};

const load = async (page: Page, html: string): Promise<void> => {
    await page.setContent(html);
    await page.waitForFunction(
        () => (window as unknown as { __ready?: boolean }).__ready === true,
        null,
        { timeout: 30_000 }
    );
};

const frame = async (page: Page, at: number): Promise<Buffer> => {
    await page.evaluate((t) => (window as unknown as { __seek(v: number): void }).__seek(t), at);
    return page.screenshot({ type: 'png' });
};

/** Mean per-channel difference between two screenshots, in 0-255. */
const meanDiff = (page: Page, a: Buffer, b: Buffer): Promise<number> =>
    page.evaluate(
        async ([first, second]) => {
            const decode = (b64: string) =>
                new Promise<ImageData>((resolve) => {
                    const img = new Image();
                    img.onload = () => {
                        const canvas = document.createElement('canvas');
                        canvas.width = img.width;
                        canvas.height = img.height;
                        const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
                        ctx.drawImage(img, 0, 0);
                        resolve(ctx.getImageData(0, 0, img.width, img.height));
                    };
                    img.src = `data:image/png;base64,${b64}`;
                });
            const [left, right] = await Promise.all([decode(first), decode(second)]);
            let total = 0;
            for (let i = 0; i < left.data.length; i += 4) {
                total +=
                    Math.abs(left.data[i] - right.data[i]) +
                    Math.abs(left.data[i + 1] - right.data[i + 1]) +
                    Math.abs(left.data[i + 2] - right.data[i + 2]);
            }
            return total / (left.data.length / 4) / 3;
        },
        [a.toString('base64'), b.toString('base64')]
    );

/** Whether any corner shows the stage's own background, which means the photo pulled away. */
const showsBackground = (page: Page, shot: Buffer): Promise<boolean> =>
    page.evaluate(
        async ([b64, background]) => {
            const img = await new Promise<HTMLImageElement>((resolve) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.src = `data:image/png;base64,${b64}`;
            });
            const canvas = document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
            ctx.drawImage(img, 0, 0);
            const at = (x: number, y: number) =>
                Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3))
                    .map((n) => n.toString(16).padStart(2, '0'))
                    .join('');
            const wanted = background.replace('#', '').toLowerCase();
            return [
                at(2, 2),
                at(img.width - 3, 2),
                at(2, img.height - 3),
                at(img.width - 3, img.height - 3),
            ].some((hex) => hex === wanted);
        },
        [shot.toString('base64'), BACKGROUND]
    );

describe('camera moves on a photo backdrop', () => {
    it('moves the picture across its scene without uncovering the frame', async () => {
        const browser = await chromium.launch();
        try {
            const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
            for (const move of [0, 1, 2]) {
                await load(page, documentFor(move));
                const first = move * SCENE_SECONDS;
                // Inside the move: the photo has faded in, and the scene's exit has not begun.
                const start = await frame(page, first + 0.5);
                const end = await frame(page, first + SCENE_SECONDS - 0.7);
                // The same moment drawn twice is the floor: the document is deterministic, so
                // anything above it is the camera and not noise.
                const repeated = await frame(page, first + SCENE_SECONDS - 0.7);
                const control = await meanDiff(page, end, repeated);
                expect(control, `move ${move} is not deterministic`).toBeLessThan(0.2);
                expect(await meanDiff(page, start, end), `move ${move} moved nothing`).toBeGreaterThan(1.5);
                expect(await showsBackground(page, start), `move ${move} uncovered the frame`).toBe(false);
                expect(await showsBackground(page, end), `move ${move} uncovered the frame`).toBe(false);
            }
        } finally {
            await browser.close();
        }
    }, 120_000);
});
