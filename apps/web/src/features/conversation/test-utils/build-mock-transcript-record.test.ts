import { expect, test } from 'bun:test';
import { buildMockTranscriptRecord } from './build-mock-transcript-record.ts';

test('it builds the record of a message that opened a turn, with each override', () => {
  expect(buildMockTranscriptRecord({ kind: 'renewed', turnID: null })).toStrictEqual({
    eventID: 'event-1',
    atMs: 1_800_000_000_000,
    kind: 'renewed',
    turnID: null,
    detail: {},
    text: null,
  });
});
