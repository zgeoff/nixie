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

  const garden = kit.feature({ operations: { 'garden.pair': pair } });

  const testHost = await startTestHost({
    features: [garden],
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
    pairFromScript: (code: string, timer: string) =>
      testHost
        .capability()
        .act(
          'garden.pair',
          { code, timer },
          { journal: { toolUseID: 'tool-1', operation: 'garden.pair', count: 1 } },
        ),
    readDigest: (text: string) =>
      testHost.write(garden, (tx) => Promise.resolve(tx.fingerprint(text))),
    readPayloads: (result: ActionResult) => {
      invariant('actionID' in result, 'only a recorded action has records');

      return testHost.readActionPayloads(result.actionID);
    },
    listQuestionsFromScript: () =>
      testHost
        .capability()
        .act(
          'kernel.questions',
          { state: 'open' },
          { journal: { toolUseID: 'tool-2', operation: 'kernel.questions', count: 1 } },
        ),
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

test('it refuses a script call to an operation with secret output', async () => {
  const ctx = await setupTest();
  const result = await ctx.pairFromScript('4417', 'north');

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: [], message: 'garden.pair keeps secret output, so a script cannot call it' }],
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

test('it refuses a script call to an operation that keeps no result', async () => {
  const ctx = await setupTest();
  const result = await ctx.listQuestionsFromScript();

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: [], message: 'kernel.questions keeps no result, so a script cannot call it' }],
  });
});
