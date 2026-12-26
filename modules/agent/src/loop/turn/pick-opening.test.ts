import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { pickOpening } from './pick-opening.ts';
import type { OpeningFacts } from './pick-opening.ts';

function setupTest() {
  const base = { seq: 1, atMs: 1, erased: false };

  // One record of each kind that the choice turns on.
  const records = {
    fresh: { ...base, eventID: 'e-fresh', kind: 'cleared', reason: 'fresh' },
    wake: { ...base, eventID: 'e-wake', kind: 'input', turnID: 't-1', wake: true, key: 'clock' },
    opened: {
      ...base,
      eventID: 'e-opened',
      kind: 'opened',
      zone: 'UTC',
      reason: 'first',
      digest: 'd-1',
      model: 'greenhouse-1',
      carried: [],
      provider: 'greenhouse',
    },
    sent: {
      ...base,
      eventID: 'e-sent',
      kind: 'request-started',
      turnID: 't-1',
      requestID: 'r-1',
      purpose: 'turn',
      contextWindow: 1000,
      choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
    },
    summary: {
      ...base,
      eventID: 'e-summary',
      kind: 'compacted',
      zone: 'UTC',
      turnID: 't-1',
      requestID: 'r-1',
    },
    rebuild: {
      ...base,
      eventID: 'e-rebuild',
      kind: 'renewed',
      zone: 'UTC',
      reason: 'overflow',
      afterMessageID: null,
      sources: [],
    },
  } as const satisfies Readonly<Record<string, LoopRecord>>;

  return {
    pick: (kinds: readonly (keyof typeof records)[], facts: Partial<OpeningFacts> = {}) =>
      pickOpening(
        kinds.map((kind) => records[kind]),
        { model: 'greenhouse-1', provider: 'greenhouse', digest: 'd-1', ...facts },
      ),
  };
}

test.each([
  { name: 'on a new thread', records: ['wake'], reason: 'first' },
  { name: 'after a fresh start', records: ['fresh', 'wake'], reason: 'fresh' },
  {
    name: 'after a summary',
    records: ['wake', 'opened', 'sent', 'summary'],
    reason: 'compaction',
  },
  { name: 'after a rebuild', records: ['wake', 'opened', 'sent', 'rebuild'], reason: 'overflow' },
] as const)('it opens a transcript $name with the reason $reason', (row) => {
  const ctx = setupTest();

  expect(ctx.pick(row.records)).toStrictEqual({ kind: 'open', reason: row.reason });
});

test.each([
  { name: 'nothing changed', records: ['wake', 'opened'], facts: {} },
  { name: 'the thread has no model', records: ['wake'], facts: { model: null } },
] as const)('it leaves the transcript as it is when $name', (row) => {
  const ctx = setupTest();

  expect(ctx.pick(row.records, row.facts)).toBeNull();
});

test.each([
  {
    name: 'the prompt or the tools changed',
    records: ['wake', 'opened', 'sent'],
    facts: { digest: 'd-2' },
    reason: 'definitions',
  },
  {
    name: 'the model changed',
    records: ['wake', 'opened', 'sent'],
    facts: { model: 'greenhouse-2' },
    reason: 'model',
  },
  {
    name: 'another provider has a model of the same name',
    records: ['wake', 'opened', 'sent'],
    facts: { provider: 'orchard' },
    reason: 'model',
  },
  {
    name: 'a turn that had to wait goes on with another model',
    records: ['wake', 'opened', 'sent'],
    facts: { model: 'greenhouse-2', digest: null },
    reason: 'model',
  },
] as const)('it rebuilds the transcript when $name', (row) => {
  const ctx = setupTest();

  expect(ctx.pick(row.records, row.facts)).toStrictEqual({ kind: 'renew', reason: row.reason });
});
