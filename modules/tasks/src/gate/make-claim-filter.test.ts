import { expect, onTestFinished, test } from 'bun:test';
import type { RecordKind } from '@heynixie/log/records';
import { sql } from 'kysely';
import { holdSources } from './hold-sources';
import { makeClaimFilter } from './make-claim-filter';

test.each<[string, readonly string[] | null, readonly RecordKind[], boolean]>([
  [
    'records that change only threads',
    ['records', 'threads', 'projection_changes'],
    ['turn_finished'],
    false,
  ],
  ['a task', ['records', 'threads', 'projection_changes', 'tasks'], ['task.created'], true],
  ['a lease', ['leases'], [], true],
  ['a pause', ['records', 'nixie_pause'], ['nixie.paused'], true],
  ['an exemption', ['records', 'pause_exemptions'], ['task.resumed'], true],
  ['a raised limit', ['records', 'threads'], ['task.limits_raised'], true],
  ['an action', ['records', 'actions'], [], true],
  ['tables it cannot name', null, [], true],
])(
  '#makeClaimFilter passes a commit of %s to a claim of actions: %p',
  (_name, tables, kinds, passes) => {
    const isClaimWork = makeClaimFilter(['actions']);

    expect(
      isClaimWork({
        tables: tables === null ? null : new Set(tables),
        kinds: new Set(kinds),
        threads: new Set(),
      }),
    ).toStrictEqual(passes);
  },
);

test('#makeClaimFilter passes a commit that writes a table a hold reads', () => {
  holdSources.set([
    {
      reason: 'spend',
      check: () => sql`0`,
      tables: ['spend_stop'],
      readSince: () => Promise.resolve(null),
    },
  ]);

  onTestFinished(() => {
    holdSources.set([]);
  });

  const isClaimWork = makeClaimFilter([]);

  expect(
    isClaimWork({
      tables: new Set(['records', 'spend_stop']),
      kinds: new Set(),
      threads: new Set(),
    }),
  ).toStrictEqual(true);
});
