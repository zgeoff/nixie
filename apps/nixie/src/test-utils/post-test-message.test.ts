import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { postTestMessage } from './post-test-message.ts';
import { readTestMessages } from './read-test-messages.ts';
import { readTestThread } from './read-test-thread.ts';

function setupTest() {
  return startAssistantTestHost([{ text: 'Noted.' }, { text: 'Noted again.' }], {
    isStoreInMemory: true,
  });
}

test('it finds no thread, and no message, before anything is written', async () => {
  const ctx = await setupTest();
  const thread = await readTestThread(ctx.nixie.you);
  const messages = await readTestMessages(ctx.nixie.you);

  expect({ thread, messages: messages.value }).toStrictEqual({ thread: null, messages: [] });
});

test('it opens a thread with the first message and writes the next one to it', async () => {
  const ctx = await setupTest();
  const first = await postTestMessage(ctx.nixie.you, { message: 'Sow the peas.' });
  const second = await postTestMessage(ctx.nixie.you, { message: 'Sow the beans.' });

  invariant(first.kind === 'done' && second.kind === 'done', 'both were written');

  const messages = await readTestMessages(ctx.nixie.you);

  expect({
    isSameThread: first.value.threadID === second.value.threadID,
    texts: messages.value.filter((each) => each.author.kind === 'user').map((each) => each.text),
  }).toStrictEqual({ isSameThread: true, texts: ['Sow the peas.', 'Sow the beans.'] });
});
