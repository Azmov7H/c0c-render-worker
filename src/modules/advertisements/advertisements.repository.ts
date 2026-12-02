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

    claimNextJob: async (workerId: string): Promise<IAdvertisementRenderJob | null> =>
        AdvertisementRenderJob.findOneAndUpdate(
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
        ).lean<IAdvertisementRenderJob>(),
};
