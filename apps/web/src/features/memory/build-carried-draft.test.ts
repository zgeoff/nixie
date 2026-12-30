import { expect, test } from 'bun:test';
import { buildCarriedDraft } from './build-carried-draft.ts';

test('it takes the newer words of each field you left alone, and keeps yours', () => {
  const held = { text: 'Waters ferns', gist: 'ferns', topic: 'balcony', triggers: '', until: '' };

  expect(
    buildCarriedDraft({ ...held, gist: 'fern care' }, held, { ...held, topic: 'Balcony' }),
  ).toStrictEqual({
    text: 'Waters ferns',
    gist: 'fern care',
    topic: 'Balcony',
    triggers: '',
    until: '',
  });
});
