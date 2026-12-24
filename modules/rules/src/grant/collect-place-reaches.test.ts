import { expect, test } from 'bun:test';
import { collectPlaceReaches } from './collect-place-reaches.ts';

test('it covers only nixie itself for a task with no places', () => {
  expect(collectPlaceReaches([])).toStrictEqual(['none']);
});

test('it keeps the sites apart from the other places, with one entry for each kind', () => {
  const reaches = collectPlaceReaches([
    'address sam@shop.example',
    'host shop.example',
    'origin http://192.0.2.7:8080',
    'address kim@shop.example',
    'room kitchen',
    'room',
  ]);

  expect(reaches).toStrictEqual([
    'none',
    [
      { kind: 'host', in: ['shop.example'] },
      { kind: 'origin', in: ['http://192.0.2.7:8080'] },
    ],
    [{ kind: 'address', in: ['sam@shop.example', 'kim@shop.example'] }, { kind: 'room' }],
  ]);
});
