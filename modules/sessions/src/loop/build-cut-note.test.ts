import { expect, test } from 'bun:test';
import { buildCutNote } from './build-cut-note';

test.each<[string, string, number | null, string]>([
  [
    'a result whose event holds all of it',
    'a'.repeat(60),
    4521,
    '[nixie cut the rest of this result: about 15 tokens left out. Event #4521 in the event log holds the whole result.]',
  ],
  [
    'a result that no event holds',
    'a'.repeat(60),
    null,
    '[nixie cut the rest of this result: about 15 tokens left out, and they are not available.]',
  ],
])('#buildCutNote words the note for %s', (_title, cutText, eventID, expected) => {
  expect(buildCutNote(cutText, eventID)).toBe(expected);
});
