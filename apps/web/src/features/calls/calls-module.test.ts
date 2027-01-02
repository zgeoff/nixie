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
    text: 'Locking this browser will end your call.',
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

test.each([
  { title: 'the account of a live call', state: 'live', connectionID: 'grove', text: 'your call' },
  {
    title: 'the account of a call that rings',
    state: 'ringing',
    connectionID: 'grove',
    text: 'the call that is ringing',
  },
  { title: 'another account', state: 'live', connectionID: 'arch', text: null },
] as const)('it names what a stop of live speech ends on $title', async (row) => {
  const call = {
    threadID: 'calls/call-1',
    parentThreadID: 'conversation',
    agentID: 'agent-fern',
    state: row.state,
    isHere: false,
  };

  const stub = buildStubNixie({
    'calls.read': buildMockCallsRead({
      call: { ...call, callID: 'call-1', startedAtMs: 5000, ringEndsAtMs: null },
      asked: { ...call, endedBy: null, wasLive: true, connectionID: 'grove', summaryReason: null },
    }),
  });

  const read: ReadAct = (name, input) => runRead(stub.nixie, name, input);

  await expect(callsModule.accountUse?.describeStop?.(row.connectionID, read)).resolves.toBe(
    row.text,
  );
});

test('it says a stop of live speech ends nothing while no call is on', async () => {
  const stub = buildStubNixie({ 'calls.read': buildMockCallsRead() });
  const read: ReadAct = (name, input) => runRead(stub.nixie, name, input);

  await expect(callsModule.accountUse?.describeStop?.('grove', read)).resolves.toBeNull();
});

test('it links a report of a call to the transcript of that call', () => {
  expect(callsModule.linkSubject?.('call-1')).toStrictEqual({
    to: '/call-transcript/call-1',
    label: 'Transcript',
  });
});
