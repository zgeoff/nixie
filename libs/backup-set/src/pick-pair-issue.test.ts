import { expect, test } from 'bun:test';
import { pickPairIssue } from './pick-pair-issue.ts';

test.each([
  {
    name: 'fit data at the same position',
    data: { copyID: 'data', logSeq: 4, lines: [{ lineID: 'first', fromSeq: 0 }] },
    keys: { copyID: 'keys', logSeq: 4, lines: [{ lineID: 'first', fromSeq: 0 }] },
    issue: null,
  },
  {
    name: 'fit older data from before a restore they saw',
    data: { copyID: 'data', logSeq: 4, lines: [{ lineID: 'first', fromSeq: 0 }] },
    keys: {
      copyID: 'keys',
      logSeq: 9,
      lines: [
        { lineID: 'first', fromSeq: 0 },
        { lineID: 'second', fromSeq: 5 },
      ],
    },
    issue: null,
  },
  {
    name: 'are older than the data',
    data: { copyID: 'data', logSeq: 5, lines: [{ lineID: 'first', fromSeq: 0 }] },
    keys: { copyID: 'keys', logSeq: 4, lines: [{ lineID: 'first', fromSeq: 0 }] },
    issue: 'keys-older',
  },
  {
    name: 'never saw the restore that the data came after',
    data: {
      copyID: 'data',
      logSeq: 6,
      lines: [
        { lineID: 'first', fromSeq: 0 },
        { lineID: 'second', fromSeq: 5 },
      ],
    },
    keys: { copyID: 'keys', logSeq: 9, lines: [{ lineID: 'first', fromSeq: 0 }] },
    issue: 'other-line',
  },
  {
    name: 'come from the later of two restores at one position, and the data from the earlier',
    data: {
      copyID: 'data',
      logSeq: 6,
      lines: [
        { lineID: 'first', fromSeq: 0 },
        { lineID: 'second', fromSeq: 5 },
      ],
    },
    keys: {
      copyID: 'keys',
      logSeq: 9,
      lines: [
        { lineID: 'first', fromSeq: 0 },
        { lineID: 'second', fromSeq: 5 },
        { lineID: 'third', fromSeq: 5 },
      ],
    },
    issue: 'other-line',
  },
  {
    name: 'name no line at all',
    data: { copyID: 'data', logSeq: 4, lines: [] },
    keys: { copyID: 'keys', logSeq: 4, lines: [] },
    issue: 'other-line',
  },
] as const)('it gives $issue for keys that $name', (row) => {
  expect(pickPairIssue(row.data, row.keys)).toBe(row.issue);
});
