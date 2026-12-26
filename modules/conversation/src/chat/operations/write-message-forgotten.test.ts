import { expect, test } from 'bun:test';
import { startTalkHost } from '../../test-utils/start-talk-host.ts';

function setupTest() {
  return startTalkHost();
}

test('it forgets a message for the assistant, with no line that names you', async () => {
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

test('it tells the assistant in one line that you forgot a message', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  const messageID = await ctx.post('The gate code is 4417.');

  await ctx.settle();
  await ctx.you().act('conversation.forget', { messageID });

  ctx.script({ text: 'Fine.' });

  await ctx.post('Thanks.');
  await ctx.settle();

  expect(JSON.stringify(ctx.requests.at(-1)?.messages)).toMatch(/Robin forgot message msg_\w+/u);
});
