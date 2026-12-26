import type { OpenSession } from '../types.ts';

// A session that nixie started and that is at work, with the parts you name.
export function buildMockSession(overrides: Partial<OpenSession> = {}): OpenSession {
  return {
    codingID: 'session-1',
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    how: 'started',
    state: 'running',
    question: null,
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
    target: 'studio/default',
    isFollowed: true,
    isClosed: false,
    isPaused: false,
    isStopWanted: false,
    sinceMs: 1_800_000_000_000,
    lastEventAtMs: 1_800_000_000_000,
    history: [],
    next: null,
    ...overrides,
  };
}
