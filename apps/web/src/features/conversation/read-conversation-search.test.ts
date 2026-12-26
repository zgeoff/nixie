import { expect, test } from 'bun:test';
import { readConversationSearch } from './read-conversation-search.ts';

test.each([
  [{ message: 'msg-7' }, { message: 'msg-7' }],
  [{ message: '' }, {}],
  [{ message: 7 }, {}],
  [{ other: 'msg-7' }, {}],
])('it reads the message to open at from %o', (search, expected) => {
  expect(readConversationSearch(search)).toStrictEqual(expected);
});
