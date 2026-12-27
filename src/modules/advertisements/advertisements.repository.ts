import type {
    IAdvertisementProject,
    IAdvertisementRenderJob,
} from './advertisements.model';
import {
    AdvertisementProject,
    AdvertisementRenderJob,
} from './advertisements.model';

export const advertisementsRepository = {
    findById: async (id: string): Promise<IAdvertisementProject | null> =>
        AdvertisementProject.findOne({ _id: id, isDeleted: false }).lean<IAdvertisementProject>(),

    claimNextJob: async (workerId: string): Promise<IAdvertisementRenderJob | null> => {
        const claimed = await AdvertisementRenderJob.findOneAndUpdate(
            {
                status: 'queued',
                isDeleted: false,
                cancelRequested: false,
            },
            {
                $set: {
                    status: 'rendering',
                    workerId,
                    heartbeatAt: new Date(),
                    startedAt: new Date(),
                    'progress.stage': 'rendering',
                    'progress.percent': 1,
                },
                $inc: { attempt: 1 },
            },
            { new: true, sort: { createdAt: 1 } }
        ).lean<IAdvertisementRenderJob>();
        // The job starting is also the advertisement starting. The worker already writes the ad
        // when a render finishes or fails, but not when it begins, so for the whole length of a
        // render the ad still read whatever it read before: a panel watching it saw "queued" or
        // "ready" while frames were being drawn, which is the state a person judges the platform by.
        // Best-effort: a claim that cannot write this must not lose the job it just took.
        // A gate job is not a render: it scores photographs and answers, and an advertisement whose
        // status said "rendering" while no film was being drawn is the panel lying about the film.
        if (claimed && claimed.kind !== 'gate') {
            await AdvertisementProject.updateOne(
                { _id: claimed.advertisementId, isDeleted: false },
                { $set: { status: 'rendering' } }
            ).catch(() => undefined);
        }
        return claimed;
    },
};
