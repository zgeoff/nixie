import { mock } from 'bun:test';
import type { onTestFinished } from 'bun:test';
import { makeReleasedCleanup } from './make-released-cleanup.ts';

type HookOptions = Parameters<typeof onTestFinished>[1];

// A copy, because the module's own exports change with the mock.
const original = { ...(await import('bun:test')) };

// Bun 1.5 keeps each onTestFinished callback, and all it can reach, until the process ends. One
// written beside a host keeps the whole host: 82 tests of one file left 160 MiB. Bun lets garbage
// grow with what is kept, so a later test of the process could then pass its memory limit.
await mock.module('bun:test', () => ({
  ...original,
  onTestFinished: (cleanup: () => unknown, options?: HookOptions) => {
    original.onTestFinished(makeReleasedCleanup(cleanup), options);
  },
}));
