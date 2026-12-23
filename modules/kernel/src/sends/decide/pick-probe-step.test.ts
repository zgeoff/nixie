import { expect, test } from 'bun:test';
import type { ProbeResult } from '../../types.ts';
import type { ProbeFacts } from './pick-probe-step.ts';
import { pickProbeStep } from './pick-probe-step.ts';

function setupTest() {
  const lost: ProbeFacts = {
    retry: { kind: 'never' },
    isAnswered: false,
    isRestored: false,
    streak: 1,
    attempts: 1,
    tries: 5,
    keyFirstAttemptAtMs: 0,
    nowMs: 1000,
    isWorking: false,
    failedLooks: 0,
  };

  return { lost };
}

test.each([
  {
    name: 'ends a send that arrived',
    probe: { kind: 'landed', sent: 'm-1' },
    facts: {},
    step: { kind: 'done', sent: 'm-1' },
  },
  {
    name: 'sends a missing one again after the wait of a refusal, whatever its rule',
    probe: { kind: 'missing' },
    facts: { attempts: 2 },
    step: { kind: 'retry', atMs: 121_000 },
  },
  {
    name: 'ends a missing one with no try left as one that never went',
    probe: { kind: 'missing' },
    facts: { attempts: 5 },
    step: { kind: 'never-went' },
  },
  {
    name: 'gives up on one that nobody can tell of',
    probe: { kind: 'unknown' },
    facts: {},
    step: { kind: 'give-up', reason: 'probe-unknown' },
  },
  {
    name: 'repeats a repeatable one that nobody can tell of',
    probe: { kind: 'unknown' },
    facts: { retry: { kind: 'repeatable' } },
    step: { kind: 'retry', atMs: 31_000 },
  },
  {
    name: 'goes on at once with your answer when nobody can tell',
    probe: { kind: 'unknown' },
    facts: { isAnswered: true },
    step: { kind: 'retry', atMs: 1000 },
  },
  {
    name: 'goes on at once with your answer when it is missing, with no try left too',
    probe: { kind: 'missing' },
    facts: { isAnswered: true, attempts: 5 },
    step: { kind: 'retry', atMs: 1000 },
  },
  {
    name: 'ends one that arrived, whatever you answered',
    probe: { kind: 'landed', sent: 'm-1' },
    facts: { isAnswered: true },
    step: { kind: 'done', sent: 'm-1' },
  },
  {
    name: 'never goes on with your answer while the service may still work on it',
    probe: { kind: 'unknown' },
    facts: { isAnswered: true, isWorking: true },
    step: { kind: 'look-again', atMs: 31_000 },
  },
  {
    name: 'looks at the time the service gave',
    probe: { kind: 'working', lookAtMs: 9000 },
    facts: {},
    step: { kind: 'look-again', atMs: 9000 },
  },
  {
    name: 'looks again no sooner than a second from now',
    probe: { kind: 'working', lookAtMs: 0 },
    facts: {},
    step: { kind: 'look-again', atMs: 2000 },
  },
  {
    name: 'looks again a second from now when the service gave no real time',
    probe: { kind: 'working', lookAtMs: Number.NaN },
    facts: {},
    step: { kind: 'look-again', atMs: 2000 },
  },
  {
    name: 'looks again later at work that goes on, and never repeats it',
    probe: { kind: 'unknown' },
    facts: { retry: { kind: 'repeatable' }, isWorking: true, failedLooks: 3 },
    step: { kind: 'look-again', atMs: 1_801_000 },
  },
  {
    name: 'gives up on work that goes on at the fifth look in a row that could not tell',
    probe: { kind: 'unknown' },
    facts: { retry: { kind: 'repeatable' }, isWorking: true, failedLooks: 4 },
    step: { kind: 'give-up', reason: 'probe-unknown' },
  },
] satisfies {
  name: string;
  probe: ProbeResult<string>;
  facts: Partial<ProbeFacts>;
  step: ReturnType<typeof pickProbeStep>;
}[])('it $name', (row) => {
  const ctx = setupTest();

  expect(pickProbeStep<string>(row.probe, { ...ctx.lost, ...row.facts })).toStrictEqual(row.step);
});
