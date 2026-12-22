import { expect, test } from 'bun:test';
import { isRunOver } from './is-run-over.ts';

test.each([
  { name: 'has opened no turn', scopeID: 'run-1', outcome: 'finished', isOver: true },
  { name: 'finished its last turn', scopeID: 'run-2', outcome: 'finished', isOver: true },
  { name: 'was interrupted', scopeID: 'run-2', outcome: 'interrupted', isOver: false },
  { name: 'reached its limit', scopeID: 'run-2', outcome: 'limit', isOver: false },
] as const)('it says $isOver for a run that $name', (row) => {
  const records = [
    {
      kind: 'input',
      turnID: 'turn-1',
      wake: true,
      key: 'clock-1',
      scopeID: row.scopeID === 'run-1' ? 'run-0' : row.scopeID,
      seq: 1,
      eventID: 'event-1',
      atMs: 1,
      erased: false,
    },
    {
      kind: 'turn-ended',
      turnID: 'turn-1',
      outcome: row.outcome,
      silent: false,
      omitted: false,
      seq: 2,
      eventID: 'event-2',
      atMs: 2,
      erased: false,
    },
  ] as const;

  expect(isRunOver(records, row.scopeID)).toBe(row.isOver);
});
