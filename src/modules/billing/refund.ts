import mongoose, { Schema } from 'mongoose';

/**
 * Minimal views of the collections the refund touches. They match the shared
 * database's collections (`users`, `subscriptions`, `usagecounters`) but declare
 * only the fields read or written here.
 */
const User = mongoose.model(
    'User',
    new Schema({ plan: String }, { strict: false })
);
const Subscription = mongoose.model(
    'Subscription',
    new Schema(
        { userId: Schema.Types.ObjectId, currentPeriodStart: Date, currentPeriodEnd: Date },
        { strict: false }
    )
);
const UsageCounter = mongoose.model(
    'UsageCounter',
    new Schema(
        { userId: Schema.Types.ObjectId, month: String, feature: String, used: Number },
        { strict: false }
    )
);

const monthKey = (date: Date): string =>
    `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;

const periodMonthFor = async (userId: string, plan: string): Promise<string> => {
    if (plan !== 'starter') {
        const sub = await Subscription.findOne({ userId })
            .lean<{ currentPeriodStart?: Date; currentPeriodEnd?: Date }>();
        if (sub?.currentPeriodEnd && sub.currentPeriodEnd.getTime() > Date.now()) {
            return monthKey(sub.currentPeriodStart ?? new Date());
        }
    }
    return monthKey(new Date());
};

/** The row every render draws its estimated CPU from: one pool for the whole platform. */
export const PLATFORM_RENDER_CPU_COUNTER_ID = '000000000000000000000001';

export const RENDER_CPU_FEATURE = 'render.cpu_seconds';

/**
 * Gives estimated render CPU back to the month's shared pool.
 *
 * The API reserves the estimate before a job row exists. The runner ends most jobs, so
the runner has to give it back or the pool drains on work nobody got. `used >= seconds`
keeps the counter from going negative if the reservation landed in an older month.
 */
export const releasePlatformRenderCpu = async (seconds: number, month: string): Promise<void> => {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    await UsageCounter.updateOne(
        {
            userId: new mongoose.Types.ObjectId(PLATFORM_RENDER_CPU_COUNTER_ID),
            month,
            feature: RENDER_CPU_FEATURE,
            used: { $gte: seconds },
        },
        { $inc: { used: -seconds } }
    );
};

/** Gives back one ads.render unit for the user's current allowance window. */
export const refundRenderQuota = async (userId: string): Promise<void> => {
    const user = await User.findById(userId).select('plan').lean<{ plan?: string }>();
    const month = await periodMonthFor(userId, user?.plan ?? 'starter');
    await UsageCounter.updateOne(
        {
            userId: new mongoose.Types.ObjectId(userId),
            month,
            feature: 'ads.render',
            used: { $gte: 1 },
        },
        { $inc: { used: -1 } }
    );
};
