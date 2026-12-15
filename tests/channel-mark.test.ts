import { describe, expect, it } from 'vitest';

import { deriveProjectIdentity, identityForProject } from '../src/modules/advertisements/identity';
import { renderMotionHtml } from '../src/modules/advertisements/motion-engine';
import type { MotionProject } from '../src/modules/advertisements/motion.schema';

/**
 * The channel's own mark, on every scene.
 *
 * The reference a person sent carries one small white channel label in the top right of every shot.
 * A render cannot be produced today (the month's render pool is spent until 1 January), so the proof
 * has to be the frame document itself: how many marks it holds, whose text they carry, and where they
 * sit relative to the scene nodes that the camera push transforms.
 *
 * Three things are pinned here because each one is a way this goes wrong silently:
 *
 *   1. One mark per scene, not one per video. A single frame-level mark is invisible in a document
 *      diff and would survive a future change that renders scenes as separate documents or clips, so
 *      the count is asserted against the scene count for one scene and for five.
 *   2. The mark is not inside a scene. The player scales and drifts the scene node, so a mark drawn
 *      inside one would slide across the picture with the photo.
 *   3. The text is the project's, never our own brand and never a fixed string. An identity stored
 *      before marks existed still gets a derived one instead of drawing nothing.
 */
const scene = (id: string, durationSec = 4) => ({
    id,
    sceneId: id,
    durationSec,
    intent: 'a beat of the narration',
    transitionIn: { type: 'fade', durationSec: 0.3 },
    transitionOut: { type: 'fade', durationSec: 0.3 },
    layers: [],
});

const motionOf = (ids: string[]) =>
    ({
        schemaVersion: 'motion.v1',
        contentLanguage: 'ar',
        scenes: ids.map((id) => scene(id)),
    }) as unknown as MotionProject;

const render = (ids: string[], identity: unknown) =>
    renderMotionHtml(motionOf(ids), {
        width: 1080,
        height: 1920,
        fps: 30,
        autoplay: false,
        watermark: false,
        captions: false,
        identity,
    } as unknown as Parameters<typeof renderMotionHtml>[1]);

const marksOf = (html: string) =>
    [...html.matchAll(/<span class="ad-channel-mark" data-mark="([^"]+)">([^<]*)<\/span>/g)].map((m) => ({
        scene: m[1],
        text: m[2],
    }));

const ownIdentity = (text: string) => ({ ...deriveProjectIdentity({ platform: 'youtube' }), mark: { text } });

describe('the channel mark', () => {
    it('is emitted once per scene, not once per video', () => {
        const one = marksOf(render(['scene-1'], ownIdentity('أسئلة نص الليل')));
        expect(one).toHaveLength(1);

        const five = marksOf(render(['scene-1', 'scene-2', 'scene-3', 'scene-4', 'scene-5'], ownIdentity('أسئلة نص الليل')));
        expect(five).toHaveLength(5);
        // Every scene carries one, and no scene carries two.
        expect(five.map((m) => m.scene)).toEqual(['scene-1', 'scene-2', 'scene-3', 'scene-4', 'scene-5']);
        expect(new Set(five.map((m) => m.scene)).size).toBe(5);
    });

    it('draws the mark outside every scene, so the camera push cannot drag it', () => {
        const html = render(['scene-1', 'scene-2'], ownIdentity('أسئلة نص الليل'));

        // The marks live in their own overlay, after the scene stack.
        expect(html).toContain('id="ad-marks"');
        expect(html.indexOf('id="ad-marks"')).toBeGreaterThan(html.lastIndexOf('class="ad-scene"'));

        // No scene element contains a mark.
        const sections = [...html.matchAll(/<section class="ad-scene"[\s\S]*?<\/section>/g)].map((m) => m[0]);
        expect(sections).toHaveLength(2);
        for (const section of sections) expect(section).not.toContain('ad-channel-mark');
    });

    it("carries the project's own text, not our brand and not a fixed string", () => {
        const html = render(['scene-1'], ownIdentity('أسئلة نص الليل'));

        expect(marksOf(html).every((m) => m.text === 'أسئلة نص الليل')).toBe(true);
        // Neither our brand nor the reference brand is ever the mark.
        expect(marksOf(html).some((m) => /Zero Dev|Avyra/.test(m.text))).toBe(false);
        // With the plan watermark off, our own chrome is not drawn at all.
        expect(html).not.toContain('<div class="ad-watermark"');
    });

    it('derives a mark for a project that has none stored, from its name and then its platform', () => {
        const named = identityForProject({ platform: 'youtube', title: 'أسئلة نص الليل' });
        expect(named.mark?.text).toBe('أسئلة نص الليل');
        expect(marksOf(render(['scene-1'], named))[0].text).toBe('أسئلة نص الليل');

        // A stored identity from before marks existed still draws one.
        const stored = deriveProjectIdentity({ platform: 'youtube' }) as Record<string, unknown>;
        delete (stored as { mark?: unknown }).mark;
        const upgraded = identityForProject({ platform: 'youtube', title: 'قناة المريخ', identity: stored });
        expect(upgraded.mark?.text).toBe('قناة المريخ');

        // Nothing to derive from at all: the platform's own name, never our brand.
        const bare = identityForProject({ platform: 'tiktok' });
        expect(bare.mark?.text).toBe('TikTok');
        expect(marksOf(render(['scene-1'], bare))[0].text).toBe('TikTok');
    });

    it('draws no mark at all when the identity has nothing to put in one', () => {
        const html = render(['scene-1'], { ...deriveProjectIdentity({ platform: 'youtube' }), mark: undefined });

        expect(html).not.toContain('id="ad-marks"');
        expect(html).not.toContain('<span class="ad-channel-mark"');
    });

    it('is shown and hidden with its own scene rather than fading with the crossfade', () => {
        const html = render(['scene-1', 'scene-2'], ownIdentity('أسئلة نص الليل'));

        // Hidden by default, so a scene that never became active draws no mark.
        expect(html).toMatch(/\.ad-channel-mark \{[^}]*display: none;/);
        // The player turns the mark on for the active scene and off for the others.
        expect(html).toContain("var mark = document.querySelector('[data-mark=\"' + scene.id + '\"]');");
        expect(html).toContain("if (mark) mark.style.display = 'block';");
        expect(html).toContain("if (mark) mark.style.display = 'none';");
        // Its opacity is not tied to the picture's, which is what would make it pulse at every cut.
        expect(html).not.toContain('mark.style.opacity');
    });
});
