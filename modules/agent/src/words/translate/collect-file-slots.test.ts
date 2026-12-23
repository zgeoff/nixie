import { expect, test } from 'bun:test';
import { collectFileSlots } from './collect-file-slots.ts';

test.each([
  ['a file before a text', [{ type: 'string', field: 'file' }, { type: 'string' }], [true]],
  ['a text before a file', [{ type: 'string' }, { type: 'string', field: 'file' }], []],
  ['a link before a file', [{ format: 'uri' }, { type: 'string', field: 'file' }], [false]],
])('it says how sure a file is in a choice of %s', (_, anyOf, isSure) => {
  const slots = collectFileSlots({ anyOf }, 'file-1');

  expect(slots.map((slot) => slot.isSure)).toStrictEqual(isSure);
});

test('it finds a file beside a time that the model wrote as text', () => {
  const file = { type: 'string', field: 'file' };

  const photo = {
    type: 'object',
    properties: { at: { type: 'integer', field: 'time' }, cover: file },
  };

  const slots = collectFileSlots(
    { anyOf: [photo, { type: 'null' }] },
    { at: '2027-01-01T09:00', cover: 'file-1' },
    ['time'],
  );

  expect(slots).toStrictEqual([{ path: ['cover'], value: 'file-1', isSure: true, isName: false }]);
});
