import { expect, test } from 'bun:test';
import { buildMockTranscriptRecord } from '../test-utils/build-mock-transcript-record.ts';
import { pickSummaryText } from './pick-summary-text.ts';

test.each([
  ['its words', '{"summary":"Open threads: the gauge report."}', 'Open threads: the gauge report.'],
  ['null once a forget erased them', null, null],
])('it gives a summary as %s', (_title, text, expected) => {
  const record = buildMockTranscriptRecord({ kind: 'compacted', turnID: 'turn-1', text });

  expect(pickSummaryText([record], 'turn-1')).toBe(expected);
});

test('it gives no words for a turn whose own summary is not among the records', () => {
  const records = [
    buildMockTranscriptRecord({ kind: 'input', turnID: 'turn-1', text: '{"text":"Hello"}' }),
    buildMockTranscriptRecord({ kind: 'compacted', turnID: 'turn-2', text: '{"summary":"Seeds"}' }),
  ];

  expect(pickSummaryText(records, 'turn-1')).toBeNull();
});
