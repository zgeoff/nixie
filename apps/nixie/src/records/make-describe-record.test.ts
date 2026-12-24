import { expect, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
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
      ['notebook.write', 'notebook.link', 'notebook.read'],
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
    // The words your page, or the assistant on a thread, shows for the message.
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

test('it gives a task no words of a message in the conversation', async () => {
  const ctx = await setupTest();
  const titles = await ctx.readTitles('task-9');

  expect(titles).toStrictEqual([null]);
});
