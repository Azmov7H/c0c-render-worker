import { readFileSync, writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { validateScenesProject } from '../src/modules/advertisements/scenes.schema';

describe('validate the queued scenes override', () => {
    it('writes the errors', () => {
        const raw = JSON.parse(readFileSync('/tmp/override.json', 'utf8'));
        const res = validateScenesProject(raw);
        writeFileSync('/tmp/errors.json', JSON.stringify(res.ok ? { ok: true } : res.errors, null, 1));
    });
});
