import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSealedPlaces } from './parse-sealed-places.ts';

test('it reads the places of a task and those that the rules covered', () => {
  const places = ['address ann@shop.example'];

  expect(
    parseSealedPlaces({ name: 'Weed', places, coveredPlaces: ['domain shop.example'] }),
  ).toStrictEqual({ places, coveredPlaces: ['domain shop.example'] });
});

test('it reads no covered places of a task as it was made', () => {
  expect(parseSealedPlaces({ places: [] })).toStrictEqual({ places: [], coveredPlaces: [] });
});

test('it refuses a task with no places, and names the field', () => {
  expect(() => parseSealedPlaces({ name: 'Weed' })).toThrowWithMessage(
    UnreadableEventError,
    'tasks.created has no usable places',
  );
});
