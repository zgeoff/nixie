import { expect, test } from 'bun:test';
import { keepCallerOrder } from './keep-caller-order.ts';

test('it keeps the saved order of callers that stay the same, in the rule and its except blocks', () => {
  const held = {
    name: 'r',
    ruling: 'ask' as const,
    actors: ['one', 'two'],
    except: [{ actors: ['three', 'four'] }],
  };

  const edited = {
    name: 'r',
    ruling: 'ask' as const,
    actors: ['two', 'one'],
    except: [{ actors: ['four', 'three'] }],
  };

  expect(keepCallerOrder(held, edited)).toStrictEqual(held);
});

test.each([
  ['one is added', ['one', 'two'], ['two', 'one', 'three']],
  ['one is taken out', ['one', 'two'], ['two']],
  ['one is swapped for another', ['one', 'two'], ['three', 'one']],
])('it takes the new order when %s', (_case, before, after) => {
  expect(
    keepCallerOrder(
      { name: 'r', ruling: 'ask', actors: before },
      { name: 'r', ruling: 'ask', actors: after },
    ),
  ).toStrictEqual({ name: 'r', ruling: 'ask', actors: after });
});
