import type { Page } from 'playwright';
import type { ScenesProject } from './scenes.schema';

const undrawable = (message: string): Error => Object.assign(new Error(message), {
    code: 'SCENES_PREPARATION_UNDRAWABLE',
    retryable: false,
});

/** Check the actual compositor document before capturing any frames. */
export const assertSceneDocumentDrawable = async (
    page: Pick<Page, 'evaluate'>,
    project: ScenesProject,
    /**
     * Scenes the no-on-video-text rule emptied on purpose, carried on the job by the API.
     *
     * The caption band is the text layer, so a scene whose only component was `kinetic` has nothing
     * over the picture once the rule strips it. That is the ad's own choice and it draws: the frame
     * keeps its ground and the caption carries the line. Listed explicitly so a scene that is empty
     * for any other reason is still refused here.
     */
    captionOnly: readonly string[] = []
): Promise<void> => {
    const skipped = await page.evaluate(() =>
        (window as unknown as { __SCENES_SKIPPED__?: string[] }).__SCENES_SKIPPED__ ?? []
    );
    if (skipped.length) {
        const names = skipped.map((entry) => {
            const separator = entry.lastIndexOf(':');
            const id = entry.slice(0, separator);
            const index = project.scenes.findIndex((scene) => scene.id === id);
            return index < 0 ? entry : `scene ${(project.sceneOffset ?? 0) + index + 1} (${id}): ${entry.slice(separator + 1)}`;
        });
        throw undrawable(`The scenes engine could not draw ${names.join(', ')}.`);
    }

    const empty = project.scenes.flatMap((scene, index) => scene.components.length || captionOnly.includes(scene.id) ? [] : [{
        number: (project.sceneOffset ?? 0) + index + 1,
        id: scene.id,
        query: scene.backdrop?.query,
    }]);
    if (!empty.length) return;
    const missing = await page.evaluate(async (scenes) => {
        const images = (window as unknown as { __IMAGES__?: Record<string, string> }).__IMAGES__;
        return (await Promise.all(scenes.map(async (scene) => {
            const src = scene.query ? images?.[scene.query] : undefined;
            if (!src) return scene;
            const image = new Image();
            image.src = src;
            const decoded = await new Promise<boolean>((resolve) => {
                const timer = setTimeout(() => resolve(false), 5000);
                image.decode().then(() => resolve(image.naturalWidth > 0), () => resolve(false))
                    .finally(() => clearTimeout(timer));
            });
            return decoded ? null : scene;
        }))).find((scene) => scene !== null);
    }, empty);
    if (missing) throw undrawable(`Scene ${missing.number} (${missing.id}) has no drawable component or usable background.`);
};
