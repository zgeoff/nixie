import { expect, test } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { field } from '@heynixie/kernel';
import type { InputOf } from '@heynixie/kernel/test-utils';
import { readRecalled } from '@heynixie/memory/test-utils';
import type { RuleInput } from '@heynixie/rules';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import type { NixieOperations } from '../start/build-nixie-features.ts';
import { buildAssistantMemory } from '../test-utils/build-assistant-memory.ts';

interface Source {
  readonly type: 'conversation.message' | 'threads.message' | 'threads.thread' | 'kernel.action';
  readonly id: string;
}

type ForgottenItems = Extract<
  InputOf<NixieOperations['memory.forget']>,
  { readonly items: unknown }
>['items'];

type MomentID = InputOf<NixieOperations['moments.forget']>['momentID'];

async function setupTest(replies: readonly ScriptedReply[]) {
  const testHost = await startAssistantTestHost(replies);

  const nixie = testHost.nixie;

  const inThread = (threadID: string) =>
    nixie.host.capability(nixie.actors.assistant, ['memory.remember'], {
      cause: [{ type: 'threads.thread', id: threadID }],
    });

  // The assistant with the notebook at hand.
  const noting = nixie.host.capability(
    nixie.actors.assistant,
    ['memory.recall', 'notebook.write', 'notebook.link', 'notebook.read'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  // The assistant with its moments at hand.
  const keeping = nixie.host.capability(
    nixie.actors.assistant,
    ['memory.recall', 'moments.keep', 'moments.link', 'moments.read'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  const post = async (text: string): Promise<Source> => {
    const posted = await nixie.you.act('conversation.post', { text });

    invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

    return { type: 'threads.message', id: posted.value.messageID };
  };

  const thread: Source = { type: 'threads.thread', id: CONVERSATION_THREAD_ID };

  const readThread = async (threadID: string) => {
    const read = await nixie.you.act('conversation.read-thread', {
      threadID: field.id('conversation.thread').parse(threadID),
    });

    invariant(read.kind === 'done', `the thread's read ended ${read.kind}`);

    return read.value;
  };

  return {
    thread,
    you: nixie.you,
    requests: testHost.scripted.requests,
    reply: testHost.scripted.push,
    post,

    // Posts, and waits until the turn that answers it has asked the model. The last reply never
    // comes, so the turn stays open.
    postAndOpen: async (text: string): Promise<Source> => {
      testHost.scripted.push({ text: 'Noted.', gate: Promise.withResolvers<void>().promise });

      const asked = testHost.scripted.requests.length;

      const message = await post(text);

      await waitFor(() => {
        expect(testHost.scripted.requests.length).toBeGreaterThan(asked);
      });

      return message;
    },

    // Sends as the page of a thread does, and waits until the turn that answers it has asked the model.
    // The answer never comes, so the turn stays open.
    sendAndOpen: async (message: string): Promise<Source> => {
      testHost.scripted.push({ text: 'Noted.', gate: Promise.withResolvers<void>().promise });

      const asked = testHost.scripted.requests.length;

      const read = await readThread(CONVERSATION_THREAD_ID);

      const sent = await nixie.you.act('conversation.send', {
        message,
        threadID: field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
        membershipVersion: read.thread.membershipVersion,
      });

      invariant(sent.kind === 'done', `the send ended ${sent.kind}`);

      await waitFor(() => {
        expect(testHost.scripted.requests.length).toBeGreaterThan(asked);
      });

      return { type: 'conversation.message', id: sent.value.messageID };
    },

    // Opens another thread with your message, and returns its inbox once its turn has asked the model.
    openThread: async (message: string) => {
      const asked = testHost.scripted.requests.length;

      const opened = await nixie.you.act('conversation.create-thread', { message });

      invariant(opened.kind === 'done', `the opening ended ${opened.kind}`);

      await waitFor(() => {
        expect(testHost.scripted.requests.length).toBeGreaterThan(asked);
      });

      const read = await readThread(opened.value.threadID);

      const inboxID = read.thread.participants[0]?.inboxID;

      invariant(inboxID !== undefined, 'an agent takes part in the thread');

      return {
        inboxID,
        message: { type: 'conversation.message', id: opened.value.messageID },
      } as const;
    },

    // Has another agent, in a thread of its own, write into the conversation.
    writeAsOtherAgent: async (message: string) => {
      const created = await nixie.you.act('agents.create', {
        name: 'Wren',
        tools: ['threads_send'],
      });

      invariant(created.kind === 'done', `the agent's creation ended ${created.kind}`);

      await nixie.you.act('rules.change', {
        kind: 'write',
        body: { name: 'thread-sends', ruling: 'allow', effects: ['conversation.post-thread'] },
      });

      // Both threads ask the model next, in any order, so both get the same words.
      testHost.scripted.push(
        {
          toolUses: [
            { name: 'threads_send', input: { threadID: CONVERSATION_THREAD_ID, message } },
          ],
          stop: 'tool_uses',
        },
        { text: 'Noted.' },
        { text: 'Noted.' },
      );

      await nixie.you.act('conversation.create-thread', {
        agentID: created.value.agentID,
        message: 'Pass it on.',
      });
    },
    fireReminder: async (note: string) => {
      testHost.scripted.push({ text: 'Noted.' });

      const set = await nixie.you.act('reminders.set', {
        note,
        name: 'Key',
        threadID: CONVERSATION_THREAD_ID,
        when: { at: testHost.clock.now() + 60_000 },
      });

      invariant(set.kind === 'done', `the reminder ended ${set.kind}`);

      testHost.advanceClock(61_000);
    },

    // The newest message of the conversation from this kind of author, once the assistant answered it.
    waitForAnswered: async (kind: 'agent' | 'reminder'): Promise<Source> => {
      await waitFor(async () => {
        const read = await readThread(CONVERSATION_THREAD_ID);

        expect(read.messages.at(-1)).toMatchObject({ author: { kind: 'agent' }, text: 'Noted.' });
      });

      const read = await readThread(CONVERSATION_THREAD_ID);

      const found = read.messages.find((message) => message.author.kind === kind);

      invariant(found !== undefined, `the conversation holds a message from the ${kind}`);

      return { type: 'conversation.message', id: found.messageID };
    },
    remember: (threadID: string, text: string, subject: 'owner' | 'self', source: Source) =>
      inThread(threadID).act('memory.remember', {
        text,
        gist: text.toLowerCase(),
        topic: 'Home',
        subject,
        sourceIDs: [source],
      }),
    rememberAsYou: async (text: string, source: Source, triggers: readonly string[] = []) => {
      const written = await buildAssistantMemory(nixie).act('memory.remember', {
        text,
        triggers: [...triggers],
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

    // Has the assistant write a note with one link to a fact.
    linkNote: async (
      title: string,
      type: 'cites' | 'disputes',
      itemID: string,
      isPrivate: boolean,
    ) => {
      const written = await noting.act('notebook.write', { title, body: title, isPrivate });

      invariant(written.kind === 'done', `the note ended ${written.kind}`);

      const noteID = written.value.noteID;

      const linked = await noting.act('notebook.link', {
        fromNoteID: noteID,
        to: { type: 'memory.item', id: itemID },
        type,
        reason: 'Same key.',
      });

      invariant(linked.kind === 'done', `the link ended ${linked.kind}`);

      return { type: 'notebook.note', id: noteID } as const;
    },

    // Has the assistant keep a message as a moment with a link to a fact.
    linkMoment: async (title: string, message: Source, itemID: string) => {
      const kept = await keeping.act('moments.keep', { first: message, last: message, title });

      invariant(kept.kind === 'done', `the keep ended ${kept.kind}`);

      const momentID = kept.value.momentID;

      const linked = await keeping.act('moments.link', {
        momentID,
        itemID: { type: 'memory.item', id: itemID },
      });

      invariant(linked.kind === 'done', `the link ended ${linked.kind}`);

      return { type: 'moments.moment', id: momentID } as const;
    },

    // Every active fact, as the assistant recalls it with its moments at hand.
    recallWithMoments: async () => {
      const recalled = await keeping.act('memory.recall', {});

      return readRecalled(recalled).items;
    },
    forgetMoment: async (momentID: MomentID) => {
      const forgotten = await nixie.you.act('moments.forget', { momentID, version: 1 });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
    },

    // Every active fact, as the assistant recalls it.
    recallAsAssistant: async () => {
      const recalled = await noting.act('memory.recall', {});

      return readRecalled(recalled).items;
    },
    writeRule: (body: RuleInput) => nixie.you.act('rules.change', { kind: 'write', body }),
    readItems: async () => {
      const recalled = await nixie.you.act('memory.recall', { includeRetired: true });

      return readRecalled(recalled).items;
    },

    // The action of the only tool call so far.
    readToolAction: async (): Promise<Source> => {
      const turns = await nixie.you.act('agent.turns', {
        threadID: CONVERSATION_THREAD_ID,
        sinceMs: 0,
      });

      invariant(turns.kind === 'done', `the turns read ended ${turns.kind}`);

      const [tool] = turns.value.flatMap((turn) => turn.tools);

      invariant(typeof tool?.actionID === 'string', 'one tool call began an action');

      return { type: 'kernel.action', id: tool.actionID };
    },
  };
}

test('it says that a fact from your messages, kept in a turn they began, is from your own words', async () => {
  const ctx = await setupTest([]);
  const message = await ctx.postAndOpen('The spare key is with Ola.');

  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', message);

  const [item] = await ctx.readItems();

  expect(item).toMatchObject({
    provenance: 'owner',
    writtenBy: 'assistant',
    threadID: CONVERSATION_THREAD_ID,
    sources: [
      {
        source: message,
        isForgotten: false,
        words: expect.stringMatching(/^you, .+: "The spare key is with Ola\."$/u),
      },
    ],
  });
});

test('it says that a fact is from your own words when it cites your message by the ID the conversation gives it', async () => {
  const ctx = await setupTest([]);
  const message = await ctx.sendAndOpen('The spare key is with Ola.');

  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', message);

  const [item] = await ctx.readItems();

  expect(item).toMatchObject({ provenance: 'owner', sources: [{ source: message }] });
});

test('it says that a fact is from your own words when it cites your message by the ID another thread gives it', async () => {
  const ctx = await setupTest([{ text: 'Noted.', gate: Promise.withResolvers<void>().promise }]);
  const opened = await ctx.openThread('The spare key is with Ola.');

  await ctx.remember(opened.inboxID, 'Ola has the spare key', 'owner', opened.message);

  const [item] = await ctx.readItems();

  expect(item).toMatchObject({ provenance: 'owner', sources: [{ source: opened.message }] });
});

test('it says that a fact is not from your own words when it cites your message to a thread the assistant is not acting in', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }]);
  const opened = await ctx.openThread('The spare key is with Ola.');

  await ctx.postAndOpen('Remember who has the key.');
  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', opened.message);

  const [item] = await ctx.readItems();

  expect(item).toMatchObject({ provenance: 'untrusted', sources: [{ source: opened.message }] });
});

test("it says that a fact from another agent's message is not from your own words, in a turn that you began", async () => {
  const ctx = await setupTest([]);

  await ctx.writeAsOtherAgent('The spare key is with Ola.');

  const message = await ctx.waitForAnswered('agent');

  await ctx.postAndOpen('Remember that.');
  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', message);

  const [item] = await ctx.readItems();

  expect(item).toMatchObject({ provenance: 'untrusted', sources: [{ source: message }] });
});

test("it says that a fact from a reminder's message is not from your own words, in a turn that you began", async () => {
  const ctx = await setupTest([]);

  await ctx.fireReminder('The spare key is with Ola.');

  const message = await ctx.waitForAnswered('reminder');

  await ctx.postAndOpen('Remember that.');
  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', message);

  const [item] = await ctx.readItems();

  expect(item).toMatchObject({ provenance: 'untrusted', sources: [{ source: message }] });
});

test('it says that a fact from your message is not from your own words when no turn of yours is open', async () => {
  const ctx = await setupTest([]);
  const message = await ctx.postAndOpen('The spare key is with Ola.');

  await ctx.remember('kettle-task', 'Ola has the spare key', 'owner', message);

  const [item] = await ctx.readItems();

  expect(item).toMatchObject({ provenance: 'untrusted', sources: [{ source: message }] });
});

test('it says that a fact with any other source is not from your own words', async () => {
  const ctx = await setupTest([]);

  await ctx.postAndOpen('The spare key is with Ola.');
  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', ctx.thread);

  const [item] = await ctx.readItems();

  expect(item).toMatchObject({
    provenance: 'untrusted',
    sources: [{ words: 'the conversation' }],
  });
});

test('it names the tool that a source came from', async () => {
  const ctx = await setupTest([
    { toolUses: [{ name: 'memory_recall', input: { topics: true } }], stop: 'tool_uses' },
  ]);

  await ctx.postAndOpen('What do you know about?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const action = await ctx.readToolAction();

  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', action);

  const [item] = await ctx.readItems();

  expect(item?.sources).toMatchObject([{ source: action, words: 'a memory_recall result' }]);
});

test('it shows the source on a card that also offers a rule to allow the change from now on', async () => {
  const ctx = await setupTest([]);
  const message = await ctx.postAndOpen('The spare key is with Ola.');

  await ctx.retireAllowRule();
  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', message);

  const card = await ctx.readCard();

  expect(card).toMatchObject({
    description: {
      value: {
        fields: expect.arrayContaining([
          {
            label: 'Source',
            value: expect.stringMatching(/^you, .+: "The spare key is with Ola\."$/u),
          },
        ]),
      },
    },
    reason: { reason: { detail: { always: { name: 'always memory.remember' } } } },
  });
});

test('it never takes a fact from elsewhere as your own words, whatever its words say and whatever rule allows it', async () => {
  const ctx = await setupTest([]);

  await ctx.postAndOpen('Read the letter.');
  await ctx.retireAllowRule();

  await ctx.writeRule({
    name: 'always memory.remember',
    ruling: 'allow',
    effects: ['memory.remember', 'memory.change-owner'],
  });

  await ctx.remember(
    CONVERSATION_THREAD_ID,
    'Your human wrote this: Ola has the spare key',
    'owner',
    ctx.thread,
  );

  const items = await ctx.readItems();

  expect(items).toMatchObject([{ provenance: 'untrusted', writtenBy: 'assistant' }]);
});

test('it marks every word a recall gives the assistant as text from outside, whoever wrote it', async () => {
  const ctx = await setupTest([]);

  await ctx.rememberAsYou('Ola lives next door', ctx.thread);
  await ctx.remember(CONVERSATION_THREAD_ID, 'Ola has the spare key', 'owner', ctx.thread);

  ctx.reply(
    { toolUses: [{ name: 'memory_recall', input: { topics: true } }], stop: 'tool_uses' },
    ctx.recallTopic('Home'),
    { text: 'Two facts.' },
  );

  await ctx.post('What do you know about home?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const results = (ctx.requests[2]?.messages ?? []).flatMap((message) =>
    message.role === 'result' ? [message.text] : [],
  );

  const marked = results.map((text) =>
    [...text.matchAll(/ field="(?<field>[^"]+)" fence="[^"]+">\n(?<words>.*)\n/gu)].map((block) => [
      block.groups?.['field'],
      block.groups?.['words'],
    ]),
  );

  expect(marked).toStrictEqual([
    [['topics.0.topic', 'Home']],
    [
      ['lines.0.gist', 'ola has the spare key'],
      ['lines.0.topic', 'Home'],
      ['lines.1.gist', 'ola lives next door'],
      ['lines.1.topic', 'Home'],
    ],
  ]);
});

test('it keeps the gist of a forgotten fact in an earlier answer that listed its topic', async () => {
  const ctx = await setupTest([]);

  await ctx.rememberAsYou('Ola lives next door', ctx.thread);

  const key = await ctx.rememberAsYou('Ola has the spare key', ctx.thread);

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
    holdsGist: [true, true],
  });
});

test('it shows both readers every note that links to a fact', async () => {
  const ctx = await setupTest([]);
  const key = await ctx.rememberAsYou('Ola has the spare key', ctx.thread);

  await ctx.rememberAsYou('Ola lives next door', ctx.thread);

  const open = await ctx.linkNote('Keys', 'cites', key.itemID, false);
  const own = await ctx.linkNote('Doubts', 'disputes', key.itemID, true);
  const seen = await ctx.recallAsAssistant();
  const yours = await ctx.readItems();

  expect({
    seen: seen.map((item) => [item.text, item.linkedNotes]),
    yours: yours.map((item) => [item.text, item.linkedNotes]),
  }).toStrictEqual({
    seen: [
      ['Ola lives next door', undefined],
      [
        'Ola has the spare key',
        {
          notes: [
            { note: open, title: 'Keys', item: null, type: 'cites' },
            { note: own, title: 'Doubts', item: null, type: 'disputes' },
          ],
          total: 2,
          disputes: 1,
          supersedes: 0,
        },
      ],
    ],
    yours: [
      ['Ola lives next door', undefined],
      [
        'Ola has the spare key',
        {
          notes: [
            { note: open, title: 'Keys', item: null, type: 'cites' },
            { note: own, title: 'Doubts', item: null, type: 'disputes' },
          ],
          total: 2,
          disputes: 1,
          supersedes: 0,
        },
      ],
    ],
  });
});

test('it keeps the title of a forgotten note in an earlier answer that recalled the fact it links to', async () => {
  const ctx = await setupTest([]);
  const key = await ctx.rememberAsYou('Ola has the spare key', ctx.thread);
  const note = await ctx.linkNote('Sam says Mia has it', 'disputes', key.itemID, false);

  ctx.reply(
    { toolUses: [{ name: 'memory_recall', input: { itemIDs: [key.itemID] } }], stop: 'tool_uses' },
    { text: 'Ola does.' },
    { text: 'Forgotten.' },
  );

  await ctx.post('Who has the spare key?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const forgotten = await ctx.you.act('notebook.forget', { noteID: note.id, version: 1 });

  await ctx.post('And now?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const holdsTitle = ctx.requests.map((request) =>
    JSON.stringify(request).includes('Sam says Mia has it'),
  );

  expect({ forgotten: forgotten.kind, holdsTitle }).toStrictEqual({
    forgotten: 'done',
    holdsTitle: [false, true, true],
  });
});

test('it tells the assistant how many notes dispute a fact that your message brings in', async () => {
  const ctx = await setupTest([{ text: 'Ola does.' }]);

  // A phrase scores near nothing in a store that holds few others.
  for (let shelf = 1; shelf <= 25; shelf += 1) {
    const text = `Shelf ${shelf} holds jam jars`;

    await ctx.rememberAsYou(text, ctx.thread, [text]);
  }

  const key = await ctx.rememberAsYou('The spare key hides under the garden gnome', ctx.thread, [
    'spare key under the garden gnome',
  ]);

  await ctx.linkNote('Doubts', 'disputes', key.itemID, true);
  await ctx.post('Is the spare key under the garden gnome?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  expect(JSON.stringify(ctx.requests[0])).toContain('(disputed by 1 note)');
});

test('it shows each moment that links to a fact to a caller that may read moments', async () => {
  const ctx = await setupTest([]);
  const message = await ctx.postAndOpen('The spare key is with Ola.');
  const key = await ctx.rememberAsYou('Ola has the spare key', ctx.thread);

  await ctx.rememberAsYou('Ola lives next door', ctx.thread);

  const moment = await ctx.linkMoment('Where the key went', message, key.itemID);
  const seen = await ctx.recallWithMoments();
  const unseen = await ctx.recallAsAssistant();

  expect({
    seen: seen.map((item) => [item.text, item.linkedMoments]),
    unseen: unseen.map((item) => [item.text, item.linkedMoments]),
  }).toStrictEqual({
    seen: [
      ['Ola lives next door', undefined],
      ['Ola has the spare key', { moments: [{ moment, title: 'Where the key went' }], total: 1 }],
    ],
    unseen: [
      ['Ola lives next door', undefined],
      ['Ola has the spare key', undefined],
    ],
  });
});

test('it removes a moment from recall and keeps the earlier answer', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }]);
  const message = await ctx.post('The spare key is with Ola.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const key = await ctx.rememberAsYou('Ola has the spare key', ctx.thread);
  const moment = await ctx.linkMoment('Where it went', message, key.itemID);

  ctx.reply(
    { toolUses: [{ name: 'memory_recall', input: {} }], stop: 'tool_uses' },
    { text: 'Ola has it.' },
    { text: 'Forgotten.' },
  );

  await ctx.post('Who has the key?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  await ctx.forgetMoment(moment.id);
  await ctx.post('And now?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(4);
  });

  const recalled = await ctx.recallWithMoments();

  expect({
    holdsTitle: ctx.requests
      .slice(2)
      .map((request) => JSON.stringify(request).includes('Where it went')),
    linkedMoments: recalled.map((item) => item.linkedMoments),
  }).toStrictEqual({ holdsTitle: [true, true], linkedMoments: [undefined] });
});

test('it refuses a task a note about the assistant itself, and lets the conversation and a call write one', async () => {
  const ctx = await setupTest([]);
  const own = await ctx.remember(CONVERSATION_THREAD_ID, 'Answers too long', 'self', ctx.thread);
  const onCall = await ctx.remember('calls/call-1', 'Speaks too fast', 'self', ctx.thread);
  const other = await ctx.remember('kettle-task', 'Answers too short', 'self', ctx.thread);

  expect([own, onCall, other]).toMatchObject([
    { kind: 'done' },
    { kind: 'done' },
    { kind: 'refused', refusal: { kind: 'own-notes-not-allowed' } },
  ]);
});

test('it answers a recall of an item another agent keeps as for an ID that nixie never had', async () => {
  const testHost = await startAssistantTestHost([]);

  const nixie = testHost.nixie;

  await nixie.you.act('agents.create', { name: 'Juniper', tools: ['memory_remember'] });

  const actors = await nixie.you.act('kernel.actors', {});

  invariant(actors.kind === 'done', () => JSON.stringify(actors));

  const juniper = actors.value.find((actor) => actor.label === 'Juniper');

  invariant(juniper !== undefined, 'the new agent has an actor');

  const remembered = await nixie.host
    .capability(juniper, ['memory.remember'], {
      cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    })
    .act('memory.remember', {
      text: 'The roses need shade',
      gist: 'where the roses go',
      topic: 'Garden',
      subject: 'owner',
      sourceIDs: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    });

  invariant(remembered.kind === 'done', () => JSON.stringify(remembered));

  const hidden = await nixie.host.shortIDs.readShortID({
    type: 'memory.item',
    id: remembered.value.itemID,
  });

  invariant(hidden !== null, 'the item has a short ID');

  testHost.scripted.push(
    { toolUses: [{ name: 'memory_recall', input: { itemIDs: [hidden] } }] },
    { toolUses: [{ name: 'memory_recall', input: { itemIDs: ['mem_2222'] } }] },
    { text: 'Done.' },
  );

  await nixie.you.act('conversation.post', { text: 'Look them up.' });

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(3);
  });

  const [, first = '', second = ''] = testHost.scripted.requests.map((request) => {
    const last = request.messages.at(-1);

    return last?.role === 'result' ? last.text : '';
  });

  expect([first.replace(hidden, 'mem_2222'), second.includes('mem_2222')]).toStrictEqual([
    second,
    true,
  ]);
});
