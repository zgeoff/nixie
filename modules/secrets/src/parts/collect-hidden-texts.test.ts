import { expect, test } from 'bun:test';
import { collectHiddenTexts } from './collect-hidden-texts.ts';

test('it gives the whole value first, then each part with how it is hidden', () => {
  const value = '{"serial":"shed-pass-71","pin":"4821","until":"12/29"}';

  const texts = collectHiddenTexts(value, {
    serial: { hide: 'as-text' },
    pin: { hide: 'as-lone-digits' },
    until: { hide: 'never' },
  });

  expect(texts).toStrictEqual([
    { text: value, hide: 'as-text' },
    { text: 'shed-pass-71', hide: 'as-text' },
    { text: '4821', hide: 'as-lone-digits' },
    { text: '12/29', hide: 'never' },
  ]);
});

test.each([
  ['with no parts', undefined],
  ['whose parts can’t be read', { serial: { hide: 'as-text' } } as const],
])('it gives a value %s as a whole alone', (_name, parts) => {
  const texts = collectHiddenTexts('sow-deep-at-dawn', parts);

  expect(texts).toStrictEqual([{ text: 'sow-deep-at-dawn', hide: 'as-text' }]);
});
