import { expect, test } from 'bun:test';
import { toThreadRef } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';

interface NoteInput {
  readonly title: string;
  readonly body: string;
  readonly isPrivate?: boolean;
}

async function setupTest(replies: readonly ScriptedReply[] = []) {
  const testHost = await startAssistantTestHost(replies);

  const nixie = testHost.nixie;

  const assistant = nixie.host.capability(
    nixie.actors.assistant,
    ['notebook.write', 'notebook.edit', 'notebook.read', 'notebook.list', 'notebook.find'],
    { cause: [toThreadRef(CONVERSATION_THREAD_ID)] },
  );

  return {
    requests: testHost.scripted.requests,
    reply: testHost.scripted.push,
    you: nixie.you,
    assistant,
    writeAsAssistant: async (input: NoteInput) => {
      const written = await assistant.act('notebook.write', input);

      invariant(written.kind === 'done', `the assistant's write ended ${written.kind}`);

      return written.value;
    },
    writeAsYou: async (input: NoteInput) => {
      const written = await nixie.you.act('notebook.write', input);

      invariant(written.kind === 'done', `your write ended ${written.kind}`);

      return written.value;
    },
    post: async (text: string) => {
      const posted = await nixie.you.act('conversation.post', { text });

      invariant(posted.kind === 'done', `your post ended ${posted.kind}`);
    },
    readTranscriptText: async () => {
      const read = await nixie.you.act('agent.transcript', { threadID: CONVERSATION_THREAD_ID });

      invariant(read.kind === 'done', `the transcript read ended ${read.kind}`);

      return JSON.stringify(read.value);
    },
  };
}

test('it lets the assistant read a private note it wrote', async () => {
  const ctx = await setupTest();

  const written = await ctx.writeAsAssistant({
    title: 'Gift ideas',
    body: 'A kite for the spring fair.',
    isPrivate: true,
  });

  const read = await ctx.assistant.act('notebook.read', { noteID: written.noteID });

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'found',
      note: expect.objectContaining({
        title: 'Gift ideas',
        body: 'A kite for the spring fair.',
        isPrivate: true,
      }),
    },
    sources: [{ type: 'notebook.note', id: written.noteID }],
    isPrivate: true,
  });
});

test('it lets the assistant list, find and edit a private note it wrote', async () => {
  const ctx = await setupTest();

  const written = await ctx.writeAsAssistant({
    title: 'Gift ideas',
    body: 'A kite for the spring fair.',
    isPrivate: true,
  });

  const reached = {
    listed: await ctx.assistant.act('notebook.list', {}),
    found: await ctx.assistant.act('notebook.find', { text: 'kite' }),
    edited: await ctx.assistant.act('notebook.edit', {
      noteID: written.noteID,
      body: 'A kite and a reel.',
    }),
  };

  expect(reached).toStrictEqual({
    listed: expect.objectContaining({
      kind: 'done',
      value: [expect.objectContaining({ noteID: written.noteID, title: 'Gift ideas' })],
    }),
    found: expect.objectContaining({
      kind: 'done',
      value: [expect.objectContaining({ noteID: written.noteID, title: 'Gift ideas' })],
    }),
    edited: expect.objectContaining({
      kind: 'done',
      value: { kind: 'edited', noteID: written.noteID, version: 2 },
    }),
  });
});

test('it keeps a note the assistant marks private readable to the assistant', async () => {
  const ctx = await setupTest();

  const written = await ctx.writeAsAssistant({
    title: 'Shed',
    body: 'The spare key is in the pot.',
  });

  await ctx.assistant.act('notebook.edit', { noteID: written.noteID, isPrivate: true });

  const read = await ctx.assistant.act('notebook.read', { noteID: written.noteID });

  expect(read).toStrictEqual(
    expect.objectContaining({
      kind: 'done',
      value: {
        kind: 'found',
        note: expect.objectContaining({ body: 'The spare key is in the pot.', isPrivate: true }),
      },
    }),
  );
});

test("it leaves the assistant's private note out of the owner's ordinary list and find", async () => {
  const ctx = await setupTest();
  const open = await ctx.writeAsAssistant({ title: 'Shopping', body: 'Oats and a kite string.' });

  await ctx.writeAsAssistant({ title: 'Gift ideas', body: 'A kite.', isPrivate: true });

  const yours = {
    listed: await ctx.you.act('notebook.list', {}),
    found: await ctx.you.act('notebook.find', { text: 'kite' }),
  };

  expect(yours).toStrictEqual({
    listed: expect.objectContaining({
      kind: 'done',
      value: [expect.objectContaining({ noteID: open.noteID })],
    }),
    found: expect.objectContaining({
      kind: 'done',
      value: [expect.objectContaining({ noteID: open.noteID })],
    }),
  });
});

test('it keeps the content of formerly private versions from the owner after the note stops being private', async () => {
  const ctx = await setupTest();

  const written = await ctx.writeAsAssistant({
    title: 'Hazel orbit',
    body: 'Hazel orbit draft.',
    isPrivate: true,
  });

  await ctx.assistant.act('notebook.edit', {
    noteID: written.noteID,
    title: 'Reading list',
    body: 'Two novels.',
    isPrivate: false,
  });

  const yours = {
    versions: await ctx.you.act('notebook.versions', { noteID: written.noteID }),
    found: await ctx.you.act('notebook.find', { text: 'hazel' }),
    current: await ctx.you.act('notebook.find', { text: 'novels' }),
  };

  expect(yours).toStrictEqual({
    versions: expect.objectContaining({
      kind: 'done',
      value: {
        kind: 'found',
        versions: [
          { version: 1, atMs: expect.any(Number), actorID: expect.any(String) },
          expect.objectContaining({
            version: 2,
            isPrivate: false,
            title: 'Reading list',
            body: 'Two novels.',
          }),
        ],
      },
    }),
    found: expect.objectContaining({ kind: 'done', value: [] }),
    current: expect.objectContaining({
      kind: 'done',
      value: [expect.objectContaining({ noteID: written.noteID })],
    }),
  });
});

test("it answers not found to the owner's read, edit, retire and forget of the assistant's private note", async () => {
  const ctx = await setupTest();

  const written = await ctx.writeAsAssistant({
    title: 'Surprise party',
    body: 'Saturday at the boathouse.',
    isPrivate: true,
  });

  const yours = {
    read: await ctx.you.act('notebook.read', { noteID: written.noteID }),
    edit: await ctx.you.act('notebook.edit', { noteID: written.noteID, isPrivate: false }),
    retire: await ctx.you.act('notebook.retire', { noteID: written.noteID }),
    forget: await ctx.you.act('notebook.forget', { noteID: written.noteID, version: 1 }),
  };

  expect(yours).toStrictEqual({
    read: expect.objectContaining({ kind: 'done', value: { kind: 'not-found' } }),
    edit: expect.objectContaining({ kind: 'done', value: { kind: 'not-found' } }),
    retire: expect.objectContaining({ kind: 'done', value: { kind: 'not-found' } }),
    forget: expect.objectContaining({ kind: 'done', value: { kind: 'not-found' } }),
  });
});

test("it hides a private note's words from the owner's transcript and shows a public note's", async () => {
  const ctx = await setupTest([
    {
      calls: [{ name: 'notebook_write', input: { title: 'Shop', body: 'Buy oats and honey.' } }],
      stop: 'calls',
    },
    { text: 'Noted.' },
    {
      calls: [
        {
          name: 'notebook_write',
          input: { title: 'Diary', body: 'The spare key is under the boot.', isPrivate: true },
        },
      ],
      stop: 'calls',
    },
    { text: 'Kept.' },
  ]);

  await ctx.post('Note the shopping.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  await ctx.post('Keep where my spare is to yourself.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(4);
  });

  const text = await ctx.readTranscriptText();

  expect({
    isPrivateShown: text.includes('under the boot'),
    isPublicShown: text.includes('Buy oats and honey.'),
  }).toStrictEqual({ isPrivateShown: false, isPublicShown: true });
});

test("it lets the conversation's model list a note's versions and read an older one's words", async () => {
  const ctx = await setupTest();
  const written = await ctx.writeAsYou({ title: 'Seeds', body: 'Sow the peas in March.' });

  const edited = await ctx.you.act('notebook.edit', {
    noteID: written.noteID,
    body: 'Sow the peas in April.',
  });

  invariant(edited.kind === 'done', `your edit ended ${edited.kind}`);

  ctx.reply(
    { calls: [{ name: 'notebook_versions', input: { noteID: written.noteID } }], stop: 'calls' },
    { text: 'The first version said March.' },
  );

  await ctx.post('What did my seed note say before?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const text = await ctx.readTranscriptText();

  expect(text.includes('Sow the peas in March.')).toBeTrue();
});

test("it erases a note's words from the owner's transcript once the owner forgets the note the model read", async () => {
  const ctx = await setupTest();
  const written = await ctx.writeAsYou({ title: 'Locker', body: 'Combination plum.' });

  ctx.reply(
    { calls: [{ name: 'notebook_read', input: { noteID: written.noteID } }], stop: 'calls' },
    { text: 'Your locker note has the combination.' },
  );

  await ctx.post('What notes do I have?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const before = await ctx.readTranscriptText();

  invariant(
    before.includes('Locker') && before.includes('plum'),
    "the model's read result shows the note's title and body in the transcript",
  );

  const forgot = await ctx.you.act('notebook.forget', { noteID: written.noteID, version: 1 });

  invariant(forgot.kind === 'done', `your forget ended ${forgot.kind}`);

  const after = await ctx.readTranscriptText();

  expect({
    isTitleShown: after.includes('Locker'),
    isBodyShown: after.includes('plum'),
  }).toStrictEqual({
    isTitleShown: false,
    isBodyShown: false,
  });
});
