import { expect, test } from 'bun:test';
import { collectPastLimit } from './collect-past-limit.ts';

test('it counts the messages past the limit of each sender by its first, and leaves out the rest', () => {
  expect(
    collectPastLimit([
      { messageID: 'one', senderID: 'planner', isPastLimit: false },
      { messageID: 'two', senderID: 'planner', isPastLimit: true },
      { messageID: 'three', senderID: 'critic', isPastLimit: true },
      { messageID: 'four', senderID: 'planner', isPastLimit: true },
    ]),
  ).toStrictEqual([
    { senderID: 'planner', messageID: 'two', count: 2 },
    { senderID: 'critic', messageID: 'three', count: 1 },
  ]);
});

test('it finds none when every message woke the thread or asked for no wake', () => {
  expect(
    collectPastLimit([{ messageID: 'one', senderID: 'planner', isPastLimit: false }]),
  ).toStrictEqual([]);
});
