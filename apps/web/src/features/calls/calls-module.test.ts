import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { callsModule } from './calls-module.tsx';
import { buildMockCallsRead } from './test-utils/build-mock-calls-read.ts';

test('it pops up the cards of a call above every page, and those of no other thread', () => {
  expect([
    callsModule.popsUpAnywhere?.('calls/call-1'),
    callsModule.popsUpAnywhere?.('conversation'),
  ]).toStrictEqual([true, false]);
});

test.each([
  {
    title: 'a call of this browser',
    isHere: true,
    text: 'It ends the call that this browser carries.',
  },
  { title: 'a call of another device', isHere: false, text: null },
])('it warns of a lock during $title with $text', async (row) => {
  const stub = buildStubNixie({
    'calls.read': buildMockCallsRead({
      call: {
        callID: 'call-1',
        threadID: 'calls/call-1',
        parentThreadID: 'conversation',
        agentID: 'agent-fern',
        state: 'live',
        isHere: row.isHere,
        startedAtMs: 5000,
        ringEndsAtMs: null,
      },
    }),
  });

  const read: ReadAct = (name, input) => runRead(stub.nixie, name, input);

  await expect(callsModule.describeLock?.(read)).resolves.toBe(row.text);
});

test('it links a report of a call to the transcript of that call', () => {
  expect(callsModule.linkSubject?.('call-1')).toStrictEqual({
    to: '/call-transcript/call-1',
    label: 'Transcript',
  });
});
