import { expect, test } from 'bun:test';
import { buildMockThreadSummary } from './build-mock-thread-summary.ts';

test('it builds a thread whose check is at work', () => {
  expect(buildMockThreadSummary()).toStrictEqual({
    threadID: 'thread-1',
    subject: 'Ferry fares',
    state: 'active',
    startMessageID: 'msg-start',
  });
});

test('it lays your own fields over the rest', () => {
  expect(buildMockThreadSummary({ state: 'finished', messageID: 'msg-2' })).toStrictEqual({
    threadID: 'thread-1',
    subject: 'Ferry fares',
    state: 'finished',
    startMessageID: 'msg-start',
    messageID: 'msg-2',
  });
});
