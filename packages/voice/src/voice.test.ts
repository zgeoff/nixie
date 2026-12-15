import { expect, test } from 'bun:test';
import { assemble, feature, operation } from '@heynixie/core';
import type { Decision, Evaluate, Policy } from '@heynixie/core';
import { z } from 'zod';
import { openFakeSpeech } from './fake-speech.ts';
import type { CallReport } from './types.ts';
import { voice } from './voice.ts';

async function setupTest() {
  // stands in for the evaluator: a program is a JSON list of [path, input] calls through the bridge
  const programSteps = z.array(z.tuple([z.string(), z.unknown()]));

  const evaluateSteps: Evaluate = async (code, bridge) => {
    const parsed: unknown = JSON.parse(code);
    const steps = programSteps.parse(parsed);
    let result: unknown;

    for (const [path, input] of steps) {
      result = await bridge.call(path, input);
    }

    return result;
  };

  const speech = await openFakeSpeech();

  const calls = voice(speech);
  const cropInput = z.object({ crop: z.string() });

  const find = operation({
    help: 'Find a seed packet by crop',
    example: { crop: 'kale' },
    input: cropInput,
    output: z.array(z.string()),
    run: (input) => (input.crop === 'kale' ? ['Kale, Lacinato'] : []),
  });

  const seeds = feature('seeds', 'Look up seed packets', { find });
  const rules: Record<string, Decision> = { 'voice.ring': 'ask' };
  const policy: Policy = (attempt) => rules[attempt.operation] ?? 'allow';
  const app = assemble({ policy, features: [seeds, calls], evaluate: evaluateSteps });

  const stop = new AbortController();
  const reports = new Map<string, Promise<CallReport>>();

  const answering = calls.listen((call) => {
    const scoped = app.forActor({ id: call.id, role: 'call' }, ['seeds.find', 'voice.hangUp']);
    const report = call.talk(scoped.execute, stop.signal);

    reports.set(call.id, report);

    return report;
  }, stop.signal);

  const owner = app.forActor({ id: 'owner', role: 'owner' });

  return {
    app,
    stop,
    speech,
    answering,
    owner,
    program: (...steps: [string, unknown][]) => JSON.stringify(steps),
    trail: (actor: string) =>
      app.owner.activity({ actor }).map((entry) => `${entry.operation}:${entry.outcome}`),
    ring: async (from: string, programs: string[]) => {
      const line = speech.ring(from, programs);
      const report = reports.get(line.id);

      const transcript = await line.done;

      return { id: line.id, transcript, report: await report };
    },
  };
}

test('it runs an unrelated operation on a call and then hangs up its own line', async () => {
  const ctx = await setupTest();

  const line = await ctx.ring('+15550111', [
    ctx.program(['seeds.find', { crop: 'kale' }], ['voice.hangUp', {}]),
    ctx.program(['seeds.find', { crop: 'beet' }]),
  ]);

  expect(line.transcript.end).toBe('assistant');
  expect(line.report?.runs.map((run) => run.kind)).toStrictEqual(['stopped']);
  expect(ctx.answering.close()).resolves.toBeUndefined();
  expect(ctx.trail(line.id)).toStrictEqual(['seeds.find:done', 'voice.hangUp:done']);
});

test('it keeps ring out of a call, both in describe and when the call guesses the name', async () => {
  const ctx = await setupTest();

  const named = z.object({ name: z.string() });
  const description = z.object({ summary: z.string(), operations: z.array(named) });

  const line = await ctx.ring('+15550112', [
    ctx.program(['describe', 'voice']),
    ctx.program(['voice.ring', { to: '+15550199' }]),
  ]);

  const activity = ctx.app.owner.activity({ actor: line.id });
  const describeResult = activity[0]?.result;
  const described = description.parse(describeResult);

  expect(ctx.trail(line.id)).toStrictEqual(['describe:done', 'voice.ring:failed']);
  expect(described.summary).toBe('Phone calls');
  expect(described.operations.map((item) => item.name)).toStrictEqual(['hangUp']);
  expect(JSON.stringify(describeResult)).not.toMatch(/\bring\b/iu);
  expect(ctx.speech.dialed).toStrictEqual([]);
  expect(ctx.app.owner.pending()).toStrictEqual([]);
});

test('it refuses to let a call hang up a different call', async () => {
  const ctx = await setupTest();

  const other = ctx.speech.ring('+15550113', [ctx.program(['seeds.find', { crop: 'kale' }])]);

  const line = await ctx.ring('+15550114', [ctx.program(['voice.hangUp', { call: other.id }])]);
  const otherTranscript = await other.done;

  expect(ctx.trail(line.id)).toStrictEqual(['voice.hangUp:failed']);
  expect(otherTranscript.end).toBe('caller');
});

test('it fails hangUp for an actor that is not on a call', async () => {
  const ctx = await setupTest();
  const run = await ctx.owner.run((api) => api.voice.hangUp({}));

  expect(run.kind).toBe('stopped');
  expect(ctx.trail('owner')).toStrictEqual(['voice.hangUp:failed']);
});

test('it holds ring for the owner and dials once after two approvals', async () => {
  const ctx = await setupTest();
  const run = await ctx.owner.run((api) => api.voice.ring({ to: '+15550120' }));

  const pending = ctx.app.owner.pending();

  for (const step of pending) {
    await ctx.app.owner.answer(step.id, 'approve');
    await ctx.app.owner.answer(step.id, 'approve');
  }

  expect(run.kind).toBe('held');
  expect(pending).toHaveLength(1);
  expect(ctx.speech.dialed).toStrictEqual(['+15550120']);
});

test('it takes no more calls once the listener closes', async () => {
  const ctx = await setupTest();

  await ctx.answering.close();

  expect(() => ctx.speech.ring('+15550130', [])).toThrow('fake speech is not answering');
});

test('it ends a live line as stopped when speech closes', async () => {
  const ctx = await setupTest();

  const line = ctx.speech.ring('+15550131', [ctx.program(['seeds.find', { crop: 'kale' }])]);

  await ctx.speech.close();

  const transcript = await line.done;

  expect(transcript.end).toBe('stopped');
});

test('it refuses every later step once a call hangs up', async () => {
  const ctx = await setupTest();

  const line = await ctx.ring('+15550132', [
    ctx.program(['voice.hangUp', {}], ['seeds.find', { crop: 'kale' }]),
  ]);

  expect(ctx.trail(line.id)).toStrictEqual(['voice.hangUp:done']);
  expect(line.transcript.said).toStrictEqual([]);
});

test('it fails a held ring that the owner approves after speech closes', async () => {
  const ctx = await setupTest();

  await ctx.owner.run((api) => api.voice.ring({ to: '+15550133' }));

  const [held] = ctx.app.owner.pending();

  await ctx.speech.close();

  const answer = held === undefined ? undefined : await ctx.app.owner.answer(held.id, 'approve');

  expect(answer).toMatchObject({ kind: 'settled', receipt: { outcome: 'failed' } });
  expect(ctx.speech.dialed).toStrictEqual([]);
});

test('it stops waiting for a caller who never speaks once the call is stopped', async () => {
  const ctx = await setupTest();

  const silent = Promise.withResolvers<string | undefined>();
  const answered = Promise.withResolvers<CallReport>();

  const stop = new AbortController();

  const calls = voice({
    ...ctx.speech,
    answer: (onLine) => {
      onLine({
        id: 'line-silent',
        next: () => silent.promise,
        say: () => {},
        ended: () => {},
      });

      return { close: () => {} };
    },
    hangUp: () => Promise.resolve(true),
  });

  calls.listen((call) => {
    const report = call.talk(ctx.owner.execute, stop.signal);

    answered.resolve(report);

    return report;
  }, stop.signal);

  stop.abort();

  const report = await answered.promise;

  expect(report).toStrictEqual({ call: 'line-silent', runs: [], end: 'stopped' });
});

test('it reports a failed call when the listener closes', async () => {
  const ctx = await setupTest();

  const calls = voice(ctx.speech);

  const failing = new Error('call setup failed');

  await ctx.answering.close();

  const answering = calls.listen(() => Promise.reject(failing), ctx.stop.signal);
  const line = ctx.speech.ring('+15550134', [ctx.program(['seeds.find', { crop: 'kale' }])]);

  const transcript = await line.done;

  expect(transcript.end).toBe('stopped');
  expect(answering.close()).rejects.toThrow(new AggregateError([failing], 'voice calls failed'));
});

test('it waits for a slow hang-up and reports its failure when the listener closes', async () => {
  const ctx = await setupTest();

  const failing = new Error('line would not drop');

  const release = Promise.withResolvers<void>();
  const hangingUp = Promise.withResolvers<void>();
  const events: string[] = [];

  const calls = voice({
    ...ctx.speech,
    hangUp: async () => {
      hangingUp.resolve();

      await release.promise;

      events.push('hang-up failed');
      throw failing;
    },
  });

  await ctx.answering.close();

  const answering = calls.listen(() => Promise.resolve('talked'), ctx.stop.signal);

  void ctx.speech.ring('+15550135', []);

  await hangingUp.promise;

  const closing = Promise.allSettled([answering.close()]);

  events.push('close started');
  release.resolve();

  const [closed] = await closing;

  expect({ closed, events }).toStrictEqual({
    closed: { status: 'rejected', reason: new AggregateError([failing], 'voice calls failed') },
    events: ['close started', 'hang-up failed'],
  });
});
