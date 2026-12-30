import { expect, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { field } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';

async function setupTest() {
  const ctx = await startAssistantTestHost([], { isStoreInMemory: true });

  const threadID = field.id('conversation.thread').parse(CONVERSATION_THREAD_ID);

  const asAgent = (inboxID: string) =>
    ctx.nixie.host.capability(
      ctx.nixie.actors.assistant,
      ['conversation.history', 'conversation.post-thread', 'threads.read'],
      { cause: [{ type: 'threads.thread', id: inboxID }] },
    );

  const postAsAgent = async (inboxID: string, destination: string, words: string) => {
    const asked = await asAgent(inboxID).actByName('conversation.post-thread', {
      threadID: destination,
      message: words,
    });

    invariant(asked.kind === 'asked', () => JSON.stringify(asked));

    const questions = await ctx.nixie.you.act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done');

    const question = questions.value.find((item) => item.id === asked.questionID);

    invariant(question?.description.kind === 'drawn');

    const approved = await ctx.nixie.you.act('kernel.answer', {
      questionID: question.id,
      choice: 'approve',
      seenDescriptionVersion: question.description.version,
    });

    invariant(approved.kind === 'done', () => JSON.stringify(approved));
  };

  const postAsUser = async (_inboxID: string, destination: string, words: string) => {
    const post = await ctx.nixie.you.act('conversation.send', {
      threadID: field.id('conversation.thread').parse(destination),
      membershipVersion: 1,
      message: words,
    });

    invariant(post.kind === 'done', () => JSON.stringify(post));
  };

  return { ...ctx, threadID, asAgent, postAsAgent, postAsUser, you: ctx.nixie.you };
}

test.each([
  { sender: 'the user', send: 'postAsUser', words: 'Leave the funnel in the top drawer.' },
  { sender: 'an agent', send: 'postAsAgent', words: 'The hand drill is in the cupboard.' },
] as const)(
  'it erases a delivery from $sender in both histories and model lookups',
  async (fixture) => {
    const words = fixture.words;

    const ctx = await setupTest();
    const origin = await ctx.you.act('conversation.create-thread', { message: 'Workshop notes' });

    invariant(origin.kind === 'done');

    const originThreadID = field.id('conversation.thread').parse(origin.value.threadID);

    const originHistory = await ctx.you.act('conversation.read-thread', {
      threadID: originThreadID,
    });

    invariant(originHistory.kind === 'done');

    const inboxID = originHistory.value.thread.participants[0]?.inboxID;

    invariant(inboxID !== undefined);

    await ctx[fixture.send](inboxID, ctx.threadID, words);

    const canonicalBefore = await ctx.you.act('conversation.read-thread', {
      threadID: ctx.threadID,
    });

    invariant(canonicalBefore.kind === 'done');

    const canonicalID = canonicalBefore.value.messages.find(
      (message) => message.text === words,
    )?.messageID;

    invariant(canonicalID !== undefined);

    const canonicalMessageID = field.id('conversation.message').parse(canonicalID);

    const legacy = await ctx.you.act('conversation.read', {});

    invariant(legacy.kind === 'done');

    const delivery = legacy.value.find(
      (message) => message.state === 'present' && message.text === words,
    );

    invariant(delivery !== undefined && delivery.messageID !== canonicalID);

    const readingAgent = ctx.asAgent(inboxID);
    const query = { threadID: ctx.threadID, messageID: canonicalMessageID };
    const logQuery = { messageID: canonicalMessageID };

    const before = await readingAgent.actByName('conversation.history', query);
    const logBefore = await readingAgent.actByName('threads.read', logQuery);

    invariant(
      JSON.stringify(before).includes(words) && JSON.stringify(logBefore).includes(words),
      () => JSON.stringify({ before, logBefore }),
    );

    const forget = await ctx.you.act('conversation.forget', { messageID: delivery.messageID });

    const [legacyAfter, canonicalAfter, historyAfter, logAfter] = await Promise.all([
      ctx.you.act('conversation.read', { messageID: delivery.messageID }),
      ctx.you.act('conversation.read-thread', { threadID: ctx.threadID }),
      readingAgent.actByName('conversation.history', query),
      readingAgent.actByName('threads.read', logQuery),
    ]);

    invariant(legacyAfter.kind === 'done' && canonicalAfter.kind === 'done');

    expect({
      forget: forget.kind,
      legacy: legacyAfter.value.map((message) => message.state),
      canonical: canonicalAfter.value.messages.find((message) => message.messageID === canonicalID)
        ?.text,
      history: historyAfter.kind,
      log: logAfter.kind,
      exposesWords: JSON.stringify([historyAfter, logAfter]).includes(words),
    }).toStrictEqual({
      forget: 'done',
      legacy: ['forgotten'],
      canonical: null,
      history: 'done',
      log: 'done',
      exposesWords: false,
    });
  },
);

test('it renders a model text block for a post from another thread and keeps the owner’s pasted spans', async () => {
  const ctx = await setupTest();
  const read = await ctx.you.act('conversation.read-thread', { threadID: ctx.threadID });

  invariant(read.kind === 'done');

  const [reader] = read.value.thread.participants;

  invariant(reader !== undefined);

  const settledOpening = 'The board lists a spare latch.';

  ctx.scripted.push({ toolUses: [{ name: 'turn_end_silently', input: {} }] });

  const opened = await ctx.you.act('conversation.create-thread', {
    message: settledOpening,
    pasted: [{ start: 18, end: 29, source: 'pasted' }],
  });

  invariant(opened.kind === 'done');

  const target = field.id('conversation.thread').parse(opened.value.threadID);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });

  const peerWords = 'The brass latch fits the side gate.';

  ctx.scripted.push({
    when: (request) => JSON.stringify(request.messages).includes(settledOpening),
    toolUses: [{ name: 'turn_end_silently', input: {} }],
  });

  await ctx.postAsAgent(reader.inboxID, target, peerWords);

  const lookup = 'Read the latch discussion.';

  ctx.scripted.push(
    {
      when: (request) => JSON.stringify(request.messages).includes(lookup),
      toolUses: [
        { name: 'threads_read', input: { threadID: target } },
        { name: 'log_read', input: { threadID: target, include: ['user', 'others'] } },
      ],
    },
    {
      when: (request) => JSON.stringify(request.messages).includes(lookup),
      text: 'Read it.',
    },
  );

  await ctx.you.act('conversation.send', {
    threadID: ctx.threadID,
    membershipVersion: 1,
    message: lookup,
  });

  const rendered = await waitFor(() => {
    const messages = ctx.scripted.requests.flatMap((request) => request.messages);

    const history = messages.findLast(
      (message) => message.role === 'result' && message.name === 'threads_read',
    );

    const log = messages.findLast(
      (message) => message.role === 'result' && message.name === 'log_read',
    );

    invariant(history?.role === 'result' && log?.role === 'result');

    return { history: history.text, log: log.text };
  });

  const peerBlock = /<model-text[^>]*>[^<]*The brass latch fits the side gate\.<\/model-text/u;
  const ownerBlock = /<model-text[^>]*>[^<]*The board lists a spare latch\.<\/model-text/u;

  expect(rendered.history).toMatch(peerBlock);
  expect(rendered.log).toMatch(peerBlock);
  expect(rendered.history).not.toMatch(ownerBlock);
  expect(rendered.history).toContain('"source":"pasted"');
});
