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
] satisfies {
  name: string;
  probe: ProbeResult<string>;
  facts: Partial<ProbeFacts>;
  step: ReturnType<typeof pickProbeStep>;
}[])('it $name', (row) => {
  const ctx = setupTest();

  expect(pickProbeStep<string>(row.probe, { ...ctx.lost, ...row.facts })).toStrictEqual(row.step);
});
