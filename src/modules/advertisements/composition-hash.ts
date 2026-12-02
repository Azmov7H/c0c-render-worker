import { createHash } from 'crypto';

import { stableStringify, type MotionProject } from './motion.schema';

export const compositionHash = (motion: MotionProject): string =>
    createHash('sha256').update(stableStringify(motion)).digest('hex');
