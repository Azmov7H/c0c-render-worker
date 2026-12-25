/**
 * Restore an advertisement's stored plan from a snapshot.
 *
 * One-off operator tool, run by `.github/workflows/restore-plan.yml`. It exists because a plan can be
 * lost to a control that wipes before it plans (25 Dec: the pyramids ad, 2 of 16 scenes), and there is
 * no HTTP route that writes a plan back - the only writer of `scenesProject` is the planning pass.
 *
 * It is a RESTORE, not a repair:
 *   - `scenesProject` is set to the snapshot's, and only after the snapshot's project validates;
 *   - `scenesPlanSlices` is cleared, because a slice store outliving a restored plan is merged into the
 *     next pass and would bring the lost scenes back on top of the restored one;
 *   - `scenesPlanCursor` is cleared, for the same reason;
 *   - `drawFallbackReason` is cleared, because the reason described a state that no longer holds.
 *
 * Nothing else is written, and only the advertisement the snapshot names is touched. Every step is
 * read back and printed, so a half-done restore shows in the log at the step it stopped on rather than
 * as a green tick over a partial write.
 *
 * Usage: node dist/scripts/restore-plan.js <snapshot.json> [--check]
 *   --check  validate the snapshot and print what would be written; no database connection, no writes.
 */
import { readFileSync } from 'node:fs';

import mongoose from 'mongoose';

import { AdvertisementProject } from '../modules/advertisements/advertisements.model';
import { validateScenesProject } from '../modules/advertisements/scenes.schema';

interface PlanSnapshot {
    id?: string;
    scenesProject?: unknown;
    scenesPlan?: unknown;
    planReady?: unknown;
    drawFallbackReason?: unknown;
}

interface PlanAd {
    _id: unknown;
    scenesProject?: unknown;
    scenesPlanSlices?: { entries?: Record<string, unknown> } | null;
    scenesPlanCursor?: { done?: number; total?: number } | null;
    drawFallbackReason?: string | null;
}

// A CLI: its output is the proof the run happened, so it prints to stdout on purpose.
const say = (line: string): void => {
    console.log(`[restore-plan] ${line}`); // eslint-disable-line no-console
};

const sceneCount = (project: unknown): number => {
    const scenes = (project as { scenes?: unknown[] } | undefined)?.scenes;
    return Array.isArray(scenes) ? scenes.length : 0;
};

const sliceCount = (ad: PlanAd): number => Object.keys(ad.scenesPlanSlices?.entries ?? {}).length;

/** One line per field, before and after, so the log is the proof. */
const describe = (ad: PlanAd): Record<string, string> => ({
    scenesProject: ad.scenesProject ? `${sceneCount(ad.scenesProject)} scene(s)` : 'null',
    scenesPlanSlices: `${sliceCount(ad)} slice(s)`,
    scenesPlanCursor: ad.scenesPlanCursor ? `${ad.scenesPlanCursor.done}/${ad.scenesPlanCursor.total}` : 'null',
    drawFallbackReason: ad.drawFallbackReason ?? 'null',
});

const printFields = (label: string, ad: PlanAd): void => {
    const fields = describe(ad);
    for (const [field, value] of Object.entries(fields)) say(`${label} ${field}: ${value}`);
};

/**
 * Reads and writes go through the model's own collection, not through the model.
 *
 * This worker's copy of the advertisement schema is the part it needs to drain the queue, and
 * `scenesProject` is not in it: with mongoose's strict mode the write matched, reported one document
 * modified, and left the field exactly as it was - a restore that prints a green step and changes
 * nothing. The collection is the same document the API writes, so the tool uses it directly.
 */
const collection = AdvertisementProject.collection;

const readAd = async (id: string): Promise<PlanAd | null> =>
    (await collection.findOne({ _id: new mongoose.Types.ObjectId(id) })) as unknown as PlanAd | null;

const main = async (): Promise<number> => {
    const [snapshotPath, ...flags] = process.argv.slice(2);
    const checkOnly = flags.includes('--check');
    if (!snapshotPath) {
        say('usage: restore-plan <snapshot.json> [--check]');
        return 2;
    }

    const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as PlanSnapshot;
    const adId = String(snapshot.id ?? '');
    if (!adId) {
        say('refusing: the snapshot names no advertisement id');
        return 2;
    }
    if (!snapshot.scenesProject) {
        say('refusing: the snapshot carries no scenesProject, so there is nothing to restore');
        return 2;
    }
    const valid = validateScenesProject(snapshot.scenesProject);
    say(`snapshot advertisement: ${adId}`);
    say(`snapshot scenesProject: ${sceneCount(snapshot.scenesProject)} scene(s), valid: ${valid.ok}`);
    if (!valid.ok) {
        say(`refusing: the snapshot's project does not validate: ${JSON.stringify(valid).slice(0, 400)}`);
        return 1;
    }
    if (checkOnly) {
        say('--check: nothing written, no database connection opened');
        say(`would set scenesProject to ${sceneCount(snapshot.scenesProject)} scene(s) on ${adId}`);
        say('would clear scenesPlanSlices, scenesPlanCursor and drawFallbackReason');
        return 0;
    }

    // Read the URI from the environment directly: the app's env module validates every variable the
    // API needs, and this tool runs with one of them set. A tool that refuses to start because a
    // JWT secret is absent is a tool nobody can use at the moment they need it.
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        say('refusing: MONGODB_URI is not set in this environment');
        return 2;
    }
    await mongoose.connect(uri);
    say(`connected: ${mongoose.connection.host}`);

    const before = await readAd(adId);
    if (!before) {
        say(`refusing: no advertisement ${adId} in this database`);
        await mongoose.disconnect();
        return 1;
    }
    if (String(before._id) !== adId) {
        say(`refusing: found ${String(before._id)} but the snapshot names ${adId}`);
        await mongoose.disconnect();
        return 1;
    }
    printFields('before', before);

    const steps: Array<{ name: string; run: () => Promise<unknown> }> = [
        {
            name: 'set scenesProject',
            run: () => collection.updateOne({ _id: new mongoose.Types.ObjectId(adId) }, { $set: { scenesProject: snapshot.scenesProject } }),
        },
        {
            name: 'clear scenesPlanSlices',
            run: () => collection.updateOne({ _id: new mongoose.Types.ObjectId(adId) }, { $unset: { scenesPlanSlices: '' } }),
        },
        {
            name: 'clear scenesPlanCursor',
            run: () => collection.updateOne({ _id: new mongoose.Types.ObjectId(adId) }, { $unset: { scenesPlanCursor: '' } }),
        },
        {
            name: 'clear drawFallbackReason',
            run: () => collection.updateOne({ _id: new mongoose.Types.ObjectId(adId) }, { $unset: { drawFallbackReason: '' } }),
        },
    ];
    for (const step of steps) {
        try {
            const result = (await step.run()) as { modifiedCount?: number };
            const after = await readAd(adId);
            if (!after) {
                say(`${step.name}: FAILED - the advertisement disappeared after this step`);
                await mongoose.disconnect();
                return 1;
            }
            say(`${step.name}: modified ${result?.modifiedCount ?? '?'}`);
            printFields('after', after);
        } catch (error) {
            say(`${step.name}: FAILED - ${(error as Error).message}`);
            await mongoose.disconnect();
            return 1;
        }
    }

    const restored = await readAd(adId);
    if (!restored) {
        say('FAILED: the advertisement could not be read back');
        await mongoose.disconnect();
        return 1;
    }
    const ready = validateScenesProject(restored.scenesProject);
    say(`final scenesProject: ${sceneCount(restored.scenesProject)} scene(s), validates: ${ready.ok}`);
    say(`final drawFallbackReason: ${restored.drawFallbackReason ?? 'null'}`);
    say(`final scenesPlanSlices: ${sliceCount(restored)} slice(s)`);
    say(`a render draws this plan: ${ready.ok}`);
    await mongoose.disconnect();
    return ready.ok ? 0 : 1;
};

main()
    .then((code) => process.exit(code))
    .catch(async (error) => {
        say(`FAILED: ${(error as Error).message}`);
        try {
            await mongoose.disconnect();
        } catch {
            // Nothing to disconnect.
        }
        process.exit(1);
    });
