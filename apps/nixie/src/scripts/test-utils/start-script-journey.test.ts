import { expect, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { SCRIPT_EXAMPLE } from '../../loop/constants.ts';
import { startScriptJourney } from './start-script-journey.ts';

function setupTest(replies: readonly ScriptedReply[], replay?: 'guest' | 'inline') {
  return startScriptJourney(replies, undefined, replay);
}

test.each([
  ['a regular tool', { name: 'notebook_find', input: { query: 'marrow' } }],
  [
    'a script',
    {
      name: 'execute',
      input: { code: "return nixie.notebook.find({ query: 'marrow' })" },
    },
  ],
])('it reads a note and answers through %s', async (_way, toolUse) => {
  const ctx = await setupTest([{ toolUses: [toolUse] }, { text: 'Sow them in May.' }]);

  await ctx.writeNote({ title: 'Marrows', body: 'Sow each marrow in May.' });
  await ctx.act('conversation.post', { text: 'When do I sow marrows?' });

  const read = await ctx.waitForRequest(2);

  expect(read).toContain('Marrows');
});

test('it tells the model how to see pictures in execute and in script help', async () => {
  const code = `return [
    await nixie.scripts.help({}),
    await nixie.scripts.help({ area: 'images' }),
    await nixie.scripts.help({ area: 'files' }),
  ]`;

  const ctx = await setupTest([
    { toolUses: [{ name: 'execute', input: { code } }] },
    { text: 'OK' },
  ]);

  await ctx.act('images.connect', { provider: 'openai', key: 'pear-pear-pear-pear' });
  await ctx.act('conversation.post', { text: 'How can you see pictures?' });

  const help = await ctx.waitForRequest(2);

  const show = 'await nixie.scripts.show({ file: fileID })';

  expect(ctx.readTools().find((tool) => tool.name === 'execute')?.description).toContain(show);
  expect(help).toContain(show);
  expect(help).toContain('A direct call shows you the picture automatically');
  expect(help).toContain('nixie.scripts.show always shows the whole picture');
  expect(help).toContain('await nixie.scripts.show({ file: result.picture.fileID })');
  expect(help).toContain('await nixie.scripts.show({ file: result.fileID })');
  expect(help).toContain('await nixie.scripts.show({ file: result.picture.file })');
  expect(help).not.toContain('You see the picture at once');
});

test('it runs the example that the description of execute shows', async () => {
  const ctx = await setupTest([
    { toolUses: [{ name: 'execute', input: { code: SCRIPT_EXAMPLE.code } }] },
    { text: 'You have one.' },
  ]);

  await ctx.writeNote({ title: 'Marrow beds', body: 'Behind the garden shed.' });
  await ctx.act('conversation.post', { text: 'What did I plan outside?' });

  const read = await ctx.waitForRequest(2);

  expect(read).toContain('Marrow beds');
});

test.each([
  [
    'a regular tool',
    { name: 'notebook_write', input: { title: 'Peas', body: 'Sow peas in March.' } },
  ],
  [
    'a script',
    {
      name: 'execute',
      input: {
        code: "return nixie.notebook.write({ title: 'Peas', body: 'Sow peas in March.' })",
      },
    },
  ],
])(
  'it writes a note once you approve its card, over a restart, through %s',
  async (_way, toolUse) => {
    const ctx = await setupTest([
      { toolUses: [toolUse] },
      { text: 'I asked you.' },
      { text: 'It is written.' },
    ]);

    await ctx.writeRule('ask', 'notebook.write');
    await ctx.act('conversation.post', { text: 'Note when I sow peas.' });
    await ctx.waitForReply('I asked you.');
    await ctx.restart();
    await ctx.answer('approve');
    await ctx.waitForReply('It is written.');

    const notes = await ctx.readNotes('peas');

    expect(notes).toMatchObject([{ title: 'Peas' }]);
  },
);

test.each([
  ['a regular tool', { name: 'post_send', input: { to: 'the allotment' } }],
  [
    'a script',
    { name: 'execute', input: { code: "return nixie.post.send({ to: 'the allotment' })" } },
  ],
])('it hears of a send that settles late through %s', async (_way, toolUse) => {
  const ctx = await setupTest([
    { toolUses: [toolUse] },
    { text: 'It is on its way.' },
    { text: 'It arrived.' },
  ]);

  await ctx.writeRule('allow', 'post.send');
  await ctx.act('conversation.post', { text: 'Post the seeds to the allotment.' });

  await waitFor(() => {
    expect(ctx.office.sent).toHaveLength(1);
  });

  // the time that a turn waits for a script
  ctx.clock.advance(30_000);

  await ctx.waitForRequest(2);

  ctx.office.answer('receipt 14');

  const told = await ctx.waitForRequest(3);

  expect({ told, sent: ctx.office.sent }).toStrictEqual({
    told: expect.stringContaining('receipt 14'),
    sent: ['the allotment'],
  });
});

test.each([
  [
    'a regular tool',
    {
      operation: 'notebook.write',
      toolUse: { name: 'notebook_write', input: { title: 'Peas', body: 'Sow peas in March.' } },
    },
  ],
  [
    'a script',
    {
      operation: 'scripts.run',
      toolUse: {
        name: 'execute',
        input: {
          code: "return nixie.notebook.write({ title: 'Peas', body: 'Sow peas in March.' })",
        },
      },
    },
  ],
])('it closes only the card of the named action for %s', async (_way, asked) => {
  const ctx = await setupTest([
    { toolUses: [asked.toolUse] },
    { text: 'I asked you.' },
    { text: 'It is gone.' },
  ]);

  await ctx.writeRule('ask', 'notebook.write');
  await ctx.act('conversation.post', { text: 'Note when I sow peas.' });
  await ctx.waitForRequest(2);

  const before = await ctx.listQuestions();
  const actionID = await ctx.readActionID(asked.operation);

  await ctx.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  await waitFor(async () => {
    const open = await ctx.listQuestions();

    expect({ before: before.length, open: open.length }).toStrictEqual({
      before: 1,
      open: asked.operation === 'scripts.run' ? 1 : 0,
    });
  });
});

test('it stops the script when you interrupt the turn that waits for it', async () => {
  const ctx = await setupTest([
    {
      toolUses: [
        {
          name: 'execute',
          input: {
            code: `await nixie.post.send({ to: 'the allotment' });
              await nixie.notebook.write({ title: 'Seeds', body: 'They arrived.' });`,
          },
        },
      ],
    },
  ]);

  await ctx.writeRule('allow', 'post.send');
  await ctx.act('conversation.post', { text: 'Post the seeds, then note it.' });

  await waitFor(() => {
    expect(ctx.office.sent).toHaveLength(1);
  });

  await ctx.act('agent.interrupt', { threadID: 'conversation' });

  // how soon nixie stops the script of an interrupted turn
  ctx.clock.advance(1000);

  const outcome = await waitFor(async () => {
    const read = await ctx.readScript();

    expect(read).not.toMatchObject({ state: 'waits' });

    return read;
  });

  expect(outcome).toMatchObject({
    state: 'stopped',
    why: expect.stringContaining('your human interrupted the turn that ran it'),
  });
});

test('it calls off a parcel that a script queued when you stop the turn, through a restart, and leaves the card that the script waits for', async () => {
  const ctx = await setupTest([
    {
      toolUses: [
        {
          name: 'execute',
          input: {
            code: `await Promise.all([
                nixie.post.send({ to: 'the allotment' }),
                nixie.post.send({ to: 'the shed' }),
                nixie.notebook.write({ title: 'Seeds', body: 'They are on their way.' }),
              ]);`,
          },
        },
      ],
    },
  ]);

  await ctx.writeRule('allow', 'post.send');
  await ctx.writeRule('ask', 'notebook.write');
  await ctx.act('conversation.post', { text: 'Post the seeds, and note it.' });

  // the script posts both at once, so either can go first
  const queued = await waitFor(async () => {
    const sends = await ctx.readQueuedSends();
    const questions = await ctx.listQuestions();

    expect(ctx.office.sent).toHaveLength(1);
    expect(sends).toHaveLength(1);
    expect(questions).toHaveLength(1);

    return sends;
  });

  await ctx.act('conversation.stop', { sendIDs: queued });
  await ctx.restart();

  // the lane is free from here on, so only the stop holds the second parcel back
  await waitFor(async () => {
    const read = await ctx.readScript();

    expect(read).toMatchObject({
      state: 'waits',
      actions: expect.arrayContaining([expect.objectContaining({ became: 'withdrawn' })]),
    });
  });

  const questions = await ctx.listQuestions();

  expect({
    sent: ctx.office.sent,
    asked: questions.map((question) => question.operation),
  }).toStrictEqual({
    sent: [expect.any(String)],
    asked: expect.arrayContaining(['notebook.write']),
  });
});

test('it lets the parcel of a task that the assistant started go, also when your stop of the conversation names it', async () => {
  const ctx = await setupTest([
    {
      toolUses: [{ name: 'post_send', input: { to: 'the shed' } }],
      when: (request) => !JSON.stringify(request.messages).includes('Post seeds to both.'),
    },
    { toolUses: [{ name: 'post_send', input: { to: 'the allotment' } }] },
    { toolUses: [{ name: 'tasks_create', input: { name: 'Shed', brief: 'Post the rest.' } }] },
    { text: 'Both are on their way.' },
  ]);

  await ctx.writeRule('allow', 'post.send');
  await ctx.act('conversation.post', { text: 'Post seeds to both.' });

  await waitFor(() => {
    expect(ctx.office.sent).toHaveLength(1);
  });

  // the time that a turn waits for a parcel
  ctx.clock.advance(30_000);

  const [task] = await waitFor(async () => {
    const tasks = await ctx.listTasks();

    expect(tasks).toHaveLength(1);

    return tasks;
  });

  const queued = await waitFor(async () => {
    const sends = await ctx.readQueuedSends(task?.taskID);

    expect(sends).toHaveLength(1);

    return sends;
  });

  await ctx.act('kernel.pause', { only: { type: 'threads.thread', id: 'conversation' } });
  await ctx.act('conversation.stop', { sendIDs: queued });

  ctx.office.answer('receipt 14');

  await waitFor(() => {
    expect(ctx.office.sent).toStrictEqual(['the allotment', 'the shed']);
  });
});

test('it stops the script when nixie restarts right after you interrupt the turn that waits for it', async () => {
  const ctx = await setupTest([
    {
      toolUses: [
        {
          name: 'execute',
          input: {
            code: `try {
                await nixie.post.send({ to: 'the allotment' });
              } catch {}
              await nixie.notebook.write({ title: 'Seeds', body: 'They went.' });`,
          },
        },
      ],
    },
  ]);

  await ctx.writeRule('allow', 'post.send');
  await ctx.act('conversation.post', { text: 'Post the seeds, then note it.' });

  await waitFor(() => {
    expect(ctx.office.sent).toHaveLength(1);
  });

  // the script comes to rest, so no step of it hears the interrupt
  await waitFor(async () => {
    ctx.clock.advance(1000);

    const read = await ctx.readScript();

    expect(read).toMatchObject({ state: 'waits' });
  });

  await ctx.act('agent.interrupt', { threadID: 'conversation' });
  await ctx.restart();

  const outcome = await waitFor(async () => {
    ctx.clock.advance(1000);

    const read = await ctx.readScript();

    expect(read).not.toMatchObject({ state: expect.stringMatching(/waits|running/u) });

    return read;
  });

  expect(outcome).toMatchObject({
    state: 'stopped',
    why: expect.stringContaining('your human interrupted the turn that ran it'),
  });
});

test('it goes on with the script when nixie restarts while a turn waits for it', async () => {
  const ctx = await setupTest([
    {
      toolUses: [
        {
          name: 'execute',
          input: {
            code: `let became = 'sent';
              try {
                await nixie.post.send({ to: 'the allotment' });
              } catch (error) {
                became = error.kind;
              }
              const notes = await nixie.notebook.find({ query: 'peas' });
              return became + ', with ' + notes.notes.length + ' note';`,
          },
        },
      ],
    },
    { text: 'Nobody knows whether it went.' },
  ]);

  await ctx.writeNote({ title: 'Peas', body: 'Sow peas in March.' });
  await ctx.writeRule('allow', 'post.send');
  await ctx.act('conversation.post', { text: 'Post the seeds to the allotment.' });

  await waitFor(() => {
    expect(ctx.office.sent).toHaveLength(1);
  });

  // the stop cuts the send off, which no service can take back
  await ctx.restart();

  const told = await ctx.waitForRequest(2);

  expect({ told, sent: ctx.office.sent }).toStrictEqual({
    told: expect.stringContaining('unknown, with 1 note'),
    sent: ['the allotment'],
  });
});

test('it calls a connected tool, and hears that it went while a card waited', async () => {
  const ctx = await setupTest([
    {
      toolUses: [
        {
          name: 'execute',
          input: {
            code: `const first = await nixie.florist.greet({});
              await nixie.notebook.write({ title: 'Florist', body: first });
              try {
                await nixie.florist.greet({});
              } catch (error) {
                return first + ', then ' + error.kind;
              }`,
          },
        },
      ],
    },
    { text: 'I asked you.' },
    { text: 'The florist has gone.' },
  ]);

  await ctx.writeRule('ask', 'notebook.write');
  await ctx.act('market.open', { name: 'florist', words: ['greet'] });
  await ctx.act('conversation.post', { text: 'Note what the florist says.' });
  await ctx.waitForRequest(2);
  await ctx.act('market.close', { name: 'florist', words: ['greet'] });
  await ctx.answer('approve');

  const told = await ctx.waitForRequest(3);

  expect(told).toContain('hello, then unreachable');
});

test('it reads a time in the zone that the script started in, after nixie moves to another', async () => {
  const ctx = await setupTest([
    {
      toolUses: [
        {
          name: 'execute',
          input: {
            code: `await nixie.reminders.set({ name: 'Peas', note: 'Sow', when: { at: '2027-01-06T09:00' } });
              await nixie.notebook.write({ title: 'Peas', body: 'Sow peas in March.' });
              await nixie.reminders.set({ name: 'Peas', note: 'Water', when: { at: '2027-01-06T09:00' } });`,
          },
        },
      ],
    },
    { text: 'I asked you.' },
    { text: 'Both are set.' },
  ]);

  await ctx.writeRule('ask', 'notebook.write');
  await ctx.act('conversation.post', { text: 'Remind me to sow and to water.' });
  await ctx.waitForReply('I asked you.');
  await ctx.restart('Europe/Lisbon');
  await ctx.answer('approve');
  await ctx.waitForReply('Both are set.');

  const reminders = await ctx.act('reminders.list', {});

  expect(reminders).toMatchObject({
    reminders: [
      { note: 'Water', nextAtMs: Date.parse('2027-01-05T22:00:00Z') },
      { note: 'Sow', nextAtMs: Date.parse('2027-01-05T22:00:00Z') },
    ],
  });
});

test('it shows the model a picture that a script asks to show, with its result', async () => {
  const ctx = await setupTest([{ text: 'Beans.' }]);
  const picture = await ctx.postPicture();

  await ctx.waitForReply('Beans.');

  ctx.script(
    {
      toolUses: [
        {
          name: 'execute',
          input: { code: `await nixie.scripts.show({ file: '${picture.shortID}' })` },
        },
      ],
    },
    { text: 'Still beans.' },
  );

  await ctx.act('conversation.post', { text: 'Look again.' });
  await ctx.waitForRequest(3);

  expect(ctx.readLastPictures()).toStrictEqual([
    { mediaType: 'image/png', data: expect.stringMatching(/^iVBORw0KGgo/u) },
  ]);
});

test('it shows the model the picture of a script that ended after the turn went on', async () => {
  const ctx = await setupTest([{ text: 'Beans.' }]);
  const picture = await ctx.postPicture();

  await ctx.waitForReply('Beans.');

  const code = `await nixie.scripts.show({ file: '${picture.shortID}' });
    await nixie.notebook.write({ title: 'Beans', body: 'They grow.' });`;

  ctx.script(
    { toolUses: [{ name: 'execute', input: { code } }] },
    { text: 'I asked you.' },
    { text: 'Noted.' },
  );

  await ctx.writeRule('ask', 'notebook.write');
  await ctx.act('conversation.post', { text: 'Note that they grow.' });
  await ctx.waitForReply('I asked you.');
  await ctx.answer('approve');
  await ctx.waitForReply('Noted.');

  expect(ctx.readLastPictures()).toStrictEqual([
    {
      marker: expect.stringContaining(picture.shortID),
      mediaType: 'image/png',
      data: expect.stringMatching(/^iVBORw0KGgo/u),
    },
  ]);
});

test('it tells the model how a script ended whose picture you forgot by then', async () => {
  const ctx = await setupTest([{ text: 'Beans.' }]);
  const picture = await ctx.postPicture();

  await ctx.waitForReply('Beans.');

  const code = `await nixie.scripts.show({ file: '${picture.shortID}' });
    await nixie.notebook.write({ title: 'Beans', body: 'They grow.' });`;

  ctx.script(
    { toolUses: [{ name: 'execute', input: { code } }] },
    { text: 'I asked you.' },
    { text: 'Noted.' },
  );

  await ctx.writeRule('ask', 'notebook.write');
  await ctx.act('conversation.post', { text: 'Note that they grow.' });
  await ctx.waitForReply('I asked you.');
  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: picture.fileID } });
  await ctx.answer('approve');
  await ctx.waitForReply('Noted.');

  expect(ctx.readLastPictures()).toStrictEqual([]);
});

test('it refuses a script that reads back tool results, which a script has none of', async () => {
  const ctx = await setupTest([
    { toolUses: [{ name: 'execute', input: { code: 'return nixie.results.read({})' } }] },
    { text: 'I will use the tool.' },
  ]);

  await ctx.act('conversation.post', { text: 'What did the tools say?' });

  const read = await ctx.waitForRequest(2);

  expect(read).toContain('nixie.results.read');
  expect(read).toContain('"isError":true');
});

test('it tells the model the whole value that a script returned after the turn went on', async () => {
  const code = `await nixie.notebook.write({ title: 'Beds', body: 'Three.' });
    return { beds: ['pond', 'wall'] };`;

  const ctx = await setupTest([
    { toolUses: [{ name: 'execute', input: { code } }] },
    { text: 'I asked you.' },
    { text: 'Noted.' },
  ]);

  await ctx.writeRule('ask', 'notebook.write');
  await ctx.act('conversation.post', { text: 'Note the beds.' });
  await ctx.waitForReply('I asked you.');
  await ctx.answer('approve');
  await ctx.waitForReply('Noted.');

  const read = await ctx.waitForRequest(3);

  expect(read).toContain(String.raw`{\"beds\":[\"pond\",\"wall\"]}`);
});

test('it keeps the earlier result of a note that a script read once you forget the note', async () => {
  const ctx = await setupTest([
    {
      toolUses: [
        { name: 'execute', input: { code: "return nixie.notebook.find({ query: 'marrow' })" } },
      ],
    },
    { text: 'I read it.' },
    { text: 'It is gone.' },
  ]);

  await ctx.writeNote({ title: 'Marrows', body: 'Sow each marrow under glass.' });

  const [note] = await ctx.readNotes('marrow');

  await ctx.act('conversation.post', { text: 'What do my notes say?' });
  await ctx.waitForReply('I read it.');

  const before = await ctx.waitForRequest(2);

  await ctx.act('kernel.forget', { subject: { type: 'notebook.note', id: note?.noteID } });
  await ctx.act('conversation.post', { text: 'And now?' });

  const after = await ctx.waitForRequest(3);

  expect({ before: before.includes('Marrows'), after: after.includes('Marrows') }).toStrictEqual({
    before: true,
    after: true,
  });
});

test.each([
  [
    'a wait',
    `await nixie.triggers.set({
      when: { on: 'time.at', match: { at: '2027-01-04T14:00' } },
    });`,
    'time.at',
  ],
  [
    'the schedule of a task',
    `await nixie.tasks.create({
      name: 'Water',
      brief: 'Water the marrows.',
      actions: [],
      when: {
        on: 'time.repeats',
        match: { schedule: { repeat: { frequency: 'daily', at: ['14:00'] } } },
      },
    });`,
    'Water the marrows.',
  ],
])('it keeps %s that a script set before nixie stopped the script', async (_what, set, woken) => {
  const code = `${set}
    // nothing settles this, so nixie stops the script
    await new Promise(() => {});`;

  const ctx = await setupTest([
    { toolUses: [{ name: 'execute', input: { code } }] },
    { text: 'It is set.' },
    { text: 'It is time.' },
    { text: 'Noted.' },
  ]);

  await ctx.act('conversation.post', { text: 'Do it at two.' });
  await ctx.waitForReply('It is set.');

  const script = await ctx.readScript();

  // to an hour after the time
  ctx.clock.advance(4 * 3_600_000);

  const heard = await ctx.waitForRequest(3);

  expect({ script, heard }).toStrictEqual({
    script: expect.objectContaining({ state: 'stopped' }),
    heard: expect.stringContaining(woken),
  });
});

test('it reads the conversation when a script that the conversation started leaves out the thread', async () => {
  const ctx = await setupTest([
    { toolUses: [{ name: 'execute', input: { code: 'return nixie.log.read({})' } }] },
    { text: 'You asked about marrows.' },
  ]);

  await ctx.act('conversation.post', { text: 'When do I sow marrows?' });

  const read = await ctx.waitForResult(2);

  expect(read).toContain('When do I sow marrows?');
});

test("it reads the task's own thread when a script that a task started leaves out the thread", async () => {
  const code = "return nixie.log.read({ include: ['user', 'assistant', 'others'] })";

  const ctx = await setupTest([
    { text: 'In May.' },
    { toolUses: [{ name: 'execute', input: { code } }] },
    { text: 'Done.' },
  ]);

  await ctx.act('conversation.post', { text: 'When do I sow marrows?' });
  await ctx.waitForReply('In May.');
  await ctx.act('tasks.create', { name: 'Peas', brief: 'Say when to sow peas.' });

  const read = await ctx.waitForResult(3);

  expect({
    isOwn: read.includes('Say when to sow peas.'),
    isConversation: read.includes('When do I sow marrows?'),
  }).toStrictEqual({ isOwn: true, isConversation: false });
});

test('it refuses a script of a task without ownNotes a fact about the assistant', async () => {
  const ctx = await setupTest([]);

  const source = await ctx.act('memory.remember', {
    text: 'The shed is painted green',
    subject: 'owner',
    gist: 'the colour of the shed',
    topic: 'Garden',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
  });

  const shortID = z.object({ shortID: z.string() }).parse(source).shortID;

  const input = {
    text: 'I answer too long',
    subject: 'self',
    gist: 'the length of answers',
    topic: 'Talk',
    sourceIDs: [shortID],
  };

  const code = `return nixie.memory.remember(${JSON.stringify(input)})`;

  ctx.script({ toolUses: [{ name: 'execute', input: { code } }] }, { text: 'Done.' });

  await ctx.act('tasks.create', { name: 'Peas', brief: 'Say when to sow peas.' });

  const read = await ctx.waitForResult(2);
  const recalled = await ctx.act('memory.recall', {});

  expect({ read, recalled }).toStrictEqual({
    read: expect.stringContaining('This task may not write notes about'),
    recalled: expect.objectContaining({ items: [expect.objectContaining({ shortID })] }),
  });
});

test('it lists what waits for you on the conversation and on its tasks, for a script that the conversation started', async () => {
  const ctx = await setupTest([
    { toolUses: [{ name: 'notebook_write', input: { title: 'Peas', body: 'In May.' } }] },
    { text: 'The task waits.' },
    { toolUses: [{ name: 'notebook_write', input: { title: 'Marrows', body: 'In May.' } }] },
    { toolUses: [{ name: 'execute', input: { code: 'return nixie.proposals.list({})' } }] },
    { text: 'Two wait.' },
  ]);

  await ctx.writeRule('ask', 'notebook.write');
  await ctx.act('tasks.create', { name: 'Pea watch', brief: 'Note when to sow peas.' });
  await ctx.waitForRequest(2);
  await ctx.act('conversation.post', { text: 'Note the marrows, and say what waits.' });

  const listed = await ctx.waitForResult(5);

  expect(listed.match(/"task":(?:null|"[^"]*")/gu)).toIncludeSameMembers([
    '"task":null',
    '"task":"Pea watch"',
  ]);
});

test.each([
  {
    title: 'the full read',
    code: "return nixie.skills.read({ name: 'garden' })",
    notes: 1,
    instructions: true,
    replay: 'guest',
  },
  {
    title: 'a wrapped read',
    code: "return { results: [await nixie.skills.read({ name: 'garden' })] }",
    notes: 1,
    instructions: true,
    replay: 'inline',
  },
  {
    title: 'a read inside a wrapper named skill',
    code: "return { kind: 'skill', results: [await nixie.skills.read({ name: 'garden' })] }",
    notes: 1,
    instructions: true,
    replay: 'inline',
  },
  {
    title: 'the instructions',
    code: "return (await nixie.skills.read({ name: 'garden' })).text",
    notes: 1,
    instructions: true,
    replay: 'inline',
  },
  {
    title: 'a discarded read',
    code: "await nixie.skills.read({ name: 'garden' }); return null",
    notes: 0,
    instructions: false,
    replay: 'inline',
  },
  {
    title: 'a shortened read',
    code: "const read = await nixie.skills.read({ name: 'garden' }); return { ...read, text: read.text.slice(0, 4) }",
    notes: 0,
    instructions: false,
    replay: 'inline',
  },
  {
    title: 'a forged marker',
    code: "return { shownItems: ['skills:garden@1'] }",
    notes: 0,
    instructions: false,
    replay: 'inline',
  },
  {
    title: 'the exact words without a read',
    code: String.raw`return 'Name each bed.\n'`,
    notes: 0,
    instructions: true,
    replay: 'inline',
  },
  {
    title: 'a miss',
    code: "return nixie.skills.read({ name: 'missing' })",
    notes: 0,
    instructions: false,
    replay: 'inline',
  },
  {
    title: 'a file',
    code: "return nixie.skills.read({ name: 'garden', path: 'beds.md' })",
    notes: 0,
    instructions: true,
    replay: 'inline',
  },
  {
    title: 'a different version',
    code: "const read = await nixie.skills.read({ name: 'garden' }); return { ...read, version: 'stale' }",
    notes: 0,
    instructions: true,
    replay: 'inline',
  },
] as const)('it checks the next script after returning $title', async (row) => {
  const write = "return nixie.notebook.write({ title: 'Peas', body: 'In May.' })";

  const ctx = await setupTest(
    [
      { toolUses: [{ name: 'execute', input: { code: row.code } }] },
      { toolUses: [{ name: 'execute', input: { code: write } }] },
      { text: 'Finished.' },
    ],
    row.replay,
  );

  await ctx.act('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Keeps notes.\ncovered-tools: [notebook_write]\n---\nName each bed.\n',
      },
      { path: 'beds.md', text: 'Name each bed.\n' },
    ],
  });

  await ctx.act('conversation.post', { text: 'Note the peas.' });
  await ctx.waitForReply('Finished.');

  const notes = await ctx.readNotes('Peas');
  const first = await ctx.waitForResult(2);
  const second = await ctx.waitForResult(3);

  expect({
    instructions: first.includes('Name each bed.'),
    returned: first.includes('"state":"returned"'),
    gated: second.startsWith('Nothing of this script ran.'),
    notes: notes.length,
  }).toStrictEqual({
    instructions: row.instructions,
    returned: true,
    gated: row.notes === 0,
    notes: row.notes,
  });
});

test('it runs no script until the model has read the skill that covers a tool the script calls', async () => {
  const code = "return nixie.notebook.write({ title: 'Peas', body: 'In May.' })";

  const ctx = await setupTest([
    { toolUses: [{ name: 'execute', input: { code } }] },
    { toolUses: [{ name: 'execute', input: { code } }] },
    { text: 'Noted.' },
  ]);

  await ctx.act('skills.write', {
    name: 'garden',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: garden\ndescription: Keeps notes.\ncovered-tools: [notebook_write]\n---\nName each bed.\n',
      },
    ],
  });

  await ctx.act('conversation.post', { text: 'Note the peas.' });

  const stopped = await ctx.waitForResult(2);

  await ctx.waitForReply('Noted.');

  const after = await ctx.readNotes('Peas');

  expect({
    isScriptStopped: stopped.startsWith('Nothing of this script ran.'),
    isSkillShown: stopped.includes('Name each bed.'),
    after: after.length,
  }).toStrictEqual({ isScriptStopped: true, isSkillShown: true, after: 1 });
});

test('it proposes rules for a repeating task that let it stop the scripts it may run', async () => {
  const ctx = await setupTest([]);

  const made = await ctx.act('tasks.create', {
    name: 'Sums',
    brief: 'Add up the beds.',
    actions: ['scripts.run'],
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['14:00'] } } },
    },
  });

  expect(JSON.stringify(made)).toContain('scripts.stop');
});

test('it starts a script with no card under the starter rules, and asks once for the one change it makes', async () => {
  const ctx = await setupTest([
    {
      toolUses: [
        { name: 'execute', input: { code: "return nixie.post.send({ to: 'the allotment' })" } },
      ],
    },
    { text: 'I asked you.' },
  ]);

  await ctx.act('conversation.post', { text: 'Post the seeds to the allotment.' });
  await ctx.waitForReply('I asked you.');

  const cards = await ctx.listQuestions();

  const before = [...ctx.office.sent];

  await ctx.answer('approve');

  await waitFor(() => {
    expect(ctx.office.sent).toStrictEqual(['the allotment']);
  });

  expect({ cards: cards.map((card) => card.operation), before }).toStrictEqual({
    cards: ['post.send'],
    before: [],
  });
});

test.each([
  { ruling: 'deny', operation: 'scripts.run', cards: [], result: /refuse/u },
  { ruling: 'ask', operation: 'scripts.run', cards: ['scripts.run'], result: /Waiting/u },
  {
    ruling: 'deny',
    operation: 'notebook.write',
    cards: [],
    result: /"operation":"notebook.write","became":"denied"/u,
  },
] as const)('it keeps your $ruling rule on $operation when a script writes a note', async (row) => {
  const ctx = await setupTest([
    {
      toolUses: [
        {
          name: 'execute',
          input: { code: "return nixie.notebook.write({ title: 'Peas', body: 'In March.' })" },
        },
      ],
    },
    { text: 'I tried.' },
  ]);

  await ctx.writeRule(row.ruling, row.operation);
  await ctx.act('conversation.post', { text: 'Note when I sow peas.' });
  await ctx.waitForReply('I tried.');

  const cards = await ctx.listQuestions();
  const notes = await ctx.readNotes('peas');

  expect({
    cards: cards.map((card) => card.operation),
    notes,
    result: ctx.readResults(),
  }).toStrictEqual({
    cards: [...row.cards],
    notes: [],
    result: [expect.stringMatching(row.result)],
  });
});

test.each([
  ['a regular tool', { name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.' } }],
  [
    'a script',
    {
      name: 'execute',
      input: { code: "return nixie.tasks.create({ name: 'Sow', brief: 'Sow peas.' })" },
    },
  ],
])(
  'it starts no task that another task creates through %s until you approve, under your ask rule',
  async (_way, toolUse) => {
    const ctx = await setupTest([]);

    ctx.script(
      { toolUses: [toolUse], when: ctx.isFor('Garden') },
      { text: 'I asked for it.', when: ctx.isFor('Garden') },
      { text: 'It started.', when: ctx.isFor('Garden') },
      { text: 'It is over.', when: ctx.isFor('Garden') },
      { text: 'Sown.', when: ctx.isFor('Sow') },
    );

    await ctx.writeRule('ask', 'tasks.create');

    await ctx.act('tasks.create', {
      name: 'Garden',
      brief: 'Do the garden.',
      actions: ['scripts.run', 'tasks.create'],
    });

    const cards = await waitFor(async () => {
      const open = await ctx.listQuestions();

      expect(open).toHaveLength(1);

      return open.map((card) => card.operation);
    });

    const before = await ctx.readTaskNames();

    await ctx.answer('approve');

    await waitFor(async () => {
      const names = await ctx.readTaskNames();

      expect(names).toIncludeSameMembers(['Garden', 'Sow']);
    });

    expect({ cards, before }).toStrictEqual({ cards: ['tasks.create'], before: ['Garden'] });
  },
);

test.each([
  ['a regular tool', { name: 'tasks_create', input: { name: 'Sow', brief: 'Sow peas.' } }],
  [
    'a script',
    {
      name: 'execute',
      input: { code: "return nixie.tasks.create({ name: 'Sow', brief: 'Sow peas.' })" },
    },
  ],
])(
  'it starts no task that another task creates through %s under your rule that refuses it',
  async (_way, toolUse) => {
    const ctx = await setupTest([{ toolUses: [toolUse] }, { text: 'I tried.' }]);

    await ctx.writeRule('deny', 'tasks.create');

    await ctx.act('tasks.create', {
      name: 'Garden',
      brief: 'Do the garden.',
      actions: ['scripts.run', 'tasks.create'],
    });

    const result = await ctx.waitForResult(2);

    expect({ result, tasks: await ctx.readTaskNames() }).toStrictEqual({
      result: expect.stringMatching(/refuses|denied/u),
      tasks: ['Garden'],
    });
  },
);

test('it gives the script of a task only what the task was given', async () => {
  const ctx = await setupTest([
    {
      toolUses: [
        {
          name: 'execute',
          input: { code: "return nixie.notebook.write({ title: 'Peas', body: 'In March.' })" },
        },
        { name: 'execute', input: { code: "return nixie.notebook.find({ query: 'peas' })" } },
      ],
    },
    { text: 'None.' },
  ]);

  await ctx.act('tasks.create', {
    name: 'Peas',
    brief: 'Look for peas.',
    actions: ['scripts.run', 'notebook.find'],
  });

  await ctx.waitForRequest(2);

  const notes = await ctx.readNotes('peas');

  // The task goes on after its answer, so a later request may be here by now.
  const [written, found] = ctx.readResults(2);

  expect({ notes, written, found }).toStrictEqual({
    notes: [],
    written: expect.stringContaining("nixie.notebook.write on line 1, which nixie doesn't have"),
    found: expect.stringContaining('"operation":"notebook.find","became":"done"'),
  });
});

test('it holds a script that outlives its check to what the check had', async () => {
  const ctx = await setupTest([], 'inline');

  const posted = 'See to the peas.';
  const taskName = 'Audit the day';
  const brief = 'Count the beds.';

  // What each thread was offered, by whose turn it was.
  const offered = new Map<string, readonly string[]>();

  // Only the main chat was sent the words, and only the later check its brief.
  const pickAsker = (request: ModelRequest) => {
    const isSent = (words: string) =>
      request.messages.some((message) => message.role === 'user' && message.text.includes(words));

    const others = isSent(posted) ? 'main' : 'check';
    const threads = isSent(brief) ? 'later check' : others;

    return request.system.includes(taskName) ? 'task' : threads;
  };

  const isOf = (asker: string) => (request: ModelRequest) => {
    const isAsker = pickAsker(request) === asker;
    const names = request.tools.map((tool) => tool.name).toSorted();

    offered.set(pickAsker(request), names);

    return isAsker;
  };

  await ctx.writeRule('allow', 'post.send');

  ctx.script(
    {
      when: isOf('main'),
      toolUses: [
        {
          name: 'threads_create',
          input: {
            message: 'Plan the beds.',
            tools: ['execute', 'post_send', 'tasks_create', 'threads_create'],
            returnOn: 'none',
          },
        },
      ],
    },
    { when: isOf('main'), text: 'I started a check.' },
    {
      when: isOf('check'),
      toolUses: [
        {
          name: 'execute',
          input: {
            code: `await nixie.post.send({ to: 'the allotment' });
              await nixie.tasks.create({ name: '${taskName}', brief: 'Say how it went.' });
              await nixie.threads.create({ message: '${brief}', returnOn: 'none' });`,
          },
        },
      ],
    },
    { when: isOf('check'), text: 'The seeds are on their way.' },
    { when: isOf('task'), text: 'It went well.' },
    { when: isOf('later check'), text: 'Three beds.' },
  );

  await ctx.act('conversation.post', { text: posted });

  await waitFor(() => {
    expect(ctx.office.sent).toHaveLength(1);
  });

  // the time that a turn waits for a script
  ctx.clock.advance(30_000);

  await waitFor(async () => {
    const listed = await ctx.act('conversation.find', { originThreadID: 'conversation' });

    expect(listed).toMatchObject({ items: [{ state: 'finished' }] });
  });

  ctx.office.answer('receipt 14');

  await waitFor(() => {
    expect([...offered.keys()]).toIncludeAllMembers(['task', 'later check']);
  });

  const execute = ['execute', 'execute_result', 'execute_stop'];

  expect({ task: offered.get('task'), check: offered.get('later check') }).toStrictEqual({
    task: [
      ...execute,
      'post_send',
      'proposals_withdraw',
      'results_read',
      'tasks_message',
      'time_now',
      'turn_end_silently',
    ],
    check: offered.get('check'),
  });
});

test("it lets a check list and take back its own proposal over a restart, and not the main chat's", async () => {
  const ctx = await setupTest([], 'inline');

  const posted = 'See to the peas.';

  // Only the main chat was sent the words.
  const isCheck = (request: ModelRequest) =>
    !request.messages.some((message) => message.role === 'user' && message.text.includes(posted));

  const isMain = (request: ModelRequest) => !isCheck(request);

  await ctx.writeRule('ask', 'notebook.write');

  ctx.script(
    {
      when: isMain,
      toolUses: [{ name: 'notebook_write', input: { title: 'Main peas', body: 'Sow.' } }],
    },
    {
      when: isMain,
      toolUses: [
        {
          name: 'threads_create',
          input: {
            message: 'Plan the beds.',
            tools: ['notebook_write', 'proposals_list', 'proposals_withdraw'],
            returnOn: 'none',
          },
        },
      ],
    },
    { when: isMain, text: 'I asked you.' },
    {
      when: isCheck,
      toolUses: [{ name: 'notebook_write', input: { title: 'Check beds', body: 'Sow.' } }],
    },
    { when: isCheck, text: 'I wait for you.' },
  );

  await ctx.act('conversation.post', { text: posted });
  await ctx.waitForRequest(5);

  const asked = await waitFor(async () => {
    const open = await ctx.listQuestions();

    expect(open).toHaveLength(2);

    return open;
  });

  const listed = await ctx.act('conversation.find', { originThreadID: 'conversation' });

  const item = z.object({ threadID: z.string() });
  const [thread] = z.object({ items: z.array(item) }).parse(listed).items;
  const [mainAsk, checkAsk] = asked.toSorted((one, other) => one.askedAtMs - other.askedAtMs);

  invariant(mainAsk !== undefined && checkAsk !== undefined, 'the chat and its check each asked');
  invariant(thread !== undefined, 'the check has a thread');

  await ctx.restart();

  ctx.script(
    { when: isCheck, toolUses: [{ name: 'proposals_list', input: {} }] },
    {
      when: isCheck,
      toolUses: [{ name: 'proposals_withdraw', input: { proposalID: mainAsk.shortID } }],
    },
    {
      when: isCheck,
      toolUses: [{ name: 'proposals_withdraw', input: { proposalID: checkAsk.shortID } }],
    },
    { when: isCheck, text: 'I took mine back.' },
  );

  await ctx.act('conversation.send', { threadID: thread.threadID, message: 'Drop your plan.' });
  await ctx.waitForRequest(9);

  const left = await ctx.listQuestions();

  const [, list, others, own] = ctx.readResults();

  expect({ list, others, own, left: left.map((question) => question.shortID) }).toStrictEqual({
    list: expect.stringContaining(`"shortID":"${checkAsk.shortID}"`),
    others: 'You have no proposal with that ID.',
    own: expect.stringContaining('withdrawn'),
    left: [mainAsk.shortID],
  });

  expect(list).not.toContain(mainAsk.shortID);
});
