import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { ActionID, SubjectID, SubjectRef } from '@heynixie/kernel';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { openTestProcess } from '@heynixie/script-replay/test-utils';
import { readTableRows } from '@heynixie/store-sqlite/test-utils';
import { pick } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { runLogExport } from '../host/run-log-export.ts';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import type { AssistantTestHostOptions } from '../loop/test-utils/start-assistant-test-host.ts';
import { buildAssistantMemory } from '../test-utils/build-assistant-memory.ts';

interface NoteInput {
  readonly title: string;
  readonly body: string;
  readonly isPrivate?: boolean;
}

interface CardEdit {
  readonly path: readonly string[];
  readonly value: string;
}

async function setupTest(
  replies: readonly ScriptedReply[] = [],
  options: Pick<AssistantTestHostOptions, 'scripts'> = {},
) {
  const testHost = await startAssistantTestHost(replies, options);

  const nixie = testHost.nixie;

  const waitForAnswer = (answer: string) =>
    waitFor(async () => {
      const read = await nixie.you.act('conversation.read', {});

      expect(JSON.stringify(read)).toInclude(answer);
    });

  const assistant = nixie.host.capability(
    nixie.actors.assistant,
    [
      'notebook.write',
      'notebook.edit',
      'notebook.link',
      'notebook.walk',
      'notebook.list-broken-links',
      'memory.recall',
      'kernel.result',
    ],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  return {
    requests: testHost.scripted.requests,
    reply: testHost.scripted.push,
    you: nixie.you,
    host: nixie.host,
    actors: nixie.actors,
    assistant,
    writeAsAssistant: async (input: NoteInput) => {
      const written = await assistant.act('notebook.write', input);

      invariant(written.kind === 'done', `the assistant's write ended ${written.kind}`);

      return written.value;
    },

    // What the assistant's walk from the note says of the one memory it links to.
    readWalkedMemory: async (noteID: SubjectID<'notebook.note'>) => {
      const walked = await assistant.act('notebook.walk', { noteID });

      invariant(walked.kind === 'done', `the walk ended ${walked.kind}`);

      const found = walked.value.records.find((record) => record.subject.type === 'memory.item');

      invariant(found !== undefined, 'the walk reaches the memory');

      return pick(found, ['title', 'isRetired']);
    },
    readNowMs: () => testHost.clock.now(),
    advanceClock: testHost.advanceClock,

    // The records of the first events of these kinds, in the order they were logged.
    readSubjects: async (kinds: readonly string[], count: number) => {
      const subjects: SubjectRef[] = [];

      for await (const event of nixie.you.follow(0, new AbortController().signal)) {
        if (kinds.includes(event.kind)) {
          subjects.push(event.subject);
        }

        if (subjects.length === count) {
          break;
        }
      }

      return subjects;
    },
    post: async (text: string) => {
      const posted = await nixie.you.act('conversation.post', { text });

      invariant(posted.kind === 'done', `your post ended ${posted.kind}`);
    },
    waitForAnswer,

    // Posts a message, and waits until the conversation shows the assistant's answer to it.
    postAndWait: async (text: string, answer: string) => {
      await nixie.you.act('conversation.post', { text });

      await waitForAnswer(answer);
    },
    askBefore: (operation: string) =>
      nixie.you.act('rules.change', {
        kind: 'write',
        body: { name: `ask ${operation}`, ruling: 'ask', effects: [operation] },
      }),
    approve: async (edits: readonly CardEdit[] = []) => {
      const questions = await nixie.you.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

      const [question] = questions.value;

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      const answered = await nixie.you.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
        edits,
      });

      invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);
    },

    // Asks to add a line to the first version of a note, under a rule that holds each edit.
    askToAppend: async (noteID: SubjectID<'notebook.note'>, append: string) => {
      await nixie.you.act('rules.change', {
        kind: 'write',
        body: { name: 'ask edits', ruling: 'ask', effects: ['notebook.edit'] },
      });

      const asked = await assistant.act('notebook.edit', { noteID, version: 1, append });

      invariant(asked.kind === 'asked', `the edit ended ${asked.kind}`);

      return asked.actionID;
    },
    approveAction: async (actionID: ActionID, edits: readonly CardEdit[] = []) => {
      const questions = await nixie.you.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

      const question = questions.value.find((open) => open.actionID === actionID);

      invariant(question?.description.kind === 'drawn', 'the question has its description');

      const answered = await nixie.you.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
        edits,
      });

      invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);

      return answered;
    },

    // The row of the activity for the assistant's note, and what opens under it.
    readNoteRow: async () => {
      const activity = await nixie.you.act('kernel.activity', { newestFirst: true });

      invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

      const record = activity.value.records.find((listed) => listed.operation === 'notebook.write');

      invariant(record !== undefined, 'the activity lists the note');

      const opened = await nixie.you.act('kernel.result', { actionID: record.id });

      invariant(opened.kind === 'done', `the result read ended ${opened.kind}`);

      return JSON.stringify([record, opened.value]);
    },

    // How many written notes a search of the activity finds, under each query.
    readNoteCounts: async (queries: readonly string[]) => {
      const counts: Record<string, number> = {};

      for (const query of queries) {
        const activity = await nixie.you.act('kernel.activity', { query });

        invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

        counts[query] = activity.value.records.filter(
          (listed) => listed.operation === 'notebook.write',
        ).length;
      }

      return counts;
    },
    readTranscriptText: async () => {
      const read = await nixie.you.act('agent.transcript', { threadID: CONVERSATION_THREAD_ID });

      invariant(read.kind === 'done', `the transcript read ended ${read.kind}`);

      return JSON.stringify(read.value);
    },
    forget: async (noteID: SubjectID<'notebook.note'>) => {
      const forgot = await nixie.you.act('notebook.forget', { noteID });

      invariant(forgot.kind === 'done', `your forget ended ${forgot.kind}`);
    },
    readScriptResult: async (scriptID: string) => {
      const read = await nixie.you.actByName('scripts.result', { scriptID });

      invariant(read.kind === 'done', `the read of the script ended ${read.kind}`);

      return JSON.stringify(read.value);
    },

    // The kinds of the events that hold any of the words, in the whole log with each payload opened.
    listKindsHolding: async (words: RegExp) => {
      const path = join(mkdtempSync(join(testHost.folder, 'export-')), 'log.db');

      const exported = await runLogExport(nixie.hostCommands, path);

      invariant(exported.kind === 'written', `the export ended ${JSON.stringify(exported)}`);

      const holding = readTableRows(path, 'events').filter((row) =>
        words.test(JSON.stringify(row)),
      );

      return [...new Set(holding.map((row) => row['kind']))];
    },
  };
}

test('it takes a broken link away by the ID that the list of broken links shows the model', async () => {
  const ctx = await setupTest();
  const kept = await ctx.writeAsAssistant({ title: 'Beds', body: 'Sow.' });
  const gone = await ctx.writeAsAssistant({ title: 'Rows', body: 'Weed.' });

  await ctx.assistant.act('notebook.link', {
    fromNoteID: kept.noteID,
    to: { type: 'notebook.note', id: gone.noteID },
    type: 'cites',
  });

  await ctx.you.act('notebook.forget', { noteID: gone.noteID, version: 1 });

  ctx.reply(
    { toolUses: [{ name: 'notebook_list_broken_links', input: {} }], stop: 'tool_uses' },
    { text: 'One is broken.' },
  );

  await ctx.post('Is any link broken?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const listed = JSON.stringify(ctx.requests[1]?.messages.at(-1));

  ctx.reply(
    {
      toolUses: [
        {
          name: 'notebook_unlink',
          input: { fromNoteID: kept.shortID, to: gone.shortID, type: 'cites' },
        },
      ],
      stop: 'tool_uses',
    },
    { text: 'It is gone.' },
  );

  await ctx.post('Take it away.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(4);
  });

  expect({
    isIDListed: listed.includes(gone.shortID),
    unlinked: JSON.stringify(ctx.requests[3]?.messages.at(-1)),
    left: await ctx.assistant.act('notebook.list-broken-links', {}),
  }).toStrictEqual({
    isIDListed: true,
    unlinked: expect.stringContaining('unlinked'),
    left: expect.objectContaining({ kind: 'done', value: { links: [], total: 0 } }),
  });
});

test('it shows the gist of a memory that a note links to, and that you retired it', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeAsAssistant({ title: 'Beds', body: 'Sow.' });

  const saved = await buildAssistantMemory(ctx).act('memory.remember', {
    text: 'The greenhouse vent opens at nine.',
    gist: 'greenhouse vent hours',
    topic: 'Garden',
    subject: 'owner',
    sourceIDs: [{ type: 'notebook.note', id: written.noteID }],
  });

  invariant(saved.kind === 'done', `the save ended ${JSON.stringify(saved)}`);

  await ctx.assistant.act('notebook.link', {
    fromNoteID: written.noteID,
    to: { type: 'memory.item', id: saved.value.itemID },
    type: 'cites',
  });

  const before = await ctx.readWalkedMemory(written.noteID);

  await ctx.you.act('memory.retire', { itemID: saved.value.itemID, version: 1 });

  const after = await ctx.readWalkedMemory(written.noteID);

  expect({ before, after }).toStrictEqual({
    before: { title: 'greenhouse vent hours', isRetired: false },
    after: { title: 'greenhouse vent hours', isRetired: true },
  });
});

test.each([
  [
    'notebook_write',
    'how you see a note again',
    /You see a note only when you open it with notebook_read or find it with notebook_find, so give it a descriptive title and tags/u,
  ],
  ['notebook_write', 'where your own notes appear', /sees in a section below the other notes/u],
  ['notebook_edit', 'where your own notes appear', /sees in a section below the other notes/u],
])('it tells the model in %s %s', async (name, _what, words) => {
  const ctx = await setupTest([{ text: 'Hello.' }]);

  await ctx.post('Hi.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const tool = ctx.requests[0]?.tools.find((listed) => listed.name === name);

  expect(JSON.stringify(tool)).toMatch(words);
});

test("it lets the conversation's model read an older version of a note", async () => {
  const ctx = await setupTest();
  const written = await ctx.writeAsAssistant({ title: 'Seeds', body: 'Sow the peas in March.' });

  const edited = await ctx.assistant.act('notebook.edit', {
    noteID: written.noteID,
    version: 1,
    body: 'Sow the peas in April.',
  });

  invariant(edited.kind === 'done', `the assistant's edit ended ${edited.kind}`);

  ctx.reply(
    {
      toolUses: [{ name: 'notebook_read', input: { noteID: written.noteID, version: 1 } }],
      stop: 'tool_uses',
    },
    { text: 'The first version said March.' },
  );

  await ctx.post('What did my seed note say before?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const text = await ctx.readTranscriptText();

  expect(text.includes('Sow the peas in March.')).toBeTrue();
});

test.each([
  { name: 'an ordinary note', isPrivate: false },
  { name: 'a private note', isPrivate: true },
])(
  "it keeps the words of $name in the user's transcript after the user forgets the note the model read",
  async (row) => {
    const ctx = await setupTest();

    const written = await ctx.writeAsAssistant({
      title: 'Locker',
      body: 'Combination quokka.',
      isPrivate: row.isPrivate,
    });

    ctx.reply(
      {
        toolUses: [{ name: 'notebook_read', input: { noteID: written.noteID } }],
        stop: 'tool_uses',
      },
      { text: 'Your locker note has the combination.' },
    );

    await ctx.post('What notes do I have?');

    await waitFor(() => {
      expect(ctx.requests).toHaveLength(2);
    });

    const before = await ctx.readTranscriptText();

    invariant(
      before.includes('Locker') && before.includes('quokka'),
      "the model's read result shows the note's title and body in the transcript",
    );

    const forgot = await ctx.you.act('notebook.forget', { noteID: written.noteID, version: 1 });

    invariant(forgot.kind === 'done', `your forget ended ${forgot.kind}`);

    const after = await ctx.readTranscriptText();

    expect({
      isTitleShown: after.includes('Locker'),
      isBodyShown: after.includes('quokka'),
    }).toStrictEqual({
      isTitleShown: true,
      isBodyShown: true,
    });
  },
);

test.each([
  {
    name: 'a read of an ordinary note',
    isPrivate: false,
    operation: 'notebook.read',
    input: {},
    edits: [],
    told: 'quokka',
  },
  {
    name: 'a read of a private note',
    isPrivate: true,
    operation: 'notebook.read',
    input: {},
    edits: [],
    told: 'quokka',
  },
  {
    name: 'an edit of an ordinary note whose card you changed',
    isPrivate: false,
    operation: 'notebook.edit',
    input: { version: 1, append: ' Oil the hinge.' },
    edits: [{ path: ['append'], value: ' Ask the numbat.' }],
    told: 'numbat',
  },
  {
    name: 'an edit of a private note whose card you changed',
    isPrivate: true,
    operation: 'notebook.edit',
    input: { version: 1, append: ' Oil the hinge.' },
    edits: [{ path: ['append'], value: ' Ask the numbat.' }],
    told: 'numbat',
  },
])(
  'it tells the assistant in a late message what came of $name, and a forget of the note leaves the message intact',
  async (row) => {
    const ctx = await setupTest();

    const written = await ctx.writeAsAssistant({
      title: 'Locker',
      body: 'Combination quokka.',
      isPrivate: row.isPrivate,
    });

    await ctx.askBefore(row.operation);

    ctx.reply(
      {
        toolUses: [
          {
            name: row.operation.replace('.', '_'),
            input: { noteID: written.noteID, ...row.input },
          },
        ],
        stop: 'tool_uses',
      },
      { text: 'I asked you.' },
      { text: 'I heard back.' },
      { text: 'Nothing else.' },
    );

    await ctx.postAndWait('Open the note.', 'I asked you.');
    await ctx.approve(row.edits);
    await ctx.waitForAnswer('I heard back.');

    const late = JSON.stringify(ctx.requests[2]?.messages.at(-1));

    const kindsBefore = await ctx.listKindsHolding(/Locker|quokka|numbat/u);

    await ctx.forget(written.noteID);
    await ctx.postAndWait('What else?', 'Nothing else.');

    const transcript = await ctx.readTranscriptText();
    const kindsAfter = await ctx.listKindsHolding(/Locker|quokka|numbat/u);

    expect(late).toContain(row.told);
    expect(kindsBefore).toContain('threads.delivered');
    expect(transcript).toMatch(/Locker|quokka|numbat/u);
    expect(JSON.stringify(ctx.requests.at(-1)?.messages)).toMatch(/Locker|quokka|numbat/u);
    expect(kindsAfter).toContain('threads.delivered');
  },
);

test.each([
  { name: 'an ordinary note', isPrivate: false },
  { name: 'a private note', isPrivate: true },
])(
  'it tells the assistant what a script read in $name, and a forget of the note keeps its words in the result and the message',
  async (row) => {
    const scripts = { runtime: createFakeRuntime().runtime, process: await openTestProcess() };

    const ctx = await setupTest([], { scripts });

    const written = await ctx.writeAsAssistant({
      title: 'Locker',
      body: 'Combination quokka.',
      isPrivate: row.isPrivate,
    });

    await ctx.askBefore('notebook.read');

    ctx.reply(
      {
        toolUses: [
          {
            name: 'execute',
            input: { code: `return nixie.notebook.read({ noteID: '${written.noteID}' })` },
          },
        ],
        stop: 'tool_uses',
      },
      { text: 'I asked you.' },
      { text: 'I heard back.' },
      { text: 'Nothing else.' },
    );

    await ctx.postAndWait('Open the note.', 'I asked you.');
    await ctx.approve();
    await ctx.waitForAnswer('I heard back.');

    const [script] = await ctx.readSubjects(['scripts.started'], 1);

    invariant(script !== undefined, 'the script started');

    const told = JSON.stringify(ctx.requests[2]?.messages.at(-1));

    const resultBefore = await ctx.readScriptResult(script.id);

    await ctx.forget(written.noteID);
    await ctx.postAndWait('What else?', 'Nothing else.');

    const resultAfter = await ctx.readScriptResult(script.id);
    const transcript = await ctx.readTranscriptText();
    const kindsAfter = await ctx.listKindsHolding(/Locker|quokka/u);

    expect(told).toContain('quokka');
    expect(resultBefore).toContain('quokka');
    expect(resultAfter).toMatch(/Locker|quokka/u);
    expect(transcript).toMatch(/Locker|quokka/u);
    expect(JSON.stringify(ctx.requests.at(-1)?.messages)).toMatch(/Locker|quokka/u);
    expect(kindsAfter).toContain('kernel.action-settled');
  },
);

test.each([
  { name: 'an ordinary note', isPrivate: false },
  { name: 'a private note', isPrivate: true },
])('it scrubs a saved key from the activity of $name', async (row) => {
  const ctx = await setupTest();

  const connected = await ctx.you.act('models.connect', {
    provider: 'openrouter',
    key: 'the-orchard-key',
  });

  await ctx.writeAsAssistant({
    title: 'Locker',
    body: 'It opens with the-orchard-key, says the quokka.',
    isPrivate: row.isPrivate,
  });

  const matched = await ctx.readNoteCounts(['the-orchard-key', 'orch', 'quokka']);
  const opened = await ctx.readNoteRow();

  expect({ connected: connected.kind, matched }).toStrictEqual({
    connected: 'done',
    matched: { 'the-orchard-key': 0, orch: 0, quokka: 1 },
  });

  expect(opened).not.toContain('orchard');
});

test('it keeps the result of an earlier walk after the message is forgotten', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }]);

  await ctx.post('The quokka sleeps by the kiln.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const [cited] = await ctx.readSubjects(['threads.delivered'], 1);

  invariant(cited !== undefined, 'the message was delivered');

  const written = await ctx.writeAsAssistant({ title: 'Kiln log', body: 'Firing notes.' });

  await ctx.assistant.actByName('notebook.link', {
    fromNoteID: written.noteID,
    to: cited,
    type: 'cites',
  });

  const walked = await ctx.assistant.act('notebook.walk', { noteID: written.noteID });

  invariant(
    walked.kind === 'done' && JSON.stringify(walked.value).includes('quokka'),
    'the walk shows the first words of the message',
  );

  await ctx.you.actByName('conversation.forget', { messageID: cited.id });

  const kept = await ctx.you.act('kernel.result', { actionID: walked.actionID });

  expect(JSON.stringify(kept)).toContain('quokka');
});

test('it refuses a link to a reminder, and to a message that never existed', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeAsAssistant({ title: 'Kiln log', body: 'Firing notes.' });

  await ctx.you.act('reminders.set', {
    threadID: 'conversation',
    name: 'Bowls',
    note: 'Glaze the bowls.',
    when: { at: ctx.readNowMs() + 3_600_000 },
  });

  const [reminder] = await ctx.readSubjects(['reminders.set'], 1);

  invariant(reminder !== undefined, 'the reminder was set');

  const link = { fromNoteID: written.noteID, type: 'cites' } as const;

  expect([
    await ctx.assistant.actByName('notebook.link', { ...link, to: reminder }),
    await ctx.assistant.act('notebook.link', {
      ...link,
      to: { type: 'threads.message', id: 'none' },
    }),
  ]).toStrictEqual([
    expect.objectContaining({ kind: 'refused', refusal: { kind: 'wrong-target' } }),
    expect.objectContaining({ kind: 'refused', refusal: { kind: 'no-target' } }),
  ]);
});

test('it leaves the messages a forgotten note cited, and their activity, as they were', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }, { text: 'Noted.' }]);

  await ctx.post('The kiln cools by noon.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await ctx.you.act('reminders.set', {
    threadID: 'conversation',
    name: 'Bowls',
    note: 'Glaze the bowls.',
    when: { at: ctx.readNowMs() + 3_600_000 },
  });

  ctx.advanceClock(3_600_000);

  const cited = await ctx.readSubjects(['threads.delivered'], 2);
  const written = await ctx.writeAsAssistant({ title: 'Kiln log', body: 'Firing notes.' });

  const links = await Promise.all(
    cited.map((cite) =>
      ctx.assistant.actByName('notebook.link', {
        fromNoteID: written.noteID,
        to: cite,
        type: 'cites',
      }),
    ),
  );

  invariant(
    links.every((link) => link.kind === 'done'),
    `the note did not cite every event: ${JSON.stringify(links)}`,
  );

  const forgot = await ctx.you.act('notebook.forget', { noteID: written.noteID, version: 1 });

  invariant(
    forgot.kind === 'done' && forgot.value.kind === 'forgotten',
    `the forget ended ${JSON.stringify(forgot)}`,
  );

  const activity = await ctx.you.act('kernel.activity', {});

  invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

  const messages = await ctx.you.act('conversation.read', {});

  invariant(messages.kind === 'done', `the conversation read ended ${messages.kind}`);

  const left = {
    reasons: activity.value.records
      .filter((record) => /^(?:conversation|reminders|notebook)\./u.test(record.operation))
      .map((record) => [
        record.operation,
        new Set(record.rulings.map((ruling) => ruling.ruling.reason.text)),
      ]),
    note: await ctx.you.act('notebook.read', { noteID: written.noteID }),
    texts: messages.value.map((message) => (message.state === 'present' ? message.text : null)),
    reminders: await ctx.you.act('reminders.list', {}),
  };

  expect(left).toStrictEqual({
    reasons: [
      ['conversation.post', new Set(['you acted'])],
      ['reminders.set', new Set(['you acted'])],
      ['notebook.write', new Set([expect.stringContaining('allows notebook.write')])],
      ['notebook.link', new Set([expect.stringContaining('allows notebook.link')])],
      ['notebook.link', new Set([expect.stringContaining('allows notebook.link')])],
      ['notebook.forget', new Set(['you acted'])],
    ],
    note: expect.objectContaining({ kind: 'refused', refusal: { kind: 'not-found' } }),
    texts: expect.toIncludeAllMembers([
      'The kiln cools by noon.',
      expect.stringContaining('Glaze the bowls.'),
    ]),
    reminders: expect.objectContaining({
      kind: 'done',
      value: {
        reminders: [expect.objectContaining({ note: 'Glaze the bowls.', state: 'delivered' })],
        next: null,
      },
    }),
  });
});

test.each([
  { name: 'an ordinary note', isPrivate: false },
  { name: 'a private note', isPrivate: true },
])(
  'it says why nixie refused an edit you approved once $name had changed, to you and to the assistant',
  async (row) => {
    const ctx = await setupTest([{ text: 'Added.' }, { text: 'I read it again.' }]);

    const note = await ctx.writeAsAssistant({
      title: 'Beds',
      body: 'Sow.',
      isPrivate: row.isPrivate,
    });

    const first = await ctx.askToAppend(note.noteID, ' Weed.');
    const second = await ctx.askToAppend(note.noteID, ' Water.');

    await ctx.approveAction(first);

    const answered = await ctx.approveAction(second);
    const read = await ctx.you.act('kernel.result', { actionID: second });

    const sentence = 'The note is now at version 2, so nothing changed. Read it again first.';

    // The message that tells the assistant how the second edit ended.
    await waitFor(() => {
      expect(JSON.stringify(ctx.requests.at(-1)?.messages)).toInclude(sentence);
    });

    const refused = {
      kind: 'refused',
      actionID: second,
      refusal: { kind: 'stale', version: 2 },
      sentence,
    } as const;

    expect({
      answered: answered.value,
      read: read.kind === 'done' ? read.value.result : null,
    }).toStrictEqual({ answered: { kind: 'answered', result: refused }, read: refused });
  },
);

test('it says why nixie refused an edit of a private note whose card you changed, to you and to the assistant', async () => {
  const ctx = await setupTest([{ text: 'Added.' }]);
  const note = await ctx.writeAsAssistant({ title: 'Beds', body: 'Sow.', isPrivate: true });
  const first = await ctx.askToAppend(note.noteID, ' Weed.');
  const second = await ctx.askToAppend(note.noteID, ' Water.');

  await ctx.approveAction(first);

  const answered = await ctx.approveAction(second, [{ path: ['append'], value: ' Prune.' }]);
  const read = await ctx.assistant.act('kernel.result', { actionID: answered.actionID });

  // nixie checks a changed card before it closes the question, so the edit itself has not ended.
  const notRun = {
    kind: 'not-run',
    result: {
      kind: 'refused',
      actionID: second,
      refusal: { kind: 'stale', version: 2 },
      sentence: 'The note is now at version 2, so nothing changed. Read it again first.',
    },
  } as const;

  expect({
    answered: answered.value,
    read: read.kind === 'done' ? read.value.result : null,
  }).toStrictEqual({
    answered: notRun,
    read: {
      kind: 'done',
      actionID: answered.actionID,
      value: notRun,
      sources: expect.any(Array),
    },
  });
});

test("it shows the words of the assistant's private note in its activity row, while the note waits and once it is written", async () => {
  const ctx = await setupTest();

  await ctx.askBefore('notebook.write');

  await ctx.assistant.act('notebook.write', {
    title: 'Diary',
    body: 'The spare key is under the boot.',
    isPrivate: true,
  });

  const waiting = await ctx.readNoteRow();

  await ctx.approve();

  const written = await ctx.readNoteRow();

  expect({
    isWaitingShown: waiting.includes('spare key'),
    isWrittenShown: written.includes('spare key'),
  }).toStrictEqual({ isWaitingShown: true, isWrittenShown: true });
});
