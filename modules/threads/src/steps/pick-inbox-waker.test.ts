import { expect, test } from 'bun:test';
import { pickInboxWaker } from './pick-inbox-waker.ts';

function setupTest() {
  const peer = {
    message_id: 'hill-path',
    type: 'notes.post',
    wakes_in_row: 2,
    wake_chain: 'peer',
    from_kind: 'actor',
  } as const;

  const reset = {
    message_id: 'train-time',
    type: 'clock.arrived',
    wakes_in_row: 0,
    wake_chain: 'reset',
    from_kind: 'feature',
  } as const;

  return {
    peer,
    laterPeer: { ...peer, message_id: 'lake-path', wakes_in_row: 4 },
    reset,
    lateResult: { ...reset, type: 'threads.lateResult', wake_chain: null },
    human: { ...reset, message_id: 'greetings', wake_chain: null, from_kind: 'user' },
  };
}

test.each([
  {
    title: 'the highest count from several peers',
    waking: ['peer', 'laterPeer'],
    expected: 'laterPeer',
  },
  {
    title: 'the highest count regardless of delivery order',
    waking: ['laterPeer', 'peer'],
    expected: 'laterPeer',
  },
  {
    title: 'the reset among simultaneous posts',
    waking: ['peer', 'reset', 'laterPeer'],
    expected: 'reset',
  },
  { title: 'a human post among peer posts', waking: ['laterPeer', 'human'], expected: 'human' },
  { title: 'the earlier chain through a late result', waking: ['lateResult'], expected: 'peer' },
] as const)('it keeps $title', (row) => {
  const ctx = setupTest();
  const waking = row.waking.map((name) => ctx[name]);

  expect(pickInboxWaker(ctx.peer, waking)).toStrictEqual(ctx[row.expected]);
});
