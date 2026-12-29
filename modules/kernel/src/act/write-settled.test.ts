import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildSubjectsService } from '../test-utils/build-subjects-service.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionResult } from '../types.ts';
import { ACTION_SECRET_HELD } from './constants.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const pair = kit.operation({
    description: 'Pairs a watering timer and returns its token.',
    input: z.object({ code: z.string().length(4), timer: z.string() }),
    output: z.object({ token: z.string(), timer: z.string() }),
    secret: { input: ['code'], output: ['token'] },
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Pair a timer.', fields: [] }),
    apply: (_tx, input) =>
      Promise.resolve(done({ token: `token-${input.code}`, timer: input.timer })),
  });

  const stamp = kit.operation({
    description: 'Stamps when the timer last ran.',
    input: z.object({}),
    output: z.object({ lastRan: z.date() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Stamp the timer.', fields: [] }),
    apply: () => Promise.resolve(done({ lastRan: new Date(5000) })),
  });

  const note = kit.operation({
    description: 'Notes what the timer said.',
    input: z.object({ text: z.string() }),
    output: z.object({ heard: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Note the timer.', fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ heard: input.text })),
  });

  const garden = kit.feature({
    operations: { 'garden.pair': pair, 'garden.stamp': stamp, 'garden.note': note },
  });

  const testHost = await startTestHost({
    features: [garden],
    services: [buildSubjectsService('bench', ['session'])],
    scrubText: (text) => text.replaceAll('hose-key-77', '[cut]'),
    policy: (_wired, input) => {
      if (
        input.operation === 'garden.pair' &&
        input.check.kind === 'new' &&
        JSON.stringify(input.input).includes('held')
      ) {
        return Promise.resolve({
          kind: 'ask',
          reason: { text: 'ask before pairing', credits: [] },
          expiresAtMs: 5000,
        });
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  const atBench = () =>
    testHost.capability(undefined, { cause: [{ type: 'bench.session', id: 'watering' }] });

  return {
    ...testHost,
    pair: (code: string, timer: string) => atBench().act('garden.pair', { code, timer }),
    withdraw: (proposalID: string) => atBench().act('kernel.withdraw', { proposalID }),
    stamp: () => testHost.capability().act('garden.stamp', {}),
    note: (text: string) => testHost.capability().act('garden.note', { text }),
    pairOnce: (code: string, timer: string) =>
      testHost.capability().act('garden.pair', { code, timer }, { once: 'thread-1/call-1' }),
    readPayloads: (result: ActionResult) => {
      invariant('actionID' in result, 'only a recorded action has records');

      return testHost.readActionPayloads(result.actionID);
    },
    listQuestionsOnce: () =>
      testHost.capability().act('kernel.questions', { state: 'open' }, { once: 'thread-1/call-2' }),
    listQuestions: () => testHost.capability().act('kernel.questions', { state: 'open' }),
    listQuestionsInspecting: () =>
      testHost
        .capability(undefined, { inspection: true })
        .act('kernel.questions', { state: 'open' }),
  };
}

test('it returns secret output whole, and keeps nothing of it', async () => {
  const ctx = await setupTest();
  const result = await ctx.pair('4417', 'north');
  const payloads = await ctx.readPayloads(result);

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { token: 'token-4417', timer: 'north' },
    sources: [],
  });

  expect(payloads.settled).toStrictEqual({
    kind: 'present',
    payload: {
      result: {
        kind: 'done',
        actionID: expect.any(String),
        value: { token: expect.stringMatching(/^nixie-keeps-no-copy/u), timer: 'north' },
        sources: [],
      },
    },
  });
});

test('it keeps a mark in place of a secret input field', async () => {
  const ctx = await setupTest();
  const result = await ctx.pair('4417', 'north');
  const payloads = await ctx.readPayloads(result);

  expect(payloads.started).toStrictEqual({
    kind: 'present',
    payload: expect.objectContaining({
      input: { code: expect.stringMatching(/^nixie-keeps-no-copy/u), timer: 'north' },
    }),
  });
});

test('it answers a repeat of a secret output under its key as failed, since nixie keeps none of it', async () => {
  const ctx = await setupTest();
  const first = await ctx.pairOnce('4417', 'north');
  const repeat = await ctx.pairOnce('4417', 'north');

  expect({ first: first.kind, repeat }).toStrictEqual({
    first: 'done',
    repeat: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'this ran, and nixie keeps no copy of its secret result',
    },
  });
});

test('it keeps only the kind of a kernel.questions result', async () => {
  const ctx = await setupTest();
  const result = await ctx.listQuestions();
  const payloads = await ctx.readPayloads(result);

  expect({ kind: result.kind, settled: payloads.settled }).toStrictEqual({
    kind: 'done',
    settled: { kind: 'present', payload: { kept: 'kind' } },
  });
});

test('it keeps only the routine mark of a routine kernel.questions read', async () => {
  const ctx = await setupTest();
  const result = await ctx.listQuestionsInspecting();
  const payloads = await ctx.readPayloads(result);

  expect({ kind: result.kind, settled: payloads.settled }).toStrictEqual({
    kind: 'done',
    settled: { kind: 'present', payload: { routine: true } },
  });
});

test('it passes the original short secret to the approved action after restarting and erases its held copy', async () => {
  const ctx = await setupTest();
  const asked = await ctx.pair('4417', 'held');

  invariant(asked.kind === 'asked', 'the policy asks before pairing');

  const restarted = await ctx.restart();

  const owner = restarted.capability();

  const listed = await owner.act('kernel.questions', { questionID: asked.questionID });

  const question = listed.kind === 'done' ? listed.value[0] : undefined;

  invariant(question?.description.kind === 'drawn', 'the held secret lets the card draw');

  const input = {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  };

  const approved = await owner.act('kernel.answer', input, { once: 'approval' });
  const replayed = await owner.act('kernel.answer', input, { once: 'approval' });

  invariant(approved.kind === 'done', 'the approval runs');

  const payloads = await restarted.readActionPayloads(approved.actionID);

  const settled = payloads.settled?.kind === 'present' ? payloads.settled.payload : null;

  expect({
    answer: approved.value,
    replayed,
    storedSecret: JSON.stringify(settled).includes('token-4417'),
    storedMarker: JSON.stringify(settled).includes('nixie-keeps-no-copy'),
    held: await restarted.readKindPayloads(ACTION_SECRET_HELD),
  }).toStrictEqual({
    answer: {
      kind: 'answered',
      result: {
        kind: 'done',
        actionID: asked.actionID,
        value: { token: 'token-4417', timer: 'held' },
        sources: [],
      },
    },
    replayed: {
      kind: 'failed',
      actionID: approved.actionID,
      reason: 'this ran, and nixie keeps no copy of its secret result',
    },
    storedSecret: false,
    storedMarker: true,
    held: [{ kind: 'erased', why: 'dropped', erasedAtMs: 0 }],
  });
});

test('it holds the secret only in the marked event while it waits for an answer', async () => {
  const ctx = await setupTest();
  const asked = await ctx.pair('4417', 'held');

  invariant(asked.kind === 'asked', 'the policy asks before pairing');

  const owner = ctx.capability();

  const record = await owner.act('kernel.result', { actionID: asked.actionID });
  const activity = await owner.act('kernel.activity', { actionID: asked.actionID });
  const events = await ctx.readOpenedLog();

  const held = events.find((event) => event.envelope.kind === ACTION_SECRET_HELD);

  expect({
    held: held?.envelope.clear,
    fields: held?.texts,
    otherEventsDiscloseIt: events.some(
      (event) => event !== held && JSON.stringify(event).includes('4417'),
    ),
    recordDisclosesIt: JSON.stringify(record).includes('4417'),
    activityDisclosesIt: JSON.stringify(activity).includes('4417'),
  }).toStrictEqual({
    held: { secret: true },
    fields: ['{"code":"4417"}'],
    otherEventsDiscloseIt: false,
    recordDisclosesIt: false,
    activityDisclosesIt: false,
  });
});

test('it keeps held input when the owner puts the question off', async () => {
  const ctx = await setupTest();
  const asked = await ctx.pair('4417', 'held');

  invariant(asked.kind === 'asked', 'the policy asks before pairing');

  const later = await ctx.capability().act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'later',
    laterUntilMs: 20_000,
    seenDescriptionVersion: null,
  });

  invariant(later.kind === 'done' && later.value.kind === 'later', 'the owner puts it off');

  const held = await ctx.readKindPayloads(ACTION_SECRET_HELD);

  expect(held).toStrictEqual([{ kind: 'present', payload: { code: '4417' } }]);
});

test('it erases held input when the owner rejects the question', async () => {
  const ctx = await setupTest();
  const asked = await ctx.pair('4417', 'held');

  invariant(asked.kind === 'asked', 'the policy asks before pairing');

  const rejected = await ctx.capability().act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  invariant(rejected.kind === 'done', 'the owner rejects the question');

  const held = await ctx.readKindPayloads(ACTION_SECRET_HELD);

  expect(held).toStrictEqual([{ kind: 'erased', why: 'dropped', erasedAtMs: 0 }]);
});

test('it erases held input when the question expires', async () => {
  const ctx = await setupTest();
  const asked = await ctx.pair('4417', 'held');

  invariant(asked.kind === 'asked', 'the policy asks before pairing');

  ctx.clock.advance(5001);

  await ctx.runWorker('kernel.due');

  const held = await ctx.readKindPayloads(ACTION_SECRET_HELD);

  expect(held).toStrictEqual([{ kind: 'erased', why: 'dropped', erasedAtMs: 5001 }]);
});

test('it erases held input when the asker withdraws the question', async () => {
  const ctx = await setupTest();
  const asked = await ctx.pair('4417', 'held');

  invariant(asked.kind === 'asked', 'the policy asks before pairing');

  const withdrawn = await ctx.withdraw(asked.shortID);

  invariant(withdrawn.kind === 'done', 'the asker can withdraw the question');

  const held = await ctx.readKindPayloads(ACTION_SECRET_HELD);

  expect(held).toStrictEqual([{ kind: 'erased', why: 'dropped', erasedAtMs: 0 }]);
});

test('it reads again for a repeat under its key of an operation that keeps no result', async () => {
  const ctx = await setupTest();

  await ctx.listQuestionsOnce();

  const repeat = await ctx.listQuestionsOnce();

  expect(repeat).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [],
    sources: [],
  });
});

test('it settles a result that holds a date as failed, with a scrubber set, and never as an empty object', async () => {
  const ctx = await setupTest();
  const stamped = await ctx.stamp();

  expect(stamped).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: expect.stringMatching(/^the result is not plain data/u),
  });
});

test('it scrubs the text of a result before the log keeps it', async () => {
  const ctx = await setupTest();
  const noted = await ctx.note('the hose takes hose-key-77');
  const payloads = await ctx.readPayloads(noted);

  expect({ noted, settled: payloads.settled }).toStrictEqual({
    noted: {
      kind: 'done',
      actionID: expect.any(String),
      value: { heard: 'the hose takes [cut]' },
      sources: [],
    },
    settled: {
      kind: 'present',
      payload: {
        result: {
          kind: 'done',
          actionID: expect.any(String),
          value: { heard: 'the hose takes [cut]' },
          sources: [],
        },
      },
    },
  });
});
