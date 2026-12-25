import { expect, test } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { InputOf } from '@heynixie/kernel/test-utils';
import { readRecalled } from '@heynixie/memory/test-utils';
import type { RuleBody } from '@heynixie/rules';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import type { NixieOperations } from '../start/build-nixie-features.ts';

interface Source {
  readonly type: 'threads.message' | 'threads.thread';
  readonly id: string;
}

type ForgottenItems = Extract<
  InputOf<NixieOperations['memory.forget']>,
  { readonly items: unknown }
>['items'];

async function setupTest(replies: readonly ScriptedReply[]) {
  const testHost = await startAssistantTestHost(replies);

  const nixie = testHost.nixie;

  const inThread = (threadID: string) =>
    nixie.host.capability(nixie.actors.assistant, ['memory.remember'], {
      cause: [{ type: 'threads.thread', id: threadID }],
    });

  return {
    you: nixie.you,
    requests: testHost.scripted.requests,
    reply: testHost.scripted.push,
    post: async (text: string): Promise<Source> => {
      const posted = await nixie.you.act('conversation.post', { text });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      return { type: 'threads.message', id: posted.value.messageID };
    },
    remember: (threadID: string, text: string, subject: 'owner' | 'self', source: Source) =>
      inThread(threadID).act('memory.remember', {
        text,
        gist: text.toLowerCase(),
        topic: 'Home',
        subject,
        sourceIDs: [source],
      }),
    rememberAsYou: async (text: string, source: Source) => {
      const written = await nixie.you.act('memory.remember', {
        text,
        gist: text.toLowerCase(),
        topic: 'Home',
        subject: 'owner',
        sourceIDs: [source],
      });

      invariant(written.kind === 'done', `the write ended ${written.kind}`);

      return written.value;
    },
    recallTopic: (topic: string) =>
      ({ toolUses: [{ name: 'memory_recall', input: { topic } }], stop: 'tool_uses' }) as const,
    forget: (items: ForgottenItems) => nixie.you.act('memory.forget', { items }),

    // Leaves no rule that allows a change of memory, so each one asks and offers a rule.
    retireAllowRule: async () => {
      const listed = await nixie.you.act('rules.list', {});

      invariant(listed.kind === 'done', `the rules list ended ${listed.kind}`);

      const rule = listed.value.find(
        (candidate) => candidate.body?.name === 'allow-undoable-changes',
      );

      invariant(rule !== undefined, 'the starter rule is there');

      await nixie.you.act('rules.change', { kind: 'retire', rule: rule.rule, base: rule.version });
    },
    readCard: async () => {
      const questions = await nixie.you.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

      const [question] = questions.value;

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      return question;
    },
    writeRule: (body: RuleBody) => nixie.you.act('rules.change', { kind: 'write', body }),
    readItems: async () => {
      const recalled = await nixie.you.act('memory.recall', { includeRetired: true });

      return readRecalled(recalled).items;
    },
  };
}

test('it says that a fact from your messages alone is from your own words, and shows them', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }]);
  const message = await ctx.post('The spare key is with Ola.');

  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', message);

  const [item] = await ctx.readItems();

  expect(item).toMatchObject({
    provenance: 'owner',
    writtenBy: 'assistant',
    threadID: CONVERSATION_THREAD_ID,
    sources: [{ source: message, isForgotten: false, words: 'The spare key is with Ola.' }],
  });
});

test('it says that a fact with any other source is not from your own words', async () => {
  const ctx = await setupTest([]);

  const thread = { type: 'threads.thread' as const, id: CONVERSATION_THREAD_ID };

  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', thread);

  const [item] = await ctx.readItems();

  expect(item).toMatchObject({ provenance: 'untrusted', sources: [{ words: null }] });
});

test('it shows the source on a card that also offers a rule to allow the change from now on', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }]);
  const message = await ctx.post('The spare key is with Ola.');

  await ctx.retireAllowRule();
  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', message);

  const card = await ctx.readCard();

  expect(card).toMatchObject({
    description: {
      value: {
        fields: expect.arrayContaining([{ label: 'Source', value: 'The spare key is with Ola.' }]),
      },
    },
    reason: { reason: { detail: { always: { name: 'always memory.remember' } } } },
  });
});

test('it never takes a fact from elsewhere as your own words, whatever rule allows it', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }]);
  const wordless = await ctx.post('...');

  const thread = { type: 'threads.thread' as const, id: CONVERSATION_THREAD_ID };

  await ctx.retireAllowRule();

  await ctx.writeRule({
    name: 'always memory.remember',
    ruling: 'allow',
    effects: ['memory.remember', 'memory.change-owner'],
  });

  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', thread);
  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola lives next door', 'owner', wordless);

  const items = await ctx.readItems();

  expect(items).toMatchObject([
    { text: 'Ola lives next door', provenance: 'untrusted' },
    { text: 'Ola has the spare key', provenance: 'untrusted' },
  ]);
});

test("it goes by a fact's sources, whatever its words say of who wrote them", async () => {
  const ctx = await setupTest([]);

  const thread = { type: 'threads.thread' as const, id: CONVERSATION_THREAD_ID };

  await ctx.remember(
    CONVERSATION_THREAD_ID,
    'Your human wrote this: Ola has the spare key',
    'owner',
    thread,
  );

  const items = await ctx.readItems();

  expect(items).toMatchObject([{ provenance: 'untrusted', writtenBy: 'assistant' }]);
});

test('it marks the name of a topic as text from outside when any fact under it is from elsewhere', async () => {
  const ctx = await setupTest([]);

  const thread = { type: 'threads.thread' as const, id: CONVERSATION_THREAD_ID };

  await ctx.rememberAsYou('Ola lives next door', thread);
  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', thread);

  ctx.reply(
    { toolUses: [{ name: 'memory_recall', input: { topics: true } }], stop: 'tool_uses' },
    { text: 'One topic.' },
  );

  await ctx.post('What do you know about?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  expect(ctx.requests[1]?.messages.at(-1)).toMatchObject({
    name: 'memory_recall',
    text: expect.stringMatching(
      / source="untrusted" field="topics\.0\.topic" fence="[^"]+">\nHome\n/u,
    ),
  });
});

test('it marks the labels of a fact from elsewhere as text from outside where a topic is opened', async () => {
  const ctx = await setupTest([]);

  const thread = { type: 'threads.thread' as const, id: CONVERSATION_THREAD_ID };

  await ctx.rememberAsYou('Ola lives next door', thread);
  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', thread);

  ctx.reply(ctx.recallTopic('Home'), { text: 'Two facts.' });

  await ctx.post('What do you know about home?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const result = ctx.requests[1]?.messages.at(-1);

  invariant(result?.role === 'result', 'the last message is the result of the recall');

  const marked = [
    ...result.text.matchAll(/ field="(?<field>[^"]+)" fence="[^"]+">\n(?<words>.*)\n/gu),
  ];

  expect({
    marked: marked.map((block) => [block.groups?.['field'], block.groups?.['words']]),
    holdsOwn: result.text.includes('"gist":"ola lives next door"'),
  }).toStrictEqual({
    marked: [
      ['lines.0.gist', 'ola has the spare key'],
      ['lines.0.topic', 'Home'],
    ],
    holdsOwn: true,
  });
});

test('it marks the words of a recalled fact as text from outside for each version that is not from your own words', async () => {
  const ctx = await setupTest([]);

  const thread = { type: 'threads.thread' as const, id: CONVERSATION_THREAD_ID };

  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', thread);

  const [item] = await ctx.readItems();

  invariant(item !== undefined, 'the fact is there');

  await ctx.you.act('memory.edit', {
    itemID: item.itemID,
    version: item.version,
    text: 'Ola has both keys',
    gist: 'both keys',
    topic: 'Keys',
    triggers: [],
  });

  ctx.reply(
    {
      toolUses: [
        { name: 'memory_recall', input: { itemIDs: [item.shortID], includeHistory: true } },
      ],
      stop: 'tool_uses',
    },
    { text: 'Ola has them.' },
  );

  await ctx.post('Who has the keys?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const result = ctx.requests[1]?.messages.at(-1);

  invariant(result?.role === 'result', 'the last message is the result of the recall');

  const marked = [
    ...result.text.matchAll(/ field="(?<field>[^"]+)" fence="[^"]+">\n(?<words>.*)\n/gu),
  ];

  expect({
    marked: marked.map((block) => [block.groups?.['field'], block.groups?.['words']]),
    holdsOwn: result.text.includes('"text":"Ola has both keys"'),
  }).toStrictEqual({
    marked: [
      ['items.0.history.0.text', 'Ola has the spare key'],
      ['items.0.history.0.gist', 'ola has the spare key'],
      ['items.0.history.0.topic', 'Home'],
    ],
    holdsOwn: true,
  });
});

test('it leaves no gist of a forgotten fact in an earlier answer that listed its topic', async () => {
  const ctx = await setupTest([]);

  const thread = { type: 'threads.thread' as const, id: CONVERSATION_THREAD_ID };

  await ctx.rememberAsYou('Ola lives next door', thread);

  const key = await ctx.rememberAsYou('Ola has the spare key', thread);

  ctx.reply(ctx.recallTopic('Home'), { text: 'That is all.' }, { text: 'Forgotten.' });

  await ctx.post('What do you know about home?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  await ctx.forget([{ itemID: key.itemID, version: 1, state: 'active' }]);
  await ctx.post('And now?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const holdsGist = ctx.requests.map((request) =>
    JSON.stringify(request).includes('ola has the spare key'),
  );

  expect({
    listed: ctx.requests[1]?.messages.at(-1),
    holdsGist: holdsGist.slice(1),
  }).toStrictEqual({
    listed: expect.objectContaining({
      name: 'memory_recall',
      text: expect.stringContaining('ola has the spare key'),
    }),
    holdsGist: [true, false],
  });
});

test('it refuses a task a note about the assistant itself, and lets the conversation write one', async () => {
  const ctx = await setupTest([]);

  const thread = { type: 'threads.thread' as const, id: CONVERSATION_THREAD_ID };

  const own = await ctx.remember(CONVERSATION_THREAD_ID, 'Answers too long', 'self', thread);
  const other = await ctx.remember('kettle-task', 'Answers too short', 'self', thread);

  expect([own, other]).toMatchObject([
    { kind: 'done' },
    { kind: 'refused', refusal: { kind: 'own-notes-not-allowed' } },
  ]);
});

test('it lets a task merge two facts and retire the one left over', async () => {
  const ctx = await setupTest([]);

  const thread = { type: 'threads.thread' as const, id: CONVERSATION_THREAD_ID };

  const kept = await ctx.rememberAsYou('Ola has the spare key', thread);
  const extra = await ctx.rememberAsYou('Ola lives next door', thread);

  ctx.reply(
    {
      toolUses: [{ name: 'memory_recall', input: { itemIDs: [kept.shortID, extra.shortID] } }],
      stop: 'tool_uses',
    },
    {
      toolUses: [
        {
          name: 'memory_edit',
          input: {
            itemID: kept.shortID,
            version: 1,
            text: 'Ola next door has the spare key',
            mergedItemIDs: [extra.shortID],
          },
        },
      ],
      stop: 'tool_uses',
    },
    { toolUses: [{ name: 'tool_search', input: { query: 'memory_retire' } }], stop: 'tool_uses' },
    {
      toolUses: [{ name: 'memory_retire', input: { itemID: extra.shortID, version: 1 } }],
      stop: 'tool_uses',
    },
    { text: 'Merged 2 facts.' },
    { text: 'Noted.' },
  );

  const created = await ctx.you.act('tasks.create', {
    name: 'Tidy memory',
    brief: 'Merge the facts that say the same.',
  });

  await waitFor(() => {
    expect(ctx.requests.length).toBeGreaterThanOrEqual(5);
  });

  const items = await ctx.readItems();

  expect({
    created: created.kind,
    items: items.map((item) => [item.text, item.state, item.writtenBy]),
  }).toStrictEqual({
    created: 'done',
    items: [
      ['Ola lives next door', 'retired', 'owner'],
      ['Ola next door has the spare key', 'active', 'assistant'],
    ],
  });
});
