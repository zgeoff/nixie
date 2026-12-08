import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { renderCallNotice } from './render-call-notice';

function setupTest() {
  return {
    buildContext: (ownerName: string) => ({
      at: 'Tue 3 Mar, 09:12, London',
      ownerName,
      mint: () => 'abcdef123456',
      extra: undefined,
    }),
  };
}

test('it tells the conversation that a call started and how to brief it', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    kind: 'call.started',
    thread: 'conversation',
    recordedAt: new Date('2026-03-03T09:12:30Z'),
    payload: { callID: 'c7q2', taskID: 't9k1', startedBy: 'you', carryingSession: 'session-1' },
  });

  expect(renderCallNotice(record, ctx.buildContext('Sam'))).toMatch(
    /^<system-message type="call" id="[\da-f]{12}" at="Tue 3 Mar, 09:12, London">\n\[#c7q2\] Sam started a call\. It runs in its own thread, task t9k1: brief it with task\.message, or end this turn silently\.\n<\/system-message id="[\da-f]{12}">$/u,
  );
});

test('it tells the conversation that nixie rang when nixie started the call', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    kind: 'call.started',
    thread: 'conversation',
    payload: { callID: 'c7q2', taskID: 't9k1', startedBy: 'nixie', carryingSession: 'session-1' },
  });

  expect(renderCallNotice(record, ctx.buildContext('your human'))).toInclude(
    '[#c7q2] You rang your human.',
  );
});

test('it starts a sentence with a capital when a name is lowercase', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    kind: 'call.answered',
    thread: 'conversation',
    payload: { callID: 'c7q2', carryingSession: 'session-1' },
  });

  expect(renderCallNotice(record, ctx.buildContext('your human'))).toInclude(
    '[#c7q2] Your human answered the call.',
  );
});

test('it shows the thread that rang its ring, with the reason and the device count', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    kind: 'call.rang',
    thread: 'task-garden',
    payload: { callID: 'c7q2', deviceCount: 2 },
    erasable: { status: 'readable', fields: { reason: 'The frost warning moved up.' } },
  });

  expect(renderCallNotice(record, ctx.buildContext('Sam'))).toInclude(
    '[#c7q2] You rang Sam on 2 devices, for this reason: "The frost warning moved up."',
  );
});

test('it shows a ring whose reason was forgotten as forgotten, with its call ID and device count', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    kind: 'call.rang',
    thread: 'task-garden',
    payload: { callID: 'c7q2', deviceCount: 1 },
    erasable: { status: 'shredded' },
  });

  expect(renderCallNotice(record, ctx.buildContext('Sam'))).toInclude(
    '[#c7q2] You rang Sam on 1 device, for this reason: [since forgotten]',
  );
});

test('it tells a started task that rang where the summary of the call goes', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    kind: 'call.ended',
    thread: 'task-garden',
    payload: { callID: 'c7q2', endedBy: 'missed', minutes: 0 },
  });

  expect(renderCallNotice(record, ctx.buildContext('Sam'))).toInclude(
    "[#c7q2] The call ended because Sam did not answer, after 0 min. The call's summary goes to the conversation.",
  );
});

test.each([
  ['you', 'when Sam hung up'],
  ['nixie', 'when you hung up'],
  ['budget', 'because the call budget ran out'],
  ['missed', 'because Sam did not answer'],
  ['declined', 'because Sam declined'],
  ['dropped', 'because the connection dropped'],
] as const)('it says how a call that %s ended', (endedBy, expected) => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    kind: 'call.ended',
    thread: 'conversation',
    payload: { callID: 'c7q2', endedBy, minutes: 3 },
  });

  expect(renderCallNotice(record, ctx.buildContext('Sam'))).toInclude(
    `[#c7q2] The call ended ${expected}, after 3 min.`,
  );
});
