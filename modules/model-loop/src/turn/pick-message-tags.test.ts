import { expect, test } from 'bun:test';
import { pickMessageTags } from './pick-message-tags.ts';

function setupTest() {
  return {
    message: {
      messageID: '0a1b2c3d-4e5f-6789-abcd-ef0123456789',
      atMs: 0,
      from: 'sender',
      text: 'Dentist at 9.',
      source: { type: 'chat.message', id: '0a1b2c3d-4e5f-6789-abcd-ef0123456789' },
    } as const,
  };
}

test("it keeps a message's short ID and v1 type", () => {
  const ctx = setupTest();

  expect(
    pickMessageTags({ ...ctx.message, shortID: 'c4kf2', messageType: 'reminder' }),
  ).toStrictEqual({
    shortID: 'c4kf2',
    messageType: 'reminder',
  });
});

test.each([
  { title: 'no tags', tags: {} },
  { title: 'a short ID with words in it', tags: { shortID: 'buy rope' } },
  { title: 'a type with capitals', tags: { messageType: 'Reminder' } },
])('it leaves out $title', (row) => {
  const ctx = setupTest();

  expect(pickMessageTags({ ...ctx.message, ...row.tags })).toStrictEqual({});
});
