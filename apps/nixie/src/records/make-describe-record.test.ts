import { expect, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { SubjectID } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';

// A note that links to a message you sent in the conversation.
async function setupTest() {
  const testHost = await startAssistantTestHost([{ text: 'Noted.' }]);

  const nixie = testHost.nixie;

  const posted = await nixie.you.act('conversation.post', { text: 'The hives moved today.' });

  invariant(posted.kind === 'done', `your post ended ${posted.kind}`);

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(1);
  });

  const buildReader = (threadID: string) =>
    nixie.host.capability(
      nixie.actors.assistant,
      ['notebook.write', 'notebook.link', 'notebook.read', 'memory.recall'],
      { cause: [{ type: 'threads.thread', id: threadID }] },
    );

  const assistant = buildReader(CONVERSATION_THREAD_ID);

  const note = await assistant.act('notebook.write', { title: 'Hives', body: 'By the lane.' });

  invariant(note.kind === 'done', `the write ended ${note.kind}`);

  const noteID = note.value.noteID;

  const linked = await assistant.act('notebook.link', {
    fromNoteID: noteID,
    to: { type: 'threads.message', id: posted.value.messageID },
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

      await nixie.you.act('conversation.post', { text: 'What notes are there?' });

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

      await nixie.you.act('conversation.post', { text: 'What does the note say?' });

      await waitFor(() => {
        expect(testHost.scripted.requests).toHaveLength(3);
      });

      return JSON.stringify(testHost.scripted.requests[2]?.messages.at(-1));
    },

    // You save a fact, and the note links to it.
    linkMemory: async () => {
      const saved = await nixie.you.act('memory.remember', {
        text: 'The greenhouse vent opens at nine.',
        gist: 'greenhouse vent hours',
        topic: 'Garden',
        subject: 'owner',
        sourceIDs: [{ type: 'threads.message', id: posted.value.messageID }],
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

    // The words that an assistant with no memory shows for what the note links to.
    readTitlesWithoutMemory: async () => {
      const read = await nixie.host
        .capability(nixie.actors.assistant, ['notebook.read'], {
          cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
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

test.each([
  ['you', null, 'you'],
  ['the conversation', CONVERSATION_THREAD_ID, 'your human'],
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
])('it marks the words of a linked record as text from outside in %s', async (name, field) => {
  const ctx = await setupTest();
  const result = await ctx.readToolResult(name);

  expect(result).toMatch(
    new RegExp(
      String.raw`<tool-result source=\\"untrusted\\" field=\\"${field}\\"[^>]*>\\nyour human, [^<]*The hives moved today`,
      'u',
    ),
  );
});

test('it gives a task no words of a message in the conversation', async () => {
  const ctx = await setupTest();
  const titles = await ctx.readTitles('task-9');

  expect(titles).toStrictEqual([null]);
});

test.each([
  ['names the tool of a tool use to you', null, 'a notebook_list result'],
  ['names the tool to the conversation', CONVERSATION_THREAD_ID, 'a notebook_list result'],
  ['gives a task no words of a tool use in the conversation', 'task-9', null],
] as const)('it %s', async (_, threadID, title) => {
  const ctx = await setupTest();

  await ctx.linkToolUse();

  const titles = await ctx.readTitles(threadID);

  expect(titles).toContain(title);
});

test.each([
  ['you', null],
  ['the conversation', CONVERSATION_THREAD_ID],
  ['a task', 'task-9'],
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

  const titles = await ctx.readTitlesWithoutMemory();

  expect(titles).not.toContain('greenhouse vent hours');
});

test('it withholds the gist of linked memory from an agent walking a note with shared memory off', async () => {
  const ctx = await setupTest();

  await ctx.linkMemory();

  const listed = await ctx.nixie.you.act('agents.list', {});

  invariant(listed.kind === 'done', 'the agents were listed');

  const original = listed.value.agents.find((agent) => agent.isOriginal);

  invariant(original !== undefined, 'the original agent is registered');

  const edited = await ctx.nixie.you.act('agents.edit', {
    agentID: original.agentID,
    tools: ['notebook_walk'],
    memory: false,
  });

  invariant(edited.kind === 'done', 'the agent now has notebook walk without shared memory');

  const result = await ctx.readToolResult('notebook_walk');

  expect({
    hasNote: result.includes('Hives'),
    hasMemoryGist: result.includes('greenhouse vent hours'),
  }).toStrictEqual({ hasNote: true, hasMemoryGist: false });
});
