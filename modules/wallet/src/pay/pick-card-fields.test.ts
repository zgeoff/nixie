import { expect, test } from 'bun:test';
import { buildCardField } from '../test-utils/create-fake-checkouts.ts';
import { pickCardFields } from './pick-card-fields.ts';

test('it picks the field for each part, and names each frame once', () => {
  const frame = { origin: 'https://pay.example', depth: 1 };

  const picked = pickCardFields({
    origin: 'https://shop.example',
    fields: [
      buildCardField({ control: 'E1', role: 'card-number', ...frame }),
      buildCardField({
        control: 'E2',
        role: 'card-expiry',
        ...frame,
        postsTo: 'https://shop.example',
      }),
      buildCardField({ control: 'E3', role: 'card-code' }),
      buildCardField({ control: 'E5', role: null, postsTo: 'https://letters.example' }),
    ],
  });

  expect(picked).toStrictEqual({
    kind: 'picked',
    fields: { number: 'E1', expiry: 'E2', code: 'E3', frames: ['https://pay.example'] },
  });
});

test.each([
  { title: 'the page shows no field for a part', codes: [] },
  { title: 'the page shows a part twice', codes: [{ control: 'E3' }, { control: 'E4' }] },
  { title: 'a part sits in a deeper frame', codes: [{ control: 'E3', depth: 2 }] },
  { title: 'a part is not on https', codes: [{ control: 'E3', origin: 'http://shop.example' }] },
  { title: 'a part is hidden', codes: [{ control: 'E3', skipped: 'hidden' }] },
])('it finds no card field when $title', (row) => {
  const picked = pickCardFields({
    origin: 'https://shop.example',
    fields: [
      buildCardField({ control: 'E1', role: 'card-number' }),
      buildCardField({ control: 'E2', role: 'card-expiry' }),
      ...row.codes.map((code) => buildCardField({ role: 'card-code', ...code })),
    ],
  });

  expect(picked).toStrictEqual({ kind: 'no-card-field' });
});

test('it types into no form that sends to a site which is neither the shop nor the frame', () => {
  const picked = pickCardFields({
    origin: 'https://shop.example',
    fields: [
      buildCardField({ control: 'E1', role: 'card-number' }),
      buildCardField({ control: 'E2', role: 'card-expiry' }),
      buildCardField({ control: 'E3', role: 'card-code', postsTo: 'https://elsewhere.example' }),
    ],
  });

  expect(picked).toStrictEqual({ kind: 'posts-elsewhere' });
});
