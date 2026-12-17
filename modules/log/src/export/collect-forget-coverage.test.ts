import { expect, test } from 'bun:test';
import { collectForgetCoverage } from './collect-forget-coverage';

test('it collects the keys, families and threads that captures name', () => {
  const turnInputs = { threads: 'none' as const, cleaned: false, floor: null };

  const base = {
    sandboxCallIDs: [],
    purges: [],
    sessionCause: { sessions: 'none' as const },
    turnInputs,
  };

  const coverage = collectForgetCoverage([
    { ...base, keys: { ids: ['key-a'] }, cleanupKeys: ['key-b'] },
    { ...base, keys: { family: 'family-c' }, cleanupKeys: [] },
    { ...base, keys: { thread: 'thread-d' }, cleanupKeys: [] },
  ]);

  expect(coverage).toStrictEqual({
    keyIDs: new Set(['key-b', 'key-a']),
    families: ['family-c'],
    threads: new Set(['thread-d']),
  });
});
