import { expect, test } from 'bun:test';
import type { ThreadMessage } from '../../types.ts';
import { pickRecentMessages } from './pick-recent-messages.ts';

function setupTest() {
  return {
    build: (messageID: string, text: string | null): ThreadMessage => ({
      messageID,
      atMs: 1,
      from: 'owner',
      text,
      source: { type: 'message', id: messageID },
    }),
  };
}

test.each([
  ['through an included end', { messageID: 'm-2', isIncluded: true }, 100, ['m-1', 'm-2']],
  ['up to an excluded end', { messageID: 'm-2', isIncluded: false }, 100, ['m-1']],
  ['the newest that fit a small budget', { messageID: 'm-3', isIncluded: true }, 1, ['m-3']],
  ['nothing for an end it never saw', { messageID: 'm-9', isIncluded: true }, 100, []],
  ['nothing with no end', null, 100, []],
] as const)('it picks %s', (_name, end, budgetTokens, expected) => {
  const ctx = setupTest();
  const messages = [ctx.build('m-1', 'abcd'), ctx.build('m-2', 'efgh'), ctx.build('m-3', 'ijkl')];

  expect(
    pickRecentMessages(messages, { end, lostIDs: new Set(), budgetTokens }).map(
      (message) => message.messageID,
    ),
  ).toStrictEqual([...expected]);
});

test('it skips a forgotten message', () => {
  const ctx = setupTest();
  const messages = [ctx.build('m-1', 'abcd'), ctx.build('m-2', null)];

  expect(
    pickRecentMessages(messages, {
      end: { messageID: 'm-2', isIncluded: true },
      lostIDs: new Set(),
      budgetTokens: 100,
    }).map((message) => message.messageID),
  ).toStrictEqual(['m-1']);
});

test('it picks a message behind the end that the turn lost its copy of', () => {
  const ctx = setupTest();
  const messages = [ctx.build('m-1', 'abcd'), ctx.build('m-2', 'efgh'), ctx.build('m-3', 'ijkl')];

  expect(
    pickRecentMessages(messages, {
      end: { messageID: 'm-2', isIncluded: false },
      lostIDs: new Set(['m-3']),
      budgetTokens: 100,
    }).map((message) => message.messageID),
  ).toStrictEqual(['m-1', 'm-3']);
});
