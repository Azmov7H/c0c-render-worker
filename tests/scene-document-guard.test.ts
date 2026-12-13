import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Page } from 'playwright';
import { assertSceneDocumentDrawable } from '../src/modules/advertisements/scene-document-guard';
import type { Scene, ScenesProject } from '../src/modules/advertisements/scenes.schema';

const page = { evaluate: async (fn: (arg?: unknown) => unknown, arg?: unknown) => fn(arg) } as Pick<Page, 'evaluate'>;
const project = (components: Scene['components'] = []) => ({
    sceneOffset: 6, scenes: [{ id: 'beat-7', components, backdrop: { query: 'photo', dim: 0.72 } }],
}) as ScenesProject;
afterEach(() => vi.unstubAllGlobals());

describe('worker scene document guard before frame capture', () => {
    it('refuses an old empty scene whose background did not resolve', async () => {
        vi.stubGlobal('window', { __IMAGES__: {} });
        await expect(assertSceneDocumentDrawable(page, project())).rejects.toMatchObject({
            code: 'SCENES_PREPARATION_UNDRAWABLE', retryable: false,
            message: 'Scene 7 (beat-7) has no drawable component or usable background.',
        });
    });

    it('refuses a skipped component rather than encoding it as a success', async () => {
        vi.stubGlobal('window', { __SCENES_SKIPPED__: ['beat-7:cta'] });
        await expect(assertSceneDocumentDrawable(page, project([{ kind: 'cta', props: { line: 'Watch more', at: 0 } }]))).rejects.toMatchObject({
            code: 'SCENES_PREPARATION_UNDRAWABLE', retryable: false,
            message: 'The scenes engine could not draw scene 7 (beat-7): cta.',
        });
    });

    it('accepts a photo-only scene when the image decodes', async () => {
        vi.stubGlobal('window', { __IMAGES__: { photo: 'data:image/png;base64,fixture' } });
        vi.stubGlobal('Image', class { naturalWidth = 1280; async decode() {} });
        await expect(assertSceneDocumentDrawable(page, project())).resolves.toBeUndefined();
    });
});
