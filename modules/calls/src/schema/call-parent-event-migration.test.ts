import { expect, test } from 'bun:test';
import { CALL_PARENT_EVENT_MIGRATION } from './call-parent-event-migration.ts';

test('it gives a call from before calls named their thread the original one, and no agent', () => {
  const stored = {
    clear: {
      startedBy: 'you',
      sessionID: 'desk',
      tabID: 'tab-one-1',
      rungBy: null,
      threadID: 'calls/evening',
      model: 'speaker-2',
      voice: 'fern',
      dollarsPerMinute: null,
      ringEndsAtMs: null,
    },
    payload: null,
  };

  expect(CALL_PARENT_EVENT_MIGRATION.up(stored)).toStrictEqual({
    clear: {
      parentThreadID: 'conversation',
      agentID: null,
      agentInboxID: 'conversation',
      startedBy: 'you',
      sessionID: 'desk',
      tabID: 'tab-one-1',
      rungBy: null,
      threadID: 'calls/evening',
      model: 'speaker-2',
      voice: 'fern',
      dollarsPerMinute: null,
      ringEndsAtMs: null,
    },
    payload: null,
  });
});

test('it keeps the thread and the agent that a call names', () => {
  const clear = { parentThreadID: 'garden', agentID: 'fern', agentInboxID: 'fern-inbox' };

  expect(CALL_PARENT_EVENT_MIGRATION.up({ clear, payload: null })).toStrictEqual({
    clear,
    payload: null,
  });
});
