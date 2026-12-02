import { defineConfig } from 'vitest/config';
export default defineConfig({
    test: { environment: 'node', env: { MONGODB_URI: 'mongodb://placeholder.invalid/test' }, include: ['tests/**/*.test.ts'], testTimeout: 120000, hookTimeout: 120000 },
});
