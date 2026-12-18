import { describe, expect, it } from 'vitest';

import { SCENES_ENGINE_JS } from '../src/modules/advertisements/scenes-engine-assets';

/**
 * The engine's inline script has to parse.
 *
 * It is emitted inside a template string, so TypeScript never sees it: a stray line in that string
 * compiles, type-checks, passes every test in this suite and fails only when a scene reaches that line
 * in a browser - which is how a two-panel scene shipped broken on 18 December. This parses the string
 * the way the browser will, so a syntax error costs a second here instead of a render.
 */
describe('the engine script the page runs', () => {
    it('parses as JavaScript', () => {
        expect(SCENES_ENGINE_JS.length).toBeGreaterThan(10_000);
        expect(() => new Function(SCENES_ENGINE_JS)).not.toThrow();
    });
});
