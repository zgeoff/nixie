import { expect, test } from 'bun:test';
import { pickRetireRecordKind } from './pick-retire-record-kind';

test.each([
  { retiredAt: null, isRetired: true, kind: 'notebook.note_retired' },
  { retiredAt: 1_767_225_600_000, isRetired: true, kind: null },
  { retiredAt: 1_767_225_600_000, isRetired: false, kind: 'notebook.note_unretired' },
  { retiredAt: null, isRetired: false, kind: null },
])('it picks $kind for a note retired at $retiredAt asked isRetired $isRetired', (row) => {
  expect(pickRetireRecordKind(row.retiredAt, row.isRetired)).toBe(row.kind);
});
