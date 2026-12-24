import { expect, test } from 'bun:test';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

function setupTest(options: GardenOptions = {}) {
  return startGarden(options);
}

test('it reads each call of the open turn, oldest first, with what the model read', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] });

  const reply = ctx.scriptHeld({ text: 'Done.' });

  await ctx.say('Dig the north bed.');

  await reply.entered;

  const read = await ctx.readCalls({ threadID: 'bed', limit: 10, turn: 'open' });

  reply.release();

  await ctx.settle();

  expect(read).toStrictEqual({
    turn: {
      turnID: expect.toBeString(),
      startedAtMs: expect.toBeNumber(),
      startedSeq: expect.toBeNumber(),
    },
    calls: [
      {
        seq: expect.toBeNumber(),
        turnID: read.turn?.turnID ?? '',
        atMs: expect.toBeNumber(),
        name: 'garden_dig',
        actionID: expect.toBeString(),
        outcome: 'done',
        isPrivate: false,
        input: '{"bed":"north"}',
        result: expect.toInclude('The north bed is dug.'),
      },
    ],
  });
});

test('it reads the newest calls of an open turn, and the oldest between two places in the log', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { toolUses: [{ name: 'garden_dig', input: { bed: 'south' } }] },
  );

  const reply = ctx.scriptHeld({ text: 'Done.' });

  await ctx.say('Dig both.');

  await reply.entered;

  const open = await ctx.readCalls({ threadID: 'bed', limit: 1, turn: 'open' });

  const between = await ctx.readCalls({
    threadID: 'bed',
    limit: 1,
    fromSeq: 0,
    toSeq: open.calls[0]?.seq ?? 0,
  });

  reply.release();

  await ctx.settle();

  expect([open, between].map((read) => read.calls.map((call) => call.input))).toStrictEqual([
    ['{"bed":"south"}'],
    ['{"bed":"north"}'],
  ]);
});

test('it finds a call whose result alone lies between the two places', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Done.' });

  await ctx.say('Dig it.');
  await ctx.settle();

  const whole = await ctx.readCalls({ threadID: 'bed', limit: 10, fromSeq: 0, toSeq: 10_000 });

  const late = await ctx.readCalls({
    threadID: 'bed',
    limit: 10,
    fromSeq: (whole.calls[0]?.seq ?? 0) + 1,
    toSeq: 10_000,
  });

  expect(late.calls).toStrictEqual(whole.calls);
});

test('it reads the words of a later call whose provider gave it the ID of a private one', async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'diary_write',
        description: 'Writes in the diary.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'done',
          text: 'Saved.',
          isError: false,
          sources: [],
          isPrivate: true,
        }),
      },
    ],
  });

  ctx.script(
    { toolUses: [{ id: 'use-1', name: 'diary_write', input: { text: 'the key' } }] },
    { text: 'Kept.' },
    { toolUses: [{ id: 'use-1', name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Done.' },
  );

  await ctx.say('Keep a secret.');
  await ctx.settle();
  await ctx.say('Dig north.');
  await ctx.settle();

  const read = await ctx.readCalls({ threadID: 'bed', limit: 10, fromSeq: 0, toSeq: 10_000 });

  expect(read.calls.map((call) => call.input)).toStrictEqual([null, '{"bed":"north"}']);
});

test('it has no open turn once the transcript was erased before its first request', async () => {
  const ctx = await setupTest();

  ctx.model.isAllowed = false;

  await ctx.say('Dig it.');
  await ctx.settle();

  const before = await ctx.readCalls({ threadID: 'bed', limit: 10, turn: 'open' });

  await ctx.eraseTranscript('bed');

  const after = await ctx.readCalls({ threadID: 'bed', limit: 10, turn: 'open' });

  expect([before.turn === null, after.turn === null]).toStrictEqual([false, true]);
});

test('it finds the one call that began an action, and has no turn once the turn is over', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { toolUses: [{ name: 'garden_dig', input: { bed: 'south' } }] },
    { text: 'Done.' },
  );

  await ctx.say('Dig both.');
  await ctx.settle();

  const all = await ctx.readCalls({ threadID: 'bed', limit: 10, fromSeq: 0, toSeq: 10_000 });

  const read = await ctx.readCalls({
    threadID: 'bed',
    limit: 10,
    actionID: all.calls[1]?.actionID ?? '',
  });

  expect(read).toStrictEqual({ turn: null, calls: all.calls.slice(1) });
});

test('it cuts a known secret out of the input and the result while both are whole', async () => {
  const ctx = await setupTest({ secret: 'marked"town' });

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'marked"town' } }] },
    { text: 'Done.' },
  );

  await ctx.say('Dig it.');
  await ctx.settle();

  const read = await ctx.readCalls({ threadID: 'bed', limit: 10, fromSeq: 0, toSeq: 10_000 });

  expect(read.calls.map((call) => [call.input, call.result])).toStrictEqual([
    ['{"bed":"[secret]"}', expect.toInclude('The [secret] bed is dug.')],
  ]);
});

test('it keeps the name and outcome of a call whose words were forgotten', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Done.' });

  await ctx.say('Dig it.');
  await ctx.settle();

  const before = await ctx.readCalls({ threadID: 'bed', limit: 10, fromSeq: 0, toSeq: 10_000 });

  await ctx.forgetAction(before.calls[0]?.actionID ?? '');
  await ctx.settle();

  const after = await ctx.readCalls({ threadID: 'bed', limit: 10, fromSeq: 0, toSeq: 10_000 });

  expect(
    after.calls.map((call) => [call.name, call.outcome, call.input, call.result]),
  ).toStrictEqual([['garden_dig', 'done', null, null]]);
});

test('it reads no calls and no transcript of a thread whose transcript was erased', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Done.' });

  await ctx.say('Dig it.');
  await ctx.settle();
  await ctx.eraseTranscript('bed');

  expect({
    read: await ctx.readCalls({ threadID: 'bed', limit: 10, fromSeq: 0, toSeq: 10_000 }),
    transcript: await ctx.readTranscriptRef('bed'),
    model: await ctx.readThreadModel('bed'),
    turns: await ctx.readTurns(),
  }).toStrictEqual({
    read: { turn: null, calls: [] },
    transcript: null,
    model: null,
    turns: expect.toContainEntry(['value', []]),
  });
});

test('it names the newest transcript of the thread that asked, and changes with each opening', async () => {
  const ctx = await setupTest();
  const none = await ctx.readTranscriptRef('bed');

  ctx.script({ text: 'Hello.' }, { text: 'Hello again.' });

  await ctx.say('Hi.');
  await ctx.settle();

  const first = await ctx.readTranscriptRef('bed');

  await ctx.startFresh();
  await ctx.say('Hi again.');
  await ctx.settle();

  const second = await ctx.readTranscriptRef('bed');

  expect({
    none,
    first,
    isNew: second?.id !== first?.id && (second?.openedSeq ?? 0) > (first?.openedSeq ?? 0),
    unasked: await ctx.readTranscriptRef(null),
    model: await ctx.readThreadModel('bed'),
    models: [
      await ctx.readThreadModel('bed', first?.openedSeq),
      await ctx.readThreadModel('bed', second?.openedSeq),
    ],
  }).toStrictEqual({
    none: null,
    first: { id: expect.toBeString(), openedSeq: expect.toBeNumber() },
    isNew: true,
    unasked: null,
    model: { provider: 'greenhouse', model: 'greenhouse-1' },
    models: [null, { provider: 'greenhouse', model: 'greenhouse-1' }],
  });
});

test('it reads no words of a private call, nor of a call after it in the same turn', async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'diary_write',
        description: 'Writes in the diary.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'done',
          text: 'Saved: the key is in the boot.',
          isError: false,
          sources: [],
          isPrivate: true,
        }),
      },
    ],
  });

  ctx.script(
    { toolUses: [{ name: 'diary_write', input: { text: 'the key is in the boot' } }] },
    { toolUses: [{ name: 'garden_dig', input: { bed: 'by the boot' } }] },
    { text: 'Done.' },
  );

  await ctx.say('Keep a secret.');
  await ctx.settle();

  const read = await ctx.readCalls({ threadID: 'bed', limit: 10, fromSeq: 0, toSeq: 10_000 });

  expect(
    read.calls.map((call) => [call.name, call.outcome, call.isPrivate, call.input, call.result]),
  ).toStrictEqual([
    ['diary_write', 'done', true, null, null],
    ['garden_dig', 'done', false, null, null],
  ]);
});
