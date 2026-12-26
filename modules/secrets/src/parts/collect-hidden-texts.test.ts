import { expect, test } from 'bun:test';
import { collectHiddenTexts } from './collect-hidden-texts.ts';

test('it gives the whole value first, then each part with how it is hidden and what a mark calls it', () => {
  const value = '{"serial":"shed-pass-71","pin":"4821","until":"12/29"}';

  const texts = collectHiddenTexts(value, {
    noun: 'gate pass',
    parts: {
      serial: { hide: 'as-text' },
      pin: { hide: 'as-lone-digits' },
      until: { hide: 'never' },
    },
  });

  expect(texts).toStrictEqual([
    { text: value, hide: 'as-text', noun: 'gate pass' },
    { text: 'shed-pass-71', hide: 'as-text', noun: 'gate pass serial' },
    { text: '4821', hide: 'as-lone-digits', noun: 'gate pass pin' },
    { text: '12/29', hide: 'never', noun: 'gate pass until' },
  ]);
});

test('it gives each text of a value that isn’t exactly its parts, an unlisted one as text', () => {
  const value = '{"pin":"4821","note":"kept-by-marlow","constructor":"beetroot-key","count":3}';

  const texts = collectHiddenTexts(value, {
    noun: 'gate pass',
    parts: { serial: { hide: 'as-text' }, pin: { hide: 'as-lone-digits' } },
  });

  expect(texts).toStrictEqual([
    { text: value, hide: 'as-text', noun: 'gate pass' },
    { text: '4821', hide: 'as-lone-digits', noun: 'gate pass pin' },
    { text: 'kept-by-marlow', hide: 'as-text', noun: 'gate pass' },
    { text: 'beetroot-key', hide: 'as-text', noun: 'gate pass' },
    { text: '3', hide: 'as-lone-digits', noun: 'gate pass' },
  ]);
});

test('it hides a numeric part and the text inside an unexpected list', () => {
  const value = '{"pin":12345678901234567,"extras":[{"key":"invented-fern"},4821]}';

  const texts = collectHiddenTexts(value, {
    noun: 'gate pass',
    parts: { pin: { hide: 'as-lone-digits' } },
  });

  expect(texts).toStrictEqual([
    { text: value, hide: 'as-text', noun: 'gate pass' },
    { text: '12345678901234567', hide: 'as-lone-digits', noun: 'gate pass pin' },
    { text: 'invented-fern', hide: 'as-text', noun: 'gate pass' },
    { text: '4821', hide: 'as-lone-digits', noun: 'gate pass' },
  ]);
});

test.each([
  ['with no parts', '{"serial":"shed-pass-71"}', undefined],
  [
    'that is no JSON object',
    'sow-deep-at-dawn',
    { parts: { serial: { hide: 'as-text' } } } as const,
  ],
])('it gives a value %s as a whole alone, with no noun', (_name, value, shape) => {
  const texts = collectHiddenTexts(value, shape);

  expect(texts).toStrictEqual([{ text: value, hide: 'as-text', noun: null }]);
});
