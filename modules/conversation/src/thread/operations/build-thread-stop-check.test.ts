import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startThreadHost } from '../../test-utils/start-thread-host.ts';

async function setupTest() {
  const ctx = await startThreadHost();

  // Two checks that the assistant started with the same words, each held open on a card of its own.
  const startTwins = async () => {
    ctx.asking.add('yard.mail');
    ctx.asking.add('conversation.stop-check');

    const brief = { message: 'Count the pears.' };

    ctx.scriptMain(
      {
        toolUses: [
          { name: 'threads_create', input: brief },
          { name: 'threads_create', input: brief },
        ],
      },
      { text: 'Both are started.' },
    );

    ctx.scriptCheck(
      { toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }] },
      { toolUses: [{ name: 'yard_mail', input: { to: 'Alex' } }] },
      { text: 'It waits.' },
      { text: 'It waits too.' },
    );

    await ctx.post('Count them twice.');
    await ctx.settle();

    const listed = await ctx.readThreads();

    const [first, second] = listed.map((thread) => ({
      threadID: thread.threadID,
      messageID: thread.startMessageID ?? '',
    }));

    invariant(first !== undefined && second !== undefined, 'two checks run');

    const readStopCards = async () => {
      const questions = await ctx.readQuestions();

      return questions.flatMap((question) =>
        question.description.kind === 'drawn' &&
        question.description.value.sentence === 'Stop a check'
          ? [{ questionID: question.id, ...question.description }]
          : [],
      );
    };

    return { first, second, readStopCards };
  };

  return { ...ctx, startTwins };
}

test('it stops the check and leaves its thread open for a follow-up', async () => {
  const ctx = await setupTest();

  const entered = Promise.withResolvers<void>();

  ctx.scriptCheck({
    text: 'Counting.',
    gate: Promise.withResolvers<void>().promise,
    when: () => {
      entered.resolve();

      return true;
    },
  });

  ctx.scriptChat({ text: 'Stopped, as you asked.' });

  const created = await ctx.createThread('Count the pears.');

  await entered.promise;

  const stopped = await ctx.you().act('conversation.stop-check', {
    threadID: created.threadID,
    messageID: created.startMessageID,
  });

  await ctx.settle();

  const afterStop = await ctx.readThread(created.threadID);

  await ctx.send(created.threadID, 'How far did you get?');
  await ctx.settle();

  const page = await ctx.readThread(created.threadID);

  expect({
    stopped: stopped.kind,
    state: afterStop.state,
    startMessageID: afterStop.startMessageID,
    last: page.items.at(-1),
  }).toMatchObject({
    stopped: 'done',
    state: 'stopped',
    startMessageID: undefined,
    last: { text: 'Stopped, as you asked.' },
  });
});

test('it refuses to stop a check that has finished', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Twelve.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();

  const result = await ctx.you().act('conversation.stop-check', {
    threadID: created.threadID,
    messageID: created.startMessageID,
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'stale' } });
});

test('it says a thread that is not there is not found', async () => {
  const ctx = await setupTest();

  const result = await ctx
    .you()
    .act('conversation.stop-check', { threadID: 'nowhere', messageID: 'none' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it gives a check that was started from another no way into it by writing there', async () => {
  const ctx = await setupTest();

  const up = { threadID: '', message: 'A question for you.' };

  ctx.asking.add('yard.mail');

  // A stop that waits for approval would put the parent's brief on a card for the child.
  ctx.asking.add('conversation.stop-check');

  // The parent stays open on its card while the check it started writes to it.
  ctx.scriptCheck(
    {
      toolUses: [{ name: 'threads_create', input: { message: 'Plan the peas.' } }],
      when: (request) => JSON.stringify(request.messages[0]).includes('Keep the gate code.'),
    },
    {
      toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }],
      when: (request) => JSON.stringify(request.messages[0]).includes('Keep the gate code.'),
    },
    {
      toolUses: [{ name: 'threads_send', input: up }],
      when: (request) => {
        const asked = /From thread (?<asker>[\w-]+), written in thread/u.exec(
          JSON.stringify(request.messages),
        );

        up.threadID = asked?.groups?.['asker'] ?? '';

        return JSON.stringify(request.messages[0]).includes('Plan the peas.') && asked !== null;
      },
    },
    { text: 'Noted.' },
    { text: 'Noted again.' },
    { text: 'Noted once more.' },
    { text: 'And again.' },
  );

  const parent = await ctx.createThread('Keep the gate code.');

  await ctx.settle();

  const childInbox = ctx.inboxes.find((inbox) => inbox.threadID !== parent.threadID)?.inboxID ?? '';
  const child = ctx.agentAt(childInbox);

  const list = await child.act('conversation.find', {});
  const page = await child.act('conversation.history', { threadID: parent.threadID });

  const stopped = await child.act('conversation.stop-check', {
    threadID: parent.threadID,
    messageID: parent.startMessageID,
  });

  const threads = await ctx.readThreads();

  expect({
    wrote: up.threadID === parent.threadID,
    listed: JSON.stringify(list).includes(parent.threadID),
    page,
    stopped,
    state: threads.find((thread) => thread.threadID === parent.threadID)?.state,
  }).toMatchObject({
    wrote: true,
    listed: false,
    page: { kind: 'refused', refusal: { kind: 'not-found' } },
    stopped: { kind: 'refused', refusal: { kind: 'not-found' } },
    state: 'waiting',
  });
});

test('it names the check on its card, and keeps two with the same words apart', async () => {
  const ctx = await setupTest();
  const twins = await ctx.startTwins();

  const chat = ctx.agentAt('conversation');

  await chat.act('conversation.stop-check', twins.first);
  await chat.act('conversation.stop-check', twins.second);

  const cards = await twins.readStopCards();

  const last = cards.at(-1);

  invariant(last !== undefined, 'a stop asked for approval');

  await ctx.you().act('kernel.answer', {
    questionID: last.questionID,
    choice: 'approve',
    seenDescriptionVersion: last.version,
  });

  await ctx.settle();

  const listed = await ctx.readThreads();

  expect({
    fields: cards.map((card) => card.value.fields),
    versions: new Set(cards.map((card) => card.version)).size,
    running: listed.filter((thread) => thread.startMessageID !== undefined).length,
  }).toStrictEqual({
    fields: [
      [{ label: 'Check', value: 'Count the pears.' }],
      [{ label: 'Check', value: 'Count the pears.' }],
    ],
    versions: 2,
    running: 1,
  });
});

test('it raises no card to stop with a start message of another check', async () => {
  const ctx = await setupTest();
  const twins = await ctx.startTwins();

  const result = await ctx.agentAt('conversation').act('conversation.stop-check', {
    threadID: twins.first.threadID,
    messageID: twins.second.messageID,
  });

  const cards = await twins.readStopCards();

  expect({ result, cards }).toMatchObject({
    result: { kind: 'refused', refusal: { kind: 'stale' } },
    cards: [],
  });
});

test('it names a check whose brief is forgotten without its words', async () => {
  const ctx = await setupTest();
  const twins = await ctx.startTwins();

  await ctx.you().act('conversation.forget', { messageID: twins.first.messageID });
  await ctx.agentAt('conversation').act('conversation.stop-check', twins.first);

  const cards = await twins.readStopCards();

  expect(cards.map((card) => card.value.fields)).toStrictEqual([
    [{ label: 'Check', value: 'A check whose first message is forgotten' }],
  ]);
});
