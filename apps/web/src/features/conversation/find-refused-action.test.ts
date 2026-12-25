import { expect, test } from 'bun:test';
import { findRefusedAction } from './find-refused-action.ts';
import { buildMockTranscriptRecord } from './test-utils/build-mock-transcript-record.ts';

test.each([
  { name: 'refused', ends: [{ kind: 'tool-use-ended', outcome: 'refused' }], found: 'action-0' },
  { name: 'done', ends: [{ kind: 'tool-use-ended', outcome: 'done' }], found: null },
  {
    name: 'done after a refused one',
    ends: [
      { kind: 'tool-use-ended', outcome: 'refused' },
      { kind: 'tool-use-ended', outcome: 'done' },
    ],
    found: null,
  },
  {
    name: 'refused before a fresh start',
    ends: [
      { kind: 'tool-use-ended', outcome: 'refused' },
      { kind: 'cleared', reason: 'fresh' },
    ],
    found: null,
  },
  {
    name: 'refused before a turn ended',
    ends: [
      { kind: 'tool-use-ended', outcome: 'refused' },
      { kind: 'turn-ended', outcome: 'finished' },
    ],
    found: 'action-0',
  },
])('it finds $found when the last call was $name', (row) => {
  const records = row.ends.map((end, index) =>
    buildMockTranscriptRecord({
      kind: end.kind,
      detail: { ...end, actionID: `action-${String(index)}` },
    }),
  );

  expect(findRefusedAction(records)).toBe(row.found);
});
