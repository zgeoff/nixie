import { expect, test } from 'bun:test';
import { pickPairIssue } from './pick-pair-issue.ts';

test.each([
  {
    name: 'fit data at the same position',
    data: { seq: 4, lines: [{ lineID: 'first', fromSeq: 0 }] },
    apart: { seq: 4, lines: [{ lineID: 'first', fromSeq: 0 }] },
    issue: null,
  },
  {
    name: 'fit older data from before a restore they saw',
    data: { seq: 4, lines: [{ lineID: 'first', fromSeq: 0 }] },
    apart: {
      seq: 9,
      lines: [
        { lineID: 'first', fromSeq: 0 },
        { lineID: 'second', fromSeq: 5 },
      ],
    },
    issue: null,
  },
  {
    name: 'are older than the data',
    data: { seq: 5, lines: [{ lineID: 'first', fromSeq: 0 }] },
    apart: { seq: 4, lines: [{ lineID: 'first', fromSeq: 0 }] },
    issue: 'apart-older',
  },
  {
    name: 'never saw the restore that the data came after',
    data: {
      seq: 6,
      lines: [
        { lineID: 'first', fromSeq: 0 },
        { lineID: 'second', fromSeq: 5 },
      ],
    },
    apart: { seq: 9, lines: [{ lineID: 'first', fromSeq: 0 }] },
    issue: 'apart-other-line',
  },
  {
    name: 'come from the later of two restores at one position, and the data from the earlier',
    data: {
      seq: 6,
      lines: [
        { lineID: 'first', fromSeq: 0 },
        { lineID: 'second', fromSeq: 5 },
      ],
    },
    apart: {
      seq: 9,
      lines: [
        { lineID: 'first', fromSeq: 0 },
        { lineID: 'second', fromSeq: 5 },
        { lineID: 'third', fromSeq: 5 },
      ],
    },
    issue: 'apart-other-line',
  },
  {
    name: 'name no line at all',
    data: { seq: 4, lines: [] },
    apart: { seq: 4, lines: [] },
    issue: 'apart-other-line',
  },
] as const)('it gives $issue for rows apart that $name', (row) => {
  expect(pickPairIssue(row.data, row.apart)).toBe(row.issue);
});
