import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { renderTakeoverStarted } from './render-takeover-started';

function setupTest() {
  return {
    buildContext: (ownerName: string) => ({
      at: 'Tue 3 Mar, 09:12, London',
      ownerName,
      mint: () => 'fence-1',
    }),
  };
}

test('it tells the assistant that the owner took over and that its calls wait', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    sequence: 88,
    kind: 'computer.takeover_started',
    thread: 'conversation',
    recordedAt: new Date('2026-03-03T09:12:30Z'),
    payload: { shortID: '88', device: 'session-1' },
  });

  expect(renderTakeoverStarted(record, ctx.buildContext('Sam'))).toMatch(
    /^<system-message type="computer" id="[\da-f]{12}" at="Tue 3 Mar, 09:12, London">\n\[#88\] Sam took over the computer\. You can read the screen and your tabs; your clicks, typing and commands wait until it comes back\.\n<\/system-message id="[\da-f]{12}">$/u,
  );
});

test('it starts a sentence with a capital when a name is lowercase', () => {
  const ctx = setupTest();

  const record = buildMockLogRecord({
    sequence: 88,
    kind: 'computer.takeover_started',
    thread: 'conversation',
    payload: { shortID: '88', device: 'session-1' },
  });

  expect(renderTakeoverStarted(record, ctx.buildContext('your human'))).toInclude(
    'Your human took over the computer.',
  );
});
