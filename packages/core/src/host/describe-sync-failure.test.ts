import { expect, test } from 'bun:test';
import { describeSyncFailure } from './describe-sync-failure.ts';

test.each([
  [
    'a failed rebuild at an event',
    {
      kind: 'failed',
      owner: 'garden',
      name: 'packets',
      eventID: 'e-41',
      detail: 'the payload would not open',
    },
    'failed: garden/packets: event e-41: the payload would not open',
  ],
  [
    'a failed reset before any event',
    {
      kind: 'failed',
      owner: 'garden',
      name: 'packets',
      eventID: null,
      detail: 'unable to open database file',
    },
    'failed: garden/packets: unable to open database file',
  ],
  [
    'a duplicate projection',
    { kind: 'duplicate-projection', owner: 'garden', name: 'packets' },
    'duplicate-projection: garden/packets',
  ],
] as const)('it describes %s', (_label, synced, described) => {
  expect(describeSyncFailure(synced)).toBe(described);
});
