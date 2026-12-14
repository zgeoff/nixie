import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { renderCallThreadLine } from './render-call-thread-line';

interface TestExtra {
  cut: { heard: string; unheard: string } | null;
  smallTalk: string[];
}

function setupTest() {
  return {
    buildContext: (extra: TestExtra) => ({
      at: 'Tue 3 Mar, 09:12, London',
      ownerName: 'Sam',
      mint: () => 'abcdef123456',
      extra,
    }),
  };
}

test('it shows the part of a reply that the user heard and the part they did not', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    kind: 'call.heard_cut',
    thread: 'call-task',
    payload: { callID: 'c7q2', handOffID: 'h1', replyRecordID: '12', heardChars: 9 },
  });

  const text = renderCallThreadLine(
    record,
    ctx.buildContext({ cut: { heard: 'You have ', unheard: 'two things today.' }, smallTalk: [] }),
  );

  expect(text).toInclude(
    '[reply #12] The user talked over your reply. They heard: "You have " They did not hear: "two things today."',
  );
});

test('it says a cut reply is forgotten when its text is gone', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    kind: 'call.heard_cut',
    thread: 'call-task',
    payload: { callID: 'c7q2', handOffID: 'h1', replyRecordID: '12', heardChars: 9 },
  });

  expect(renderCallThreadLine(record, ctx.buildContext({ cut: null, smallTalk: [] }))).toInclude(
    'that reply is since forgotten',
  );
});

test('it asks for a summary that is not spoken when the call ends', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    kind: 'call.closing',
    thread: 'call-task',
    payload: { callID: 'c7q2', native: true },
  });

  expect(renderCallThreadLine(record, ctx.buildContext({ cut: null, smallTalk: [] }))).toInclude(
    'Summarize the following call history for the conversation',
  );
});
