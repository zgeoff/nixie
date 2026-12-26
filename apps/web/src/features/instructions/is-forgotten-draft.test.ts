import { expect, test } from 'bun:test';
import { isForgottenDraft } from './is-forgotten-draft.ts';

test.each([
  [
    'the words you left alone lost their version',
    { text: 'Hum.', base: 3 },
    { version: null, words: null },
    true,
  ],
  [
    'new words took their place, whose versions start again',
    { text: 'Hum.', base: 3 },
    { version: 1, words: 'Sing.' },
    true,
  ],
  [
    'new words took their place at the same version',
    { text: 'Hum.', base: 1 },
    { version: 1, words: 'Sing.' },
    true,
  ],
  [
    'you changed the words',
    { text: 'Hum. Twice.', base: 3 },
    { version: null, words: null },
    false,
  ],
  [
    'the text stands as it did',
    { text: 'Hum.', base: 3 },
    { version: 3, words: 'Hum, softly.' },
    false,
  ],
  [
    'new words took their place and changed again since',
    { text: 'Hum.', base: 1 },
    { version: 2, words: 'Sing.' },
    true,
  ],
  [
    'another part of the prompt has a newer version',
    { text: 'Hum.', base: 3 },
    { version: 4, words: 'Hum, softly.' },
    false,
  ],
  [
    'the text never had a version',
    { text: 'Hum.', base: null },
    { version: null, words: null },
    false,
  ],
])('it tells a forgotten draft when %s', (_case, draft, now, isForgotten) => {
  expect(isForgottenDraft({ ...draft, start: 'Hum.', yours: 'Hum, softly.' }, now)).toStrictEqual(
    isForgotten,
  );
});

test('it closes untouched history when a new text reuses both version numbers', () => {
  const draft = {
    text: 'Old',
    start: 'Old',
    base: 2,
    yours: 'Current',
    source: { version: 1, atMs: 10 },
  };

  const now = {
    version: 2,
    words: 'Current',
    versions: [{ version: 1, atMs: 20, isForgotten: false }],
  };

  expect(isForgottenDraft(draft, now)).toBeTrue();
});

test('it never tells a draft that you chose to save over newer words as forgotten', () => {
  const draft = { text: 'Hum.', start: null, base: 4, yours: 'Hum, softly.' };

  expect(isForgottenDraft(draft, { version: 4, words: 'Sing.' })).toBeFalse();
});
