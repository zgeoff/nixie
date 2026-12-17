import { expect, test } from 'bun:test';
import { toContractMessage } from './to-contract-message.ts';

function setupTest() {
  return {
    owner: { actorID: 'owner-1', role: 'owner' },
    assistant: { actorID: 'assistant-1', role: 'assistant' },
  };
}

test.each([
  [{ kind: 'actor', actorID: 'owner-1' }, { from: 'owner' }],
  [{ kind: 'actor', actorID: 'assistant-1' }, { from: 'assistant' }],
  [{ kind: 'sender', sender: 'assistant' }, { from: 'assistant' }],
  [
    { kind: 'sender', sender: 'reminders' },
    { from: 'sender', sender: 'reminders' },
  ],
] as const)('it names the author %p as %p', (author, named) => {
  const ctx = setupTest();

  const message = toContractMessage(
    { messageID: 'm-1', atMs: 5, author, state: 'present', text: 'Kettle on' },
    [ctx.owner, ctx.assistant],
  );

  expect(message).toStrictEqual({
    messageID: 'm-1',
    atMs: 5,
    ...named,
    state: 'present',
    text: 'Kettle on',
  });
});

test('it keeps a forgotten message in place with no text', () => {
  const ctx = setupTest();

  const message = toContractMessage(
    {
      messageID: 'm-2',
      atMs: 6,
      author: { kind: 'actor', actorID: 'owner-1' },
      state: 'forgotten',
    },
    [ctx.owner],
  );

  expect(message).toStrictEqual({ messageID: 'm-2', atMs: 6, from: 'owner', state: 'forgotten' });
});

test('it shows a damaged message without the detail of the damage', () => {
  const ctx = setupTest();

  const message = toContractMessage(
    { messageID: 'm-3', atMs: 7, author: { kind: 'actor', actorID: 'owner-1' }, state: 'damaged' },
    [ctx.owner],
  );

  expect(message).toStrictEqual({ messageID: 'm-3', atMs: 7, from: 'owner', state: 'damaged' });
});
