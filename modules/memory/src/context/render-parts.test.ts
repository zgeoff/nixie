import { expect, test } from 'bun:test';
import { renderParts } from './render-parts.ts';

test("it puts the user's own words first and keeps the order within each part", () => {
  const lines = renderParts(
    [
      { provenance: 'untrusted', name: 'tulips' },
      { provenance: 'owner', name: 'roses' },
      { provenance: 'untrusted', name: 'beans' },
    ],
    'Robin',
    (item) => item.name,
  );

  expect(lines).toStrictEqual([
    "From Robin's own words:",
    'roses',
    'Noted from other sources:',
    'tulips',
    'beans',
  ]);
});

test('it leaves out a part with nothing in it', () => {
  const lines = renderParts(
    [{ provenance: 'untrusted', name: 'tulips' }],
    'Robin',
    (item) => item.name,
  );

  expect(lines).toStrictEqual(['Noted from other sources:', 'tulips']);
});
