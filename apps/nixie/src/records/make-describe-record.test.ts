import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import type { SubjectID } from '@heynixie/kernel';
import { readRecalled } from '@heynixie/memory/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { buildAssistantMemory } from '../test-utils/build-assistant-memory.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { postTestMessage } from '../test-utils/post-test-message.ts';
import { readTestThread } from '../test-utils/read-test-thread.ts';

// A note that links to a message you sent in the conversation.
async function setupTest() {
  const testHost = await startAssistantTestHost([{ text: 'Noted.' }]);

  const nixie = testHost.nixie;

  const posted = await postTestMessage(nixie.you, { message: 'The hives moved today.' });

  invariant(posted.kind === 'done', `your post ended ${posted.kind}`);

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(1);
  });

  const desk = await readTestThread(nixie.you);

  invariant(desk !== null, 'your post opened a thread');

  const buildReader = (threadID: string) =>
    nixie.host.capability(
      getTestAgent(nixie),
      ['notebook.write', 'notebook.link', 'notebook.read', 'memory.recall'],
      { cause: threadID === 'desk' ? desk.cause : [{ type: 'threads.thread', id: threadID }] },
    );

  const assistant = buildReader('desk');

  const note = await assistant.act('notebook.write', { title: 'Hives', body: 'By the lane.' });

  invariant(note.kind === 'done', `the write ended ${note.kind}`);

  const noteID = note.value.noteID;

  const linked = await assistant.act('notebook.link', {
    fromNoteID: noteID,
    to: { type: 'conversation.message', id: posted.value.messageID },
    type: 'cites',
  });

  invariant(linked.kind === 'done', `the link ended ${linked.kind}`);

  return {
    nixie,

    // The model lists the notes in the conversation, and the note links to that tool use.
    linkToolUse: async () => {
      testHost.scripted.push(
        { toolUses: [{ name: 'notebook_list', input: {} }], stop: 'tool_uses' },
        { text: 'One note.' },
      );

      await postTestMessage(nixie.you, { message: 'What notes are there?' });

      await waitFor(() => {
        expect(testHost.scripted.requests).toHaveLength(3);
      });

      const activity = await nixie.you.act('kernel.activity', { newestFirst: true });

      invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

      const used = activity.value.records.find((record) => record.operation === 'notebook.list');

      invariant(used !== undefined, 'the activity lists the tool use');

      const cited = await assistant.act('notebook.link', {
        fromNoteID: noteID,
        to: { type: 'kernel.action', id: used.id },
        type: 'cites',
      });

      invariant(cited.kind === 'done', `the link ended ${JSON.stringify(cited)}`);
    },

    // What the model reads after it uses the tool on the note.
    readToolResult: async (name: string) => {
      testHost.scripted.push(
        { toolUses: [{ name, input: { noteID } }], stop: 'tool_uses' },
        { text: 'Read it.' },
      );

      await postTestMessage(nixie.you, { message: 'What does the note say?' });

      await waitFor(() => {
        expect(testHost.scripted.requests).toHaveLength(3);
      });

      return JSON.stringify(testHost.scripted.requests[2]?.messages.at(-1));
    },

    // You save a fact, and the note links to it.
    linkMemory: async () => {
      const saved = await buildAssistantMemory(nixie).act('memory.remember', {
        text: 'The greenhouse vent opens at nine.',
        gist: 'greenhouse vent hours',
        topic: 'Garden',
        subject: 'owner',
        sourceIDs: [{ type: 'conversation.message', id: posted.value.messageID }],
      });

      invariant(saved.kind === 'done', `the save ended ${saved.kind}`);

      const about = await assistant.act('notebook.link', {
        fromNoteID: noteID,
        to: { type: 'memory.item', id: saved.value.itemID },
        type: 'cites',
      });

      invariant(about.kind === 'done', `the link ended ${about.kind}`);

      return saved.value.itemID;
    },
    forgetMemory: async (itemID: SubjectID<'memory.item'>) => {
      const forgotten = await nixie.you.act('memory.forget', {
        items: [{ itemID, version: 1, state: 'active' }],
      });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
    },

    // The words that an assistant that may not recall memory shows for what the note links to.
    readTitlesWithoutRecall: async () => {
      const read = await nixie.host
        .capability(getTestAgent(nixie), ['notebook.read'], {
          cause: [{ type: 'threads.thread', id: 'garden-inbox' }],
        })
        .act('notebook.read', { noteID });

      invariant(read.kind === 'done' && read.value.kind === 'note', 'the note opens');

      return read.value.links?.map((link) => link.title);
    },

    // The words your page, or the assistant on a thread, shows for each thing the note links to.
    readTitles: async (threadID: string | null) => {
      const reader = threadID === null ? nixie.you : buildReader(threadID);

      const read = await reader.act('notebook.read', { noteID });

      invariant(read.kind === 'done' && read.value.kind === 'note', 'the note opens');

      return read.value.links?.map((link) => link.title);
    },
  };
}

test('it shows you, and an agent that got a message, its words by the ID that the thread gives it', async () => {
  const testHost = await startAssistantTestHost([{ text: 'The gate is oiled.' }]);

  const nixie = testHost.nixie;

  const opened = await nixie.you.act('conversation.create-thread', {
    message: 'Oil the orchard gate.',
  });

  invariant(opened.kind === 'done', `the thread's opening ended ${opened.kind}`);

  const readThread = async () => {
    const read = await nixie.you.act('conversation.read-thread', {
      threadID: field.id('conversation.thread').parse(opened.value.threadID),
    });

    invariant(read.kind === 'done', `the thread's read ended ${read.kind}`);

    return read.value;
  };

  await waitFor(async () => {
    const read = await readThread();

    expect(read.messages).toHaveLength(2);
  });

  const read = await readThread();

  const inboxID = read.thread.participants[0]?.inboxID;

  invariant(inboxID !== undefined, 'an agent takes part in the thread');

  const saved = await buildAssistantMemory(nixie).act('memory.remember', {
    text: 'The orchard gate was oiled.',
    gist: 'orchard gate oiled',
    topic: 'Garden',
    subject: 'owner',
    sourceIDs: read.messages.map((message) => ({
      type: 'conversation.message',
      id: message.messageID,
    })),
  });

  invariant(saved.kind === 'done', `the save ended ${saved.kind}`);

  const writer = nixie.host.capability(getTestAgent(nixie), ['notebook.write', 'notebook.link'], {
    cause: [{ type: 'threads.thread', id: inboxID }],
  });

  const written = await writer.act('notebook.write', { title: 'Gate', body: 'Oiled.' });

  invariant(written.kind === 'done', `the write ended ${written.kind}`);

  const linked = await writer.act('notebook.link', {
    fromNoteID: written.value.noteID,
    to: { type: 'conversation.message', id: opened.value.messageID },
    type: 'cites',
  });

  const guest = await nixie.you.act('agents.create', { name: 'Wren', tools: [] });

  invariant(guest.kind === 'done', `the agent's creation ended ${guest.kind}`);

  const joined = await nixie.you.act('conversation.add-agent', {
    threadID: field.id('conversation.thread').parse(opened.value.threadID),
    agentID: guest.value.agentID,
  });

  invariant(joined.kind === 'done', `the agent's joining ended ${joined.kind}`);

  const grown = await readThread();

  const guestInboxID = grown.thread.participants.find(
    (participant) => participant.agentID === guest.value.agentID,
  )?.inboxID;

  invariant(guestInboxID !== undefined, 'the second agent takes part in the thread');

  const other = await testHost.openThread('Another matter.');

  const readWords = async (causeID: string | null) => {
    const reader =
      causeID === null
        ? nixie.you
        : nixie.host.capability(getTestAgent(nixie), ['memory.recall', 'notebook.read'], {
            cause: [{ type: 'threads.thread', id: causeID }],
          });

    const note = await reader.act('notebook.read', { noteID: written.value.noteID });
    const recalled = await reader.act('memory.recall', {});

    invariant(note.kind === 'done' && note.value.kind === 'note', 'the note opens');

    return {
      note: note.value.links?.map((link) => link.title),
      memory: readRecalled(recalled).items.flatMap((item) =>
        item.sources.map((source) => source.words),
      ),
    };
  };

  expect({
    linked: linked.kind,
    you: await readWords(null),
    inside: await readWords(inboxID),
    joinedLater: await readWords(guestInboxID),
    outside: await readWords(other.inboxID),
  }).toStrictEqual({
    linked: 'done',
    you: {
      note: [expect.stringMatching(/^you, .+: "Oil the orchard gate\."$/u)],
      memory: [
        expect.stringMatching(/^you, .+: "Oil the orchard gate\."$/u),
        expect.stringMatching(/^nixie, .+: "The gate is oiled\."$/u),
      ],
    },
    inside: {
      note: [expect.stringMatching(/^your human, .+: "Oil the orchard gate\."$/u)],
      memory: [
        expect.stringMatching(/^your human, .+: "Oil the orchard gate\."$/u),
        expect.stringMatching(/^you, .+: "The gate is oiled\."$/u),
      ],
    },
    joinedLater: { note: [null], memory: [null, null] },
    outside: { note: [null], memory: [null, null] },
  });
});

test.each([
  ['you', null, 'you'],
  ['the conversation', 'desk', 'your human'],
] as const)('it shows %s who wrote a message, when, and its words', async (_, threadID, writer) => {
  const ctx = await setupTest();
  const titles = await ctx.readTitles(threadID);

  expect(titles).toStrictEqual([
    expect.stringMatching(new RegExp(`^${writer}, .+: "The hives moved today\\."$`, 'u')),
  ]);
});

test.each([
  ['notebook_read', 'links.0.title'],
  ['notebook_walk', 'records.1.title'],
])('it marks the words of a linked record as text from outside in %s', async (name, path) => {
  const ctx = await setupTest();
  const result = await ctx.readToolResult(name);

  expect(result).toMatch(
    new RegExp(
      String.raw`<tool-result source=\\"untrusted\\" field=\\"${path}\\"[^>]*>\\nyour human, [^<]*The hives moved today`,
      'u',
    ),
  );
});

test('it gives another thread no words of a message in the conversation', async () => {
  const ctx = await setupTest();
  const titles = await ctx.readTitles('pruning');

  expect(titles).toStrictEqual([null]);
});

test.each([
  ['names the tool of a tool use to you', null, 'a notebook_list result'],
  ['names the tool to the conversation', 'desk', 'a notebook_list result'],
  ['gives another thread no words of a tool use in the conversation', 'pruning', null],
] as const)('it %s', async (_, threadID, title) => {
  const ctx = await setupTest();

  await ctx.linkToolUse();

  const titles = await ctx.readTitles(threadID);

  expect(titles).toContain(title);
});

test.each([
  ['you', null],
  ['the conversation', 'desk'],
  ['another thread', 'pruning'],
] as const)('it shows %s the gist of a memory that a note links to', async (_, threadID) => {
  const ctx = await setupTest();

  await ctx.linkMemory();

  const titles = await ctx.readTitles(threadID);

  expect(titles).toContain('greenhouse vent hours');
});

test('it gives a memory no words once it is forgotten', async () => {
  const ctx = await setupTest();
  const itemID = await ctx.linkMemory();
  const before = await ctx.readTitles(null);

  await ctx.forgetMemory(itemID);

  const after = await ctx.readTitles(null);

  expect(before).toContain('greenhouse vent hours');
  expect(after).not.toContain('greenhouse vent hours');
});

test('it gives a memory no words for a caller that may not recall it', async () => {
  const ctx = await setupTest();

  await ctx.linkMemory();

  const titles = await ctx.readTitlesWithoutRecall();

  expect(titles).not.toContain('greenhouse vent hours');
});

test('it gives the gist of linked memory to an agent with memory off that may recall it', async () => {
  const ctx = await setupTest();

  await ctx.linkMemory();

  const listed = await ctx.nixie.you.act('agents.list', {});

  invariant(listed.kind === 'done', 'the agents were listed');

  const original = listed.value.agents.find(
    (agent) => agent.agentID === listed.value.defaultAgentID,
  );

  invariant(original !== undefined, 'the original agent is registered');

  const edited = await ctx.nixie.you.act('agents.edit', {
    agentID: original.agentID,
    tools: ['notebook_walk', 'memory_recall'],
    memory: false,
  });

  invariant(edited.kind === 'done', 'the agent now has both tools without memory');

  const result = await ctx.readToolResult('notebook_walk');

  expect(result).toContain('greenhouse vent hours');
});
