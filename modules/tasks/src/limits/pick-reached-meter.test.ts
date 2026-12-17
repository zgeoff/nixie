import { expect, test } from 'bun:test';
import { pickReachedMeter } from './pick-reached-meter.ts';

test.each([
  ['both meters with room', { turns: 2, dollars: 0.5 }, null],
  ['the turn limit reached', { turns: 3, dollars: 0.5 }, 'turns'],
  ['the dollar limit reached', { turns: 2, dollars: 1 }, 'dollars'],
  ['the dollar limit passed by the last request', { turns: 2, dollars: 1.2 }, 'dollars'],
  ['both reached, naming turns', { turns: 3, dollars: 1 }, 'turns'],
] as const)('#pickReachedMeter gives %s', (_name, used, expected) => {
  expect(pickReachedMeter(used, { turns: 3, dollars: 1 })).toBe(expected);
});

test('#pickReachedMeter never reaches a meter with no limit', () => {
  expect(pickReachedMeter({ turns: 900, dollars: 900 }, { turns: null, dollars: null })).toBeNull();
});
