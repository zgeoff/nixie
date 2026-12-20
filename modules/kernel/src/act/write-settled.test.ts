import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionResult } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const pair = kit.operation({
    description: 'Pairs a watering timer and returns its token.',
    input: z.object({ code: z.string(), timer: z.string() }),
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
    scrubText: (text) => text.replaceAll('hose-key-77', '[cut]'),
    policy: (_wired, input) => {
      if (input.operation === 'garden.pair' && JSON.stringify(input.input).includes('held')) {
        return Promise.resolve({
          kind: 'ask',
          reason: { text: 'ask before pairing', credits: [] },
        });
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  return {
    ...testHost,
    pair: (code: string, timer: string) =>
      testHost.capability().act('garden.pair', { code, timer }),
    stamp: () => testHost.capability().act('garden.stamp', {}),
    note: (text: string) => testHost.capability().act('garden.note', { text }),
    pairOnce: (code: string, timer: string) =>
      testHost.capability().act('garden.pair', { code, timer }, { once: 'thread-1/call-1' }),
    readDigest: (text: string) =>
      testHost.write(garden, (tx) => Promise.resolve(tx.fingerprint(text))),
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

test('it returns secret output whole and keeps only its digest', async () => {
  const ctx = await setupTest();
  const result = await ctx.pair('4417', 'north');
  const payloads = await ctx.readPayloads(result);
  const digest = await ctx.readDigest('token-4417');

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
        value: { token: digest, timer: 'north' },
        sources: [],
      },
    },
  });
});

test('it keeps only the digest of a secret input field', async () => {
  const ctx = await setupTest();
  const result = await ctx.pair('4417', 'north');
  const payloads = await ctx.readPayloads(result);
  const digest = await ctx.readDigest('4417');

  expect(payloads.started).toStrictEqual({
    kind: 'present',
    payload: expect.objectContaining({ input: { code: digest, timer: 'north' } }),
  });
});

test('it answers a repeat of a secret output under its key as failed, since nixie keeps only its digest', async () => {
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

test('it refuses to hold an operation with secret input for an answer, and raises no question', async () => {
  const ctx = await setupTest();
  const result = await ctx.pair('4417', 'held');
  const listed = await ctx.listQuestions();

  expect({ result, listed }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason:
        'garden.pair takes secret input that nixie does not keep, so it cannot wait for an answer',
    },
    listed: { kind: 'done', actionID: expect.any(String), value: [], sources: [] },
  });
});

test('it answers a repeat under its key of an operation that keeps no result as failed', async () => {
  const ctx = await setupTest();

  await ctx.listQuestionsOnce();

  const repeat = await ctx.listQuestionsOnce();

  expect(repeat).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'nixie keeps no result of this action',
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
