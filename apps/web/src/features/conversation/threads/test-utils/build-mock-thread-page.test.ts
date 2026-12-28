import { expect, test } from 'bun:test';
import { buildMockMessage } from '../../test-utils/build-mock-message.ts';
import { buildMockThreadPage } from './build-mock-thread-page.ts';

test('it builds the only page of a check at work', () => {
  expect(buildMockThreadPage()).toStrictEqual({
    threadID: 'thread-1',
    subject: 'Ferry fares',
    state: 'active',
    startMessageID: 'msg-1',
    agentID: 'agent-1',
    model: null,
    items: [buildMockMessage({ text: 'Compare the sailings.' })],
    next: null,
  });
});

test('it lays your own fields over the rest', () => {
  expect(buildMockThreadPage({ state: 'finished', items: [] })).toStrictEqual({
    threadID: 'thread-1',
    subject: 'Ferry fares',
    state: 'finished',
    startMessageID: 'msg-1',
    agentID: 'agent-1',
    model: null,
    items: [],
    next: null,
  });
});
