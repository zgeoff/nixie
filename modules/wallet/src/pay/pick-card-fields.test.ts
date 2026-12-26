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

test.each(
  (['card-number', 'card-expiry', 'card-code'] as const).flatMap((role) => [
    { role, title: 'is missing', shown: [] },
    { role, title: 'shows twice', shown: [{ control: 'E3' }, { control: 'E4' }] },
    { role, title: 'sits in a deeper frame', shown: [{ control: 'E3', depth: 2 }] },
    { role, title: 'is not on https', shown: [{ control: 'E3', origin: 'http://shop.example' }] },
    { role, title: 'is hidden', shown: [{ control: 'E3', skipped: 'hidden' }] },
  ]),
)('it finds no card field when the $role field $title', (row) => {
  const parts = [
    buildCardField({ control: 'E1', role: 'card-number' }),
    buildCardField({ control: 'E2', role: 'card-expiry' }),
    buildCardField({ control: 'E5', role: 'card-code' }),
  ];

  const picked = pickCardFields({
    origin: 'https://shop.example',
    fields: [
      ...parts.filter((part) => part.role !== row.role),
      ...row.shown.map((field) => buildCardField({ role: row.role, ...field })),
    ],
  });

  expect(picked).toStrictEqual({ kind: 'no-card-field' });
});

test.each(['card-number', 'card-expiry', 'card-code'])(
  'it types no card when the form of its %s field sends to a site that is neither the shop nor the frame',
  (sent) => {
    const parts = [
      { control: 'E1', role: 'card-number' },
      { control: 'E2', role: 'card-expiry' },
      { control: 'E3', role: 'card-code' },
    ] as const;

    const picked = pickCardFields({
      origin: 'https://shop.example',
      fields: parts.map((part) =>
        buildCardField({
          control: part.control,
          role: part.role,
          postsTo: part.role === sent ? 'https://elsewhere.example' : 'https://shop.example',
        }),
      ),
    });

    expect(picked).toStrictEqual({ kind: 'posts-elsewhere' });
  },
);
