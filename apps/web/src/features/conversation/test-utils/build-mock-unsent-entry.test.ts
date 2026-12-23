import { expect, test } from 'bun:test';
import { buildMockUnsentEntry } from './build-mock-unsent-entry.ts';

test('it builds an entry on its way, with the overrides applied', () => {
  expect(buildMockUnsentEntry('press-1', { state: 'refused' })).toMatchObject({
    message: { clientActionID: 'press-1', text: 'Hello', writtenAtMs: 1_700_000_000_000 },
    state: 'refused',
    isFromOtherSession: false,
    isStored: true,
  });
});
