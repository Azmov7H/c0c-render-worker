import { writeFileSync, readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { renderScenesHtml } from '../src/modules/advertisements/scenes-engine';

describe('emit scenes html', () => {
    it('writes the local document', () => {
        const plan = JSON.parse(readFileSync('/tmp/plan.json', 'utf8'));
        const backdrops = JSON.parse(readFileSync('/tmp/backdrops.json', 'utf8'));
        const images: Record<string, string> = {};
        for (const [id, url] of Object.entries(backdrops)) images[id] = url as string;
        // also key the plan's backdrop queries onto their scene URLs so the photos resolve locally
        for (const scene of plan.scenes) if (scene.backdrop && images[scene.id]) images[scene.backdrop.query] = images[scene.id];
        const html = renderScenesHtml(plan, { width: 1280, height: 720, fps: 30, images });
        writeFileSync('/tmp/scenes.html', html);
        const cues = plan.scenes.filter((s: any) => s.components?.length).map((s: any) => ({ id: s.id, start: s.start, comp: s.components[0].kind, at: s.components[0].props?.at ?? 0, words: (s.words || []).length }));
        writeFileSync('/tmp/cues.json', JSON.stringify(cues, null, 1));
    });
});
