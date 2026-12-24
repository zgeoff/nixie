import { expect, onTestFinished, test } from 'bun:test';
import { buildV1Record, createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1MomentSource } from './read-v1-moment-source.ts';
import { buildV1MomentSQL } from './test-utils/build-v1-moment-sql.ts';

function setupTest() {
  const created = createV1TestSource({
    records: [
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
    ].map((record, index) =>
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
  const ctx = setupTest();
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
