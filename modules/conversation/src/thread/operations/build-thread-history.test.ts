import { expect, test } from 'bun:test';
import { pickDoneValue } from '../../test-utils/pick-done-value.ts';
import { startThreadHost } from '../../test-utils/start-thread-host.ts';

function setupTest() {
  return startThreadHost();
}

test('it gives the agent of one check no way into another, by list, page or message', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({
    text: 'The code is 4417.',
    when: (request) => JSON.stringify(request.messages[0]).includes('Keep the gate code.'),
  });

  const secret = await ctx.createThread('Keep the gate code.');

  await ctx.settle();

  const page = await ctx.readThread(secret.threadID);

  const messageID = page.items.at(-1)?.messageID ?? '';

  ctx.scriptCheck(
    {
      toolUses: [
        { name: 'threads_find', input: {} },
        { name: 'threads_read', input: { threadID: secret.threadID } },
        { name: 'threads_read', input: { threadID: secret.threadID, messageID } },
        { name: 'threads_send', input: { threadID: secret.threadID, message: 'Hello.' } },
      ],
      when: (request) => JSON.stringify(request.messages[0]).includes('Look around.'),
    },
    {
      text: 'Nothing to see.',
      when: (request) => JSON.stringify(request.messages[0]).includes('Look around.'),
    },
  );

  await ctx.createThread('Look around.');
  await ctx.settle();

  const seen = JSON.stringify(ctx.requests.at(-1)?.messages);

  expect({
    wasTold: seen.includes('4417') || seen.includes('gate code'),
    refusals: seen.split('There is no thread with that ID').length - 1,
  }).toStrictEqual({ wasTold: false, refusals: 3 });
});

test('it shows only you where a thread was started from and reads one message whole', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Twelve.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();

  const read = await ctx.you().act('conversation.history', {
    threadID: created.threadID,
    messageID: created.startMessageID,
  });

  expect(pickDoneValue(read)).toStrictEqual({
    messageID: created.startMessageID,
    text: 'Count the pears.',
  });
});

test('it erases a forgotten message of a thread from its history and its subject', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Twelve.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();

  const forgotten = await ctx
    .you()
    .act('conversation.forget', { messageID: created.startMessageID });

  const page = await ctx.readThread(created.threadID);

  expect({
    forgotten: forgotten.kind,
    subject: page.subject,
    first: page.items[0],
  }).toMatchObject({
    forgotten: 'done',
    subject: '',
    first: { messageID: created.startMessageID, state: 'forgotten' },
  });
});

test('it pages a long history from the newest back', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Ready.' });

  const created = await ctx.createThread('Keep count.');

  await ctx.settle();

  for (let count = 1; count <= 30; count += 1) {
    ctx.scriptChat({ text: `Noted ${count}.` });

    await ctx.send(created.threadID, `Pear ${count}.`);
    await ctx.settle();
  }

  const newest = await ctx.readThread(created.threadID);

  const older = await ctx
    .you()
    .act('conversation.history', { threadID: created.threadID, cursor: newest.next ?? '' });

  expect({
    newest: newest.items.length,
    older: pickDoneValue(older),
  }).toMatchObject({ newest: 50, older: { next: null, items: { length: 12 } } });
});

test('it gives your own chat a name, so a message from it is never from a forgotten thread', async () => {
  const ctx = await setupTest();

  ctx.scriptMain({ text: 'Hello.' });

  const empty = await ctx.readThread('conversation');

  await ctx.post('Good morning.');
  await ctx.settle();

  const page = await ctx.readThread('conversation');

  expect([empty.subject, page.subject]).toStrictEqual(['Your chat', 'Your chat']);
});
