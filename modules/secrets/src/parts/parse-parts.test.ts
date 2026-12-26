import { expect, test } from 'bun:test';
import { parseParts } from './parse-parts.ts';

test('it gives each part of a value by its name', () => {
  const found = parseParts('{"serial":"shed-pass-71","pin":"4821"}', {
    pin: { hide: 'as-lone-digits' },
    serial: { hide: 'as-text' },
  });

  expect(found).toStrictEqual(
    new Map([
      ['serial', 'shed-pass-71'],
      ['pin', '4821'],
    ]),
  );
});

test.each([
  ['is no JSON', 'shed-pass-71'],
  ['is a JSON text', '"shed-pass-71"'],
  ['is a JSON list', '["shed-pass-71","4821"]'],
  ['is JSON null', 'null'],
  ['misses a part', '{"serial":"shed-pass-71"}'],
  ['has a part that nobody listed', '{"serial":"shed-pass-71","pin":"4821","note":"spare"}'],
  ['has another part in place of a listed one', '{"serial":"shed-pass-71","toString":"4821"}'],
  ['has a part that is no text', '{"serial":"shed-pass-71","pin":4821}'],
  ['has an empty part', '{"serial":"shed-pass-71","pin":""}'],
])('it gives nothing of a value that %s', (_name, value) => {
  const found = parseParts(value, { serial: { hide: 'as-text' }, pin: { hide: 'as-lone-digits' } });

  expect(found).toBe(null);
});
