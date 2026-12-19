import { expect, test } from 'bun:test';
import { collectPrinted } from './collect-printed.ts';

test('it sorts printed lines by kind and keeps their order', () => {
  const printed = collectPrinted([
    { kind: 'prepared', noteID: 'n1' },
    { kind: 'holding', at: 'prepare' },
    { kind: 'result', result: { kind: 'done', actionID: 'a1' } },
    { kind: 'notice', actionID: 'a1', result: 'expired', outcome: null },
    { kind: 'result', result: { kind: 'diverged' } },
  ]);

  expect(printed).toStrictEqual({
    results: [{ kind: 'done', actionID: 'a1' }, { kind: 'diverged' }],
    prepared: ['n1'],
    holding: ['prepare'],
    notices: [{ actionID: 'a1', result: 'expired', outcome: null }],
    rows: [],
  });
});
