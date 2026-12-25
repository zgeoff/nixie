import type { BackupsOn } from '../types.ts';

export function buildMockBackups(overrides: Partial<BackupsOn> = {}): BackupsOn {
  return {
    state: 'on',
    lastReceivedAtMs: 1_800_000_000_000,
    waiting: null,
    failure: null,
    lastCheck: null,
    forget: 'complete',
    restoredCopyTakenAtMs: null,
    waitsForResume: false,
    notice: null,
    ...overrides,
  };
}
