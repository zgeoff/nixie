import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { namePlaceSubject } from './name-place-subject.ts';
import { buildMockListedPlace } from './test-utils/build-mock-listed-place.ts';

function setupTest() {
  const stub = buildStubNixie({});

  return {
    ...stub,
    readName: (id: string) =>
      namePlaceSubject({ type: 'places.place', id }, (name, input) =>
        runRead(stub.nixie, name, input),
      ),
  };
}

test.each([
  ['place-1', 'the place “Sam”'],
  ['place-2', 'the place “seeds.example”'],
  ['place-3', "a place whose record nixie can't read"],
  ['place-4', null],
])('it names %s as %p', async (id, expected) => {
  const ctx = setupTest();

  ctx.updateValue('places.list', {
    places: [
      buildMockListedPlace({ placeID: null, place: 'robin@home.example', level: 'yours' }),
      buildMockListedPlace({ placeID: 'place-1', place: 'sam@shop.example', name: 'Sam' }),
      buildMockListedPlace({ placeID: 'place-2', place: 'seeds.example' }),
      buildMockListedPlace({ placeID: 'place-3', place: null }),
    ],
    total: 4,
    nextAfter: null,
  });

  const name = await ctx.readName(id);

  expect(name).toBe(expected);
});

test('it reads on until it finds a place that is past the first page', async () => {
  const ctx = setupTest();

  ctx.updateValue('places.list', { places: [], total: 1, nextAfter: 'place-8' });

  const gate = ctx.hold('places.list');
  const reading = ctx.readName('place-9');

  await waitFor(() => {
    expect(ctx.calls).toHaveLength(1);
  });

  const second = ctx.hold('places.list');

  gate.resolve();

  await waitFor(() => {
    expect(ctx.calls).toHaveLength(2);
  });

  ctx.updateValue('places.list', {
    places: [buildMockListedPlace({ placeID: 'place-9', name: 'Sam' })],
    total: 1,
    nextAfter: null,
  });

  second.resolve();

  const name = await reading;

  expect({ name, reads: ctx.calls.map((call) => call.input) }).toStrictEqual({
    name: 'the place “Sam”',
    reads: [{ limit: 200 }, { limit: 200, after: 'place-8' }],
  });
});
