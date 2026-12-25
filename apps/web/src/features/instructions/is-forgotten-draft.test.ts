import { expect, test } from 'bun:test';
import { isForgottenDraft } from './is-forgotten-draft.ts';

test.each([
  ['the words you left alone lost their version', { text: 'Hum.', base: 3 }, null, true],
  ['you changed the words', { text: 'Hum. Twice.', base: 3 }, null, false],
  ['the text has a newer version', { text: 'Hum.', base: 3 }, 4, false],
  ['the text never had a version', { text: 'Hum.', base: null }, null, false],
])('it tells a forgotten draft when %s', (_case, draft, version, isForgotten) => {
  expect(isForgottenDraft({ ...draft, start: 'Hum.' }, version)).toBe(isForgotten);
});
