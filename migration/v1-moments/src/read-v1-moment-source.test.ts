import { expect, onTestFinished, test } from 'bun:test';
import { buildV1Record, createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1MomentSource } from './read-v1-moment-source.ts';
import { buildV1MomentSQL } from './test-utils/build-v1-moment-sql.ts';

interface TestRecord {
  readonly kind: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly parent?: number;
}

// The conversation's records from 1 on, with a moment that keeps the first two.
function setupTest(records: readonly TestRecord[]) {
  const created = createV1TestSource({
    records: records.map((record, index) =>
      buildV1Record({
        sequence: index + 1,
        kind: record.kind,
        parent: record.parent ?? null,
        thread: 'conversation',
        payload: JSON.stringify(record.payload),
      }),
    ),
    extraSQL: buildV1MomentSQL({
      moments: [
        {
          momentID: 'moment-1',
          shortID: 'waterplan1',
          thread: 'conversation',
          firstSequence: 1,
          lastSequence: 2,
          state: 'active',
          keptSequence: 5,
        },
      ],
      reflections: [],
      links: [],
    }),
  });

  onTestFinished(() => {
    created.close();
  });

  return { source: created.source };
}

test('it brings the wait and the outcome of a call in the stretch that ended after it', () => {
  const ctx = setupTest([
    { kind: 'owner_message', payload: {} },
    { kind: 'tool_called', payload: { tool: 'mail.send' } },
    { kind: 'action.queued', payload: { actionID: 'action-1', callSequence: 2 } },
    { kind: 'tool_result', payload: { outcome: 'queued' }, parent: 2 },
    {
      kind: 'moment_kept',
      payload: { momentID: 'moment-1', firstSequence: 1, lastSequence: 2 },
    },
    { kind: 'action.outcome', payload: { actionID: 'action-1', status: 'done' } },
    { kind: 'action.outcome', payload: { actionID: 'action-9', status: 'done' } },
  ]);

  const read = readV1MomentSource(ctx.source);

  expect(
    read.stretches.map((record) => [record.sequence, record.kind, record.callSequence]),
  ).toStrictEqual([
    [1, 'owner_message', null],
    [2, 'tool_called', 2],
    [4, 'tool_result', 2],
    [6, 'action.outcome', 2],
  ]);
});

test('it brings a result that names no call as a tool use of its own', () => {
  const ctx = setupTest([
    { kind: 'owner_message', payload: {} },
    { kind: 'tool_result', payload: { outcome: 'result' } },
    {
      kind: 'moment_kept',
      payload: { momentID: 'moment-1', firstSequence: 1, lastSequence: 2 },
    },
  ]);

  const read = readV1MomentSource(ctx.source);

  expect(read.stretches.map((record) => [record.sequence, record.callSequence])).toStrictEqual([
    [1, null],
    [2, 2],
  ]);
});

test('it brings how the question about a call in the stretch closed, and leaves out one you approved', () => {
  const ctx = setupTest([
    { kind: 'owner_message', payload: {} },
    { kind: 'tool_called', payload: { tool: 'mail.send' } },
    { kind: 'policy.action_proposed', payload: { proposalID: 'proposal-1', callSequence: 2 } },
    { kind: 'policy.action_proposed', payload: { proposalID: 'proposal-2', callSequence: 2 } },
    {
      kind: 'moment_kept',
      payload: { momentID: 'moment-1', firstSequence: 1, lastSequence: 2 },
    },
    { kind: 'proposals.settled', payload: { proposalID: 'proposal-2', outcome: 'approved' } },
    { kind: 'policy.action_answered', payload: { proposalID: 'proposal-1', answer: 'declined' } },
    { kind: 'proposals.settled', payload: { proposalID: 'proposal-1', outcome: 'withdrawn' } },
    { kind: 'policy.action_lapsed', payload: { proposalID: 'proposal-1' } },
    { kind: 'proposals.settled', payload: { proposalID: 'proposal-9', outcome: 'declined' } },
  ]);

  const read = readV1MomentSource(ctx.source);

  expect(
    read.stretches.map((record) => [
      record.sequence,
      record.callSequence,
      record.payload['reason'],
    ]),
  ).toStrictEqual([
    [1, null, undefined],
    [2, 2, undefined],
    [7, 2, 'declined'],
    [8, 2, 'withdrawn'],
    [9, 2, 'lapsed'],
  ]);
});
