import { expect, test } from 'bun:test';
import { pickTurnScope } from './pick-turn-scope.ts';

test.each([
  { title: 'no scope as none', thread: { threadID: 'tide' }, expected: {} },
  {
    title: 'a run ID as the scope',
    thread: { threadID: 'tide', scopeID: '0a1b2c3d-4e5f' },
    expected: { scopeID: '0a1b2c3d-4e5f' },
  },
])('it takes $title', (row) => {
  expect(pickTurnScope(row.thread)).toStrictEqual(row.expected);
});

test('it refuses a scope that could hold words, without repeating it', () => {
  expect(() => pickTurnScope({ threadID: 'tide', scopeID: 'buy rope' })).toThrowWithMessage(
    TypeError,
    /^the thread tide has a scope that is not a token[^]*\(it has 8 characters\)$/u,
  );
});
