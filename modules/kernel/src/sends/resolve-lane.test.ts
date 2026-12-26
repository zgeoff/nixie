import { expect, test } from 'bun:test';
import { resolveLane } from './resolve-lane.ts';

test.each([
  {
    name: 'a send that names no lane, and contacts nothing',
    send: {},
    contact: null,
    intent: { value: 'north' },
    lane: { lane: '["feature","mail"]', atOnce: 4 },
  },
  {
    name: 'a send that names no lane, by where it goes',
    send: {},
    contact: 'https://api.post.example',
    intent: { value: 'north' },
    lane: { lane: '["contact","mail","https://api.post.example"]', atOnce: 4 },
  },
  {
    name: 'a send whose lane throws',
    send: {
      lane: () => {
        throw new Error('no lane');
      },
    },
    contact: 'https://api.post.example',
    intent: { value: 'north' },
    lane: { lane: '["contact","mail","https://api.post.example"]', atOnce: 4 },
  },
  {
    name: 'a send whose intent does not open',
    send: { lane: () => ({ name: 'slow', atOnce: 1 }) },
    contact: 'https://api.post.example',
    intent: null,
    lane: { lane: '["contact","mail","https://api.post.example"]', atOnce: 4 },
  },
  {
    name: 'a lane of its own',
    send: { lane: () => ({ name: 'slow', atOnce: 2 }) },
    contact: 'https://api.post.example',
    intent: { value: 'north' },
    lane: { lane: '["named","mail","slow"]', atOnce: 2 },
  },
  {
    name: 'a lane that a subject names',
    send: { lane: () => ({ name: { type: 'desk.screen', id: 's-1' }, atOnce: 1 }) },
    contact: null,
    intent: { value: 'north' },
    lane: { lane: '["subject","desk.screen","s-1"]', atOnce: 1 },
  },
  {
    name: 'a lane that gives no place',
    send: { lane: () => ({ name: 'slow', atOnce: 0 }) },
    contact: null,
    intent: { value: 'north' },
    lane: { lane: '["named","mail","slow"]', atOnce: 1 },
  },
])('it gives $name its lane', (row) => {
  expect(resolveLane(row.send, 'mail', row.intent, row.contact)).toStrictEqual(row.lane);
});
