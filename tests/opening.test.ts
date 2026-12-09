/**
 * The opening follows the channel's identity, not one platform-wide card.
 */
import { describe, expect, it } from 'vitest';
import { openingFor } from '../src/modules/advertisements/opening';

describe('opening per identity', () => {
    it('gives an editorial channel a stamp', () => {
        expect(openingFor({ typography: { treatment: 'editorial' } })).toBe('stamp');
    });

    it('gives a precision channel a slam', () => {
        expect(openingFor({ typography: { treatment: 'precision' } })).toBe('slam');
    });

    it('keeps the card for a friendly channel', () => {
        expect(openingFor({ typography: { treatment: 'friendly' } })).toBe('card');
    });

    it('keeps the card when there is no identity or no treatment', () => {
        expect(openingFor(undefined)).toBe('card');
        expect(openingFor({})).toBe('card');
        expect(openingFor({ typography: {} })).toBe('card');
        expect(openingFor({ typography: { treatment: 'something-new' } })).toBe('card');
    });
});
