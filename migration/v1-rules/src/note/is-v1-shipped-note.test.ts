import { expect, test } from 'bun:test';
import { convertV1Rules } from '../convert-v1-rules.ts';
import { buildMockConversionContext } from '../test-utils/build-mock-conversion-context.ts';
import { buildMockV1RuleSource } from '../test-utils/build-mock-v1-rule-source.ts';
import { isV1ShippedNote } from './is-v1-shipped-note.ts';

test('it takes the note of a rule that v1 shipped', () => {
  expect(isV1ShippedNote('Ask before any other deletion.')).toBeTrue();
});

test("it takes a note that the import's own words end", () => {
  const source = buildMockV1RuleSource([
    { id: 'notes', outcome: 'ask', tools: ['notebook.write'], note: 'Ask me first' },
  ]);

  const changes = source.changes.map((change) => ({ ...change, changed_by: 'nixie' }));
  const converted = convertV1Rules({ ...source, changes }, buildMockConversionContext());

  const notes = converted.changes.map((change) =>
    change.input.kind === 'write' ? (change.input.body.note ?? '') : '',
  );

  expect(notes).toStrictEqual([expect.stringMatching(/^Ask me first Imported from v1/u)]);
  expect(notes.map((note) => isV1ShippedNote(note))).toStrictEqual([true]);
});

test('it leaves a note that you wrote as yours', () => {
  expect(isV1ShippedNote('My notes stay for good.')).toBeFalse();
});
