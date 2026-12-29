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
    controls: [
      { control: 'E1', part: 'number' },
      { control: 'E2', part: 'expiry' },
      { control: 'E3', part: 'securityCode' },
    ],
    frames: ['https://pay.example'],
    destinations: ['https://pay.example'],
    hasUnmarked: false,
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

  expect(picked).toBeNull();
});

test.each(['card-number', 'card-expiry', 'card-code'])(
  'it names the site that the form of its %s field sends to',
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

    expect({ frames: picked?.frames, destinations: picked?.destinations }).toStrictEqual({
      frames: [],
      destinations: ['https://elsewhere.example'],
    });
  },
);

test('it points to a named number field and uses the marks for the other parts', () => {
  const picked = pickCardFields(
    {
      origin: 'https://shop.example',
      fields: [
        buildCardField({ control: 'E1', role: 'card-number' }),
        buildCardField({ control: 'E2', role: 'card-expiry' }),
        buildCardField({ control: 'E3', role: 'card-code' }),
        buildCardField({
          control: 'E4',
          role: null,
          skipped: 'nothing on it marks a sign-in field',
        }),
      ],
    },
    { number: 'E4' },
  );

  expect(picked).toStrictEqual({
    controls: [
      { control: 'E4', part: 'number' },
      { control: 'E2', part: 'expiry' },
      { control: 'E3', part: 'securityCode' },
    ],
    frames: [],
    destinations: [],
    hasUnmarked: true,
  });
});

test.each([
  { title: 'outside the view', number: 'E7', field: {} },
  { title: 'a control already used for expiry', number: 'E2', field: {} },
  { title: 'in a nested frame', number: 'E1', field: { depth: 2 } },
  { title: 'on HTTP', number: 'E1', field: { origin: 'http://second.test' } },
])('it picks no card when the named field is $title', (row) => {
  const picked = pickCardFields(
    {
      origin: 'https://shop.example',
      fields: [
        buildCardField({ control: 'E1', role: null, ...row.field }),
        buildCardField({ control: 'E2', role: 'card-expiry' }),
        buildCardField({ control: 'E3', role: 'card-code' }),
      ],
    },
    { number: row.number },
  );

  expect(picked).toBeNull();
});
