import { expect, test } from 'bun:test';
import { resolveLane } from './resolve-lane.ts';

test.each([
  {
    name: 'a send that names no lane',
    send: {},
    intent: { value: 'north' },
    lane: { lane: '["feature","mail"]', atOnce: 4 },
  },
  {
    name: 'a send whose lane throws',
    send: {
      lane: () => {
        throw new Error('no lane');
      },
    },
    intent: { value: 'north' },
    lane: { lane: '["feature","mail"]', atOnce: 4 },
  },
  {
    name: 'a send whose intent does not open',
    send: { lane: () => ({ name: 'slow', atOnce: 1 }) },
    intent: null,
    lane: { lane: '["feature","mail"]', atOnce: 4 },
  },
  {
    name: 'a lane of its own',
    send: { lane: () => ({ name: 'slow', atOnce: 2 }) },
    intent: { value: 'north' },
    lane: { lane: '["named","mail","slow"]', atOnce: 2 },
  },
  {
    name: 'a lane that a subject names',
    send: { lane: () => ({ name: { type: 'desk.screen', id: 's-1' }, atOnce: 1 }) },
    intent: { value: 'north' },
    lane: { lane: '["subject","desk.screen","s-1"]', atOnce: 1 },
  },
  {
    name: 'a lane that gives no place',
    send: { lane: () => ({ name: 'slow', atOnce: 0 }) },
    intent: { value: 'north' },
    lane: { lane: '["named","mail","slow"]', atOnce: 1 },
  },
])('it gives $name its lane', (row) => {
  expect(resolveLane(row.send, 'mail', row.intent)).toStrictEqual(row.lane);
});
