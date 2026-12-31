import { expect, test } from 'bun:test';
import { startTalkHost } from '../../test-utils/start-talk-host.ts';

function setupTest() {
  return startTalkHost();
}

test('it forgets a message for the assistant, and leaves its place in the conversation', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  const messageID = await ctx.post('The gate code is 4417.');

  await ctx.settle();

  ctx.script(
    { toolUses: [{ name: 'conversation_forget', input: { messageID } }] },
    { text: 'Gone.' },
  );

  await ctx.post('Forget the gate code.');
  await ctx.settle();

  const texts = await ctx.readTexts();

  expect(texts).toStrictEqual(['forgotten', 'Noted.', 'Forget the gate code.', 'Gone.']);
});

test('it tells the assistant nothing when you forget a message', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  const messageID = await ctx.post('The gate code is 4417.');

  await ctx.settle();
  await ctx.you().act('conversation.forget', { messageID });

  const log = await ctx.readOpenedLog();

  const delivered = log
    .filter((event) => event.envelope.kind === 'threads.delivered')
    .map((event) => event.envelope.subject.id);

  expect(delivered).toStrictEqual([messageID]);
});
