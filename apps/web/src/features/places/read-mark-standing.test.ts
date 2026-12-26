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
    { place: 'cdn.ads.example', onCard: true },
    (name, input) => runRead(stub.nixie, name, input),
  );

  expect(standing).toStrictEqual(expected);
});

test('it leaves an offer whose input names no place as it is', async () => {
  const stub = buildStubNixie({});

  const standing = await readMarkStanding({}, (name, input) => runRead(stub.nixie, name, input));

  expect(standing).toStrictEqual({ isOffered: true, warning: null });
});
