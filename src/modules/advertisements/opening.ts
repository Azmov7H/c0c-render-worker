/**
 * Which opening a channel gets.
 *
 * Ali's note: 3shwa2yat, Hekayat and El Da7ee7 each start their own way, so one unified opener for
 * every project reads as the platform's card rather than the channel's. The identity already carries
 * the one trait that decides this: its typographic treatment. Editorial channels open on a quiet
 * stamp of their own name; precision channels slam the title in; everything else keeps the card.
 *
 * Pure and total: an identity with no treatment, or one from a newer version, opens with the card.
 */
import type { OpeningStyle } from './motion-engine';

export const openingFor = (identity: { typography?: { treatment?: string } } | undefined): OpeningStyle => {
    const treatment = identity?.typography?.treatment;
    if (treatment === 'editorial') return 'stamp';
    if (treatment === 'precision') return 'slam';
    return 'card';
};
