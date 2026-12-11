/**
 * How a scene divides its height between the drawing and the words.
 *
 * One scene is a column of a fixed height, and every component in it has to share that height. The
 * rule lives here, in TypeScript, and the engine runs the same arithmetic as a string so the page and
 * the tests cannot drift apart: `tests/unit/scene-layout.test.ts` evaluates SCENE_SHARES_JS and
 * asserts it returns exactly what sceneShares returns for the same inputs.
 *
 * This exists because a board and a kinetic in one scene used to be laid out independently: the map
 * asked for a frame as wide as the scene and the kinetic was drawn at its own size underneath, which
 * pushed it under the caption band and clipped it in every frame of that scene.
 */
export const SCENE_GAP = 40;

export interface SceneShares {
    /** Height the drawing may take, in px. */
    blockShare: number;
    /** Height the words may take, in px. */
    textShare: number;
    /** The whole room the components have, after the gaps between them. */
    room: number;
}

export const sceneShares = (height: number, count: number, hasBlocks: boolean, hasTexts: boolean): SceneShares => {
    const n = Math.max(1, count);
    const room = Math.max(60, height - SCENE_GAP * (n - 1));
    if (hasBlocks && hasTexts) {
        // The drawing leads: two thirds of the room, the words take the rest and are sized to fit it.
        return { room, blockShare: Math.floor(room * 0.72), textShare: Math.floor(room * 0.28) };
    }
    return { room, blockShare: room, textShare: room };
};

/** The same rule as JavaScript, for the page. */
export const SCENE_SHARES_JS = `
function sceneShares(height, count, hasBlocks, hasTexts) {
  var n = Math.max(1, count);
  var gap = ${SCENE_GAP};
  var room = Math.max(60, height - gap * (n - 1));
  if (hasBlocks && hasTexts) return { room: room, blockShare: Math.floor(room * 0.72), textShare: Math.floor(room * 0.28) };
  return { room: room, blockShare: room, textShare: room };
}
`;
