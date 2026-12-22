import { expect, test } from 'bun:test';
import { buildPostInput } from './build-post-input.ts';

test('it sends a retry with the zone and the time the message was first sent', () => {
  expect(
    buildPostInput({
      clientMessageID: 'sent-1',
      text: 'Prune the figs',
      zone: 'Europe/Lisbon',
      writtenAtMs: 1_799_999_000_000,
      status: 'failed',
      failures: 3,
      retryAt: 1_800_000_000_000,
    }),
  ).toStrictEqual({
    text: 'Prune the figs',
    key: 'sent-1',
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_799_999_000_000,
  });
});
