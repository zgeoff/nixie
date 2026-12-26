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

test('it gives each text of a value that isn’t exactly its parts, an unlisted one as text', () => {
  const value = '{"pin":"4821","note":"kept-by-marlow","constructor":"beetroot-key","count":3}';

  const texts = collectHiddenTexts(value, {
    serial: { hide: 'as-text' },
    pin: { hide: 'as-lone-digits' },
  });

  expect(texts).toStrictEqual([
    { text: value, hide: 'as-text' },
    { text: '4821', hide: 'as-lone-digits' },
    { text: 'kept-by-marlow', hide: 'as-text' },
    { text: 'beetroot-key', hide: 'as-text' },
  ]);
});

test.each([
  ['with no parts', '{"serial":"shed-pass-71"}', undefined],
  ['that is no JSON object', 'sow-deep-at-dawn', { serial: { hide: 'as-text' } } as const],
])('it gives a value %s as a whole alone', (_name, value, parts) => {
  const texts = collectHiddenTexts(value, parts);

  expect(texts).toStrictEqual([{ text: value, hide: 'as-text' }]);
});
