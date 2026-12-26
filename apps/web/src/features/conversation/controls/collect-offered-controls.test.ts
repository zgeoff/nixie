import { expect, test } from 'bun:test';
import { collectOfferedControls } from './collect-offered-controls.ts';

test.each([
  { state: 'none', offered: ['pause', 'stop'] },
  { state: 'paused', offered: ['resume', 'stop'] },
  { state: 'stopped', offered: ['restart'] },
  { state: 'paused-by-nixie', offered: ['resume', 'pause', 'stop'] },
] as const)('it offers $offered while the hold is $state', (row) => {
  expect(collectOfferedControls(row.state)).toStrictEqual([...row.offered]);
});
