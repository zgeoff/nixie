import { expect, test } from 'bun:test';
import { buildEventProblems } from './build-event-problems.ts';

function setupTest() {
  return {
    open: { type: 'object', properties: { place: { type: 'string' } }, required: ['place'] },
  };
}

test.each([
  ['an event that is declared, with data that fits', 'open', { place: 'port' }, []],
  ['an event that is not declared', 'close', {}, ['The event close is not declared.']],
  [
    'an event that every object has by nature',
    'toString',
    {},
    ['The event toString is not declared.'],
  ],
  ['data that does not fit', 'open', { place: 4 }, ['open.place must be a string.']],
  [
    'an event with no data, where its schema asks for some',
    'open',
    undefined,
    ['open must be a object.'],
  ],
])('it checks %s', (_what, ...[name, data, problems]) => {
  expect(buildEventProblems(setupTest(), name, data)).toStrictEqual(problems);
});

test('it lets a page that declares no events send any', () => {
  expect(buildEventProblems(undefined, 'close', { any: 1 })).toStrictEqual([]);
});
