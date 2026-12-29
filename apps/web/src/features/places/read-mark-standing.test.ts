import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { readMarkStanding } from './read-mark-standing.ts';
import { buildMockListedPlace } from './test-utils/build-mock-listed-place.ts';

test.each([
  ['no entry covers it', 0, 0, { isOffered: true, warning: null }],
  ['it is known or yours', 1, 0, { isOffered: false, warning: null }],
  [
    'it is blocked',
    1,
    1,
    {
      isOffered: false,
      warning:
        'cdn.ads.example is blocked now. If you approve this, nixie still goes ahead this once.',
    },
  ],
])('it says how the offer stands when %s', async (_title, covering, blocked, expected) => {
  const stub = buildStubNixie({});

  stub.updateValueByInput('places.list', (input) => {
    const total = pickField(input, 'level') === 'blocked' ? blocked : covering;

    return {
      places: Array.from({ length: total }, () => buildMockListedPlace()),
      total,
      nextAfter: null,
    };
  });

  const standing = await readMarkStanding(
    { places: [{ place: 'cdn.ads.example' }] },
    (name, input) => runRead(stub.nixie, name, input),
  );

  expect(standing).toStrictEqual(expected);
});

test.each([
  ['one of them is blocked', ['seeds.example', 'cdn.ads.example'], false],
  ['one of them is not known yet', ['seeds.example', 'fresh.example'], true],
])(
  'it says whether an offer for several places stands when %s',
  async (_title, places, isOffered) => {
    const stub = buildStubNixie({});

    stub.updateValueByInput('places.list', (input) => {
      const covers = pickField(input, 'covers');
      const isAsked = pickField(input, 'level') === 'blocked';

      const total =
        covers === 'seeds.example' ? Number(!isAsked) : Number(covers === 'cdn.ads.example');

      return { places: [], total, nextAfter: null };
    });

    const standing = await readMarkStanding(
      { places: places.map((place) => ({ place })) },
      (name, input) => runRead(stub.nixie, name, input),
    );

    expect(standing.isOffered).toBe(isOffered);
  },
);

test('it leaves an offer whose input names no place as it is', async () => {
  const stub = buildStubNixie({});

  const standing = await readMarkStanding({}, (name, input) => runRead(stub.nixie, name, input));

  expect(standing).toStrictEqual({ isOffered: true, warning: null });
});
