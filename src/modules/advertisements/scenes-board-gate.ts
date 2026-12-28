import { spawn } from 'child_process';

import type { Page } from 'playwright';

import { SceneUndrawableError } from './scene-refusal';
import type { ScenesProject } from './scenes.schema';

/**
 * A number board has to prove, on the frame itself, that it drew its number.
 *
 * Every other check in the pipeline reads the plan or the DOM: that the board exists, that its
 * digits were set, that its unit shares its opacity. On 18 Dec all of those were green while the
 * film showed a card with a unit and no value, because the value's opacity was zero at its cue and
 * nothing measured pixels. A DOM read says what the engine intended; only the frame says what the
 * film shows.
 *
 * So the render measures the frame it is about to encode. At the moment the board must be on screen
 * it crops the board's own box and its number's and its unit's boxes out of that frame and counts
 * columns that carry ink. A number or a unit with no ink of non-zero width inside the frame refuses
 * the render and names the scene. A board with no ink at all refuses too: an empty card on screen is
 * the same failure as a card missing its value.
 */

/** A board the film has to prove: the scene, when it must be there, and when it must not be. */
export interface BoardGateTarget {
    sceneId: string;
    /** Its position in the scene's component list: the plan's own address for this board. */
    componentIndex: number;
    /** Its position in the film, 1-based, as the panel numbers it. */
    sceneNumber: number;
    /** When the board is fully on the frame: its cue plus the entrance. */
    atSec: number;
    /** The last moment the board must not be on the frame, or null when its cue is the scene's start. */
    beforeSec: number | null;
}

/** How long the board's own fade takes, from `boardQuantity`'s entrance. */
const ENTRANCE_SEC = 0.5;
/** How far before the cue the frame must still be clear of the board. */
const BEFORE_MARGIN_SEC = 0.35;
/** Gray levels between a column's darkest and lightest pixel before the column counts as ink. */
const INK_SPREAD = 32;
/** "Non-zero width": a single column is an antialiasing edge, not a glyph. */
const MIN_INK_COLUMNS = 2;

export interface InkSpan {
    /** Columns that carry ink. */
    columns: number;
    /** First and last inked column, or -1 when there are none. */
    first: number;
    last: number;
    width: number;
    /** The widest run of empty columns inside the ink: a word broken in two shows up here. */
    largestGap: number;
    /** How many separate ink runs the crop holds. One Arabic word is one run. */
    runs: number;
}

/** A rectangle in the frame's own CSS pixels, as the page reports it. */
export interface FrameRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** What the page says about one board at the frame being measured. */
export interface BoardBoxes {
    /** The plan's address for this element, `sceneId:componentIndex`. */
    comp: string;
    root: FrameRect | null;
    value: FrameRect | null;
    unit: FrameRect | null;
    /** The board root's own computed opacity, so a board that is still faded out is not measured. */
    opacity: number;
}

/**
 * The boards a plan asks the film to prove, in film order.
 *
 * Only a quantity board has a number and a unit that can be missing from a frame: a change board
 * carries words, a table carries rows, and neither has a value that can fail to draw.
 */
export const boardGateTargets = (project: ScenesProject): BoardGateTarget[] => {
    const targets: BoardGateTarget[] = [];
    const offset = project.sceneOffset ?? 0;
    project.scenes.forEach((scene, index) => {
        const boards = scene.components
            .map((entry, componentIndex) => ({ entry, componentIndex }))
            .filter(
                (row): row is { entry: Extract<typeof row.entry, { kind: 'board' }>; componentIndex: number } =>
                    row.entry.kind === 'board' &&
                    (row.entry.props as { relation?: string }).relation === 'quantity'
            );
        if (!boards.length) return;
        // A scene may state two numbers and carry two boards; each is measured at its own cue, and the
        // scene's clear frame is the first of them.
        const cues = boards.map((row) => {
            const at = Math.min(
                Math.max((row.entry.props as { at?: number }).at ?? 0, 0),
                scene.words.length - 1
            );
            return { cue: scene.words[at][1] - scene.start, componentIndex: row.componentIndex };
        });
        for (const { cue, componentIndex } of cues) {
            const atSec = Math.min(
                Math.max(scene.start + cue + ENTRANCE_SEC, scene.start + 0.05),
                scene.end - 0.05
            );
            targets.push({
                sceneId: scene.id,
                componentIndex,
                sceneNumber: index + 1 + offset,
                atSec,
                beforeSec:
                    cue > BEFORE_MARGIN_SEC + 0.05 ? scene.start + cue - BEFORE_MARGIN_SEC : null,
            });
        }
    });
    return targets;
};

/** The frame a target is measured on: the first frame at or after the moment it names. */
export const frameFor = (seconds: number, fps: number): number => Math.max(0, Math.ceil(seconds * fps - 1e-6));

/** The width and height a PNG declares in its IHDR chunk. */
export const pngSize = (png: Buffer): { width: number; height: number } => {
    if (png.length < 24 || png.readUInt32BE(12) !== 0x49484452) {
        throw new Error('the board crop is not a PNG');
    }
    return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
};

/**
 * Which columns of a gray frame carry ink.
 *
 * Ink is a pixel that differs from the crop's own ground, and the ground is the value most of the
 * crop is made of: the board's card behind a number, whatever colour the theme gives it. A column
 * carries ink when at least two of its pixels differ from that ground by more than the spread. Two,
 * because one pixel is an antialiased edge or encoder noise, and a glyph is not one pixel wide.
 */
export const inkColumns = (
    gray: Buffer,
    width: number,
    height: number,
    spread: number = INK_SPREAD
): InkSpan => {
    if (width <= 0 || height <= 0 || gray.length !== width * height) {
        throw new Error(`the board crop is ${gray.length} bytes for ${width}x${height}`);
    }
    const histogram = new Uint32Array(256);
    for (let index = 0; index < gray.length; index += 1) histogram[gray[index]] += 1;
    let ground = 0;
    let commonest = -1;
    for (let value = 0; value < 256; value += 1) {
        if (histogram[value] > commonest) {
            commonest = histogram[value];
            ground = value;
        }
    }
    const rows = Math.max(2, Math.min(4, Math.round(height * 0.1)));
    let first = -1;
    let last = -1;
    let columns = 0;
    let largestGap = 0;
    let gap = 0;
    const RUN_GAP = 8;
    // A segment is a stretch of inked columns, and it carries the rows its ink occupies. Two segments
    // are only a break in the word when they sit on different baselines: a word wrapped onto a second
    // line puts its next fragment lower down, while a letter that does not join the one after it
    // (Arabic alef, for one) leaves a gap on the same baseline and is still one word.
    const segments: { top: number; bottom: number }[] = [];
    let segment: { top: number; bottom: number } | null = null;
    for (let x = 0; x < width; x += 1) {
        let inked = 0;
        let top = -1;
        let bottom = -1;
        for (let y = 0; y < height; y += 1) {
            if (Math.abs(gray[y * width + x] - ground) >= spread) {
                inked += 1;
                if (top < 0) top = y;
                bottom = y;
            }
        }
        if (inked >= rows) {
            if (first < 0) first = x;
            if (!segment || gap >= RUN_GAP) {
                segment = { top, bottom };
                segments.push(segment);
            } else {
                if (top < segment.top) segment.top = top;
                if (bottom > segment.bottom) segment.bottom = bottom;
            }
            // A hole counts only when ink follows it: the empty columns after the last glyph are the
            // margin of the crop, not a break in the word.
            if (first >= 0 && gap > largestGap) largestGap = gap;
            last = x;
            columns += 1;
            gap = 0;
        } else if (first >= 0) {
            gap += 1;
        }
    }
    const runs = segments.reduce(
        (count, current, index) =>
            index > 0 && current.top > segments[index - 1].bottom ? count + 1 : count,
        1
    );
    return { columns, first, last, width, largestGap, runs };
};

/** Decode a PNG crop to gray, through the same FFmpeg the encode uses. */
export const decodeGray = (png: Buffer): Promise<{ width: number; height: number; gray: Buffer }> =>
    new Promise((resolve, reject) => {
        const declared = pngSize(png);
        const child = spawn(
            'ffmpeg',
            ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
            { stdio: ['pipe', 'pipe', 'pipe'] }
        );
        const chunks: Buffer[] = [];
        let stderr = '';
        child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => {
            if (stderr.length < 4096) stderr += String(chunk);
        });
        child.on('error', reject);
        child.on('close', (code) => {
            if (code !== 0) {
                reject(new Error(`ffmpeg could not read a board crop: ${stderr.trim()}`));
                return;
            }
            const gray = Buffer.concat(chunks);
            let { width, height } = declared;
            // A screenshot comes back at the device pixel ratio, so the declared size is the CSS box.
            if (gray.length !== width * height) {
                if (gray.length % height === 0) width = gray.length / height;
                else if (gray.length % width === 0) height = gray.length / width;
            }
            if (gray.length !== width * height) {
                reject(new Error(`a board crop decoded to ${gray.length} bytes for ${width}x${height}`));
                return;
            }
            resolve({ width, height, gray });
        });
        child.stdin.end(png);
    });

/** The part of a box that is inside the frame, or null when none of it is. */
export const clipToFrame = (
    rect: FrameRect | null,
    frame: { width: number; height: number }
): { clip: FrameRect; inside: boolean } | null => {
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const left = Math.max(0, Math.floor(rect.x));
    const top = Math.max(0, Math.floor(rect.y));
    const right = Math.min(frame.width, Math.ceil(rect.x + rect.width));
    const bottom = Math.min(frame.height, Math.ceil(rect.y + rect.height));
    if (right - left < 1 || bottom - top < 1) return null;
    return {
        clip: { x: left, y: top, width: right - left, height: bottom - top },
        inside: left === Math.floor(rect.x) && top === Math.floor(rect.y) && right >= Math.ceil(rect.x + rect.width) - 1 && bottom >= Math.ceil(rect.y + rect.height) - 1,
    };
};

export interface BoardMeasurement {
    target: BoardGateTarget;
    /** Ink on the board as a whole, its number, and its unit. */
    root: InkSpan | null;
    value: InkSpan | null;
    unit: InkSpan | null;
    /** Whether the number's and the unit's boxes sat inside the frame. */
    valueInside: boolean;
    unitInside: boolean;
    /** True for the frame before the cue, where the board must be absent. */
    expectAbsent: boolean;
}

const refusal = (target: BoardGateTarget, reason: string, message: string): SceneUndrawableError =>
    new SceneUndrawableError({
        sceneId: target.sceneId,
        sceneNumber: target.sceneNumber,
        reason,
        message: `Scene ${target.sceneNumber} (${target.sceneId}): ${message}`,
    });

/**
 * Turn one frame's measurements into a pass or a refusal that names the scene.
 *
 * The three failures are kept apart because they are three different bugs: a board that is not on
 * the frame at its cue, a board that drew its card and its unit but no number, and a number or unit
 * whose ink runs off the frame.
 */
export const checkBoardFrame = (measurement: BoardMeasurement): void => {
    const { target, root, value, unit } = measurement;
    const ink = (span: InkSpan | null): number => (span ? span.columns : 0);
    if (measurement.expectAbsent) {
        if (ink(root) >= MIN_INK_COLUMNS || ink(value) >= MIN_INK_COLUMNS) {
            throw refusal(
                target,
                'board-early',
                'the board is on the frame before its number is spoken; it must arrive with the word that states it'
            );
        }
        return;
    }
    if (!root) {
        throw refusal(
            target,
            'board-missing',
            'the board this scene draws its number on is not on the frame at its cue: nothing of it drew at all'
        );
    }
    if (ink(root) < MIN_INK_COLUMNS) {
        throw refusal(
            target,
            'board-empty',
            'the board is on the frame with no ink at all: nothing of its number, its unit or its noun was drawn'
        );
    }
    if (!measurement.valueInside || !measurement.unitInside) {
        throw refusal(
            target,
            'board-outside-frame',
            "the board's number or unit reaches outside the frame, so part of what it states is not in the film"
        );
    }
    if (ink(value) < MIN_INK_COLUMNS) {
        throw refusal(
            target,
            'board-no-value',
            'the board drew no ink where its number goes: the frame shows a card and no value'
        );
    }
    if (ink(unit) < MIN_INK_COLUMNS) {
        throw refusal(
            target,
            'board-no-unit',
            'the board drew no ink where its unit goes: the number is on the frame with nothing measuring it'
        );
    }
    // A unit is one word. Ink with a wide hole in the middle of it is a word broken in two, which is
    // what "نانومتر" looked like when the row was a flex box and the slot narrowed: "نا" then "نومتر".
    // A unit is one word, and an Arabic word is one connected ink run: a gap of 8px or more inside it
    // is a word broken in two. The ratio test missed it - the sky film's unit broke with a 25% hole,
    // under the 30% threshold - so the test is the shape itself, not a proportion.
    if (unit && unit.runs > 1) {
        throw refusal(
            target,
            'board-unit-broken',
            `the board's unit is broken into ${unit.runs} fragments on the frame`
        );
    }
    if (unit && unit.largestGap >= Math.max(6, Math.round(unit.columns * 0.3))) {
        throw refusal(
            target,
            'board-unit-broken',
            `the board's unit is broken in two on the frame: a ${unit.largestGap}px gap inside a ${unit.columns}px word`
        );
    }
};

/** What the page says about every board it holds, as boxes in the frame's own pixels. */
const readBoardBoxes = async (page: Pick<Page, 'evaluate'>): Promise<BoardBoxes[]> =>
    page.evaluate(() => {
        const rect = (element: Element | null): FrameRect | null => {
            if (!element) return null;
            const box = element.getBoundingClientRect();
            return { x: box.x, y: box.y, width: box.width, height: box.height };
        };
        return Array.from(document.querySelectorAll('.brd')).map((root) => ({
            comp: (root as HTMLElement).dataset.comp ?? '',
            root: rect(root),
            value: rect(root.querySelector('.brd-val')),
            unit: rect(root.querySelector('.brd-unit')),
            opacity: Number(window.getComputedStyle(root).opacity),
        }));
    });

/**
 * Measure one frame's board, from the frame itself.
 *
 * The crops come from `page.screenshot` at the frame the render is about to encode, so what is
 * counted is the picture, not the page's own opinion of it. The boxes come from the page because
 * only the page knows where the number was laid out; the ink comes from the pixels.
 */
export const measureBoardFrame = async (
    page: Pick<Page, 'evaluate' | 'screenshot'>,
    frame: { width: number; height: number },
    target: BoardGateTarget,
    expectAbsent: boolean
): Promise<BoardMeasurement> => {
    const boards = await readBoardBoxes(page);
    // The board this target names, not the first board on screen: a film with two number scenes
    // merged into one frame drew the second board and none of the first, and a gate that measured the
    // first visible board passed it.
    const address = `${target.sceneId}:${target.componentIndex}`;
    const boxes =
        boards.find(
            (board) =>
                board.comp === address &&
                board.root !== null &&
                board.root.width >= 1 &&
                board.root.height >= 1 &&
                Number.isFinite(board.opacity) &&
                board.opacity > (expectAbsent ? 0.02 : 0.5)
        ) ?? null;
    if (!boxes) {
        return { target, root: null, value: null, unit: null, valueInside: true, unitInside: true, expectAbsent };
    }
    const measure = async (rect: FrameRect | null): Promise<InkSpan | null> => {
        const clipped = clipToFrame(rect, frame);
        if (!clipped) return null;
        const png = await page.screenshot({ clip: clipped.clip, type: 'png' });
        const decoded = await decodeGray(png);
        return inkColumns(decoded.gray, decoded.width, decoded.height);
    };
    const root = await measure(boxes.root);
    const value = await measure(boxes.value);
    const unit = await measure(boxes.unit);
    return {
        target,
        root,
        value,
        unit,
        valueInside: clipToFrame(boxes.value, frame)?.inside ?? true,
        unitInside: clipToFrame(boxes.unit, frame)?.inside ?? true,
        expectAbsent,
    };
};
