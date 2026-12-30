import { expect, test } from 'bun:test';
import { pickConvertedStart } from './pick-converted-start.ts';

test('it chooses one continuing destination for a fresh event start', () => {
  const start = pickConvertedStart(
    {
      task: {
        state: 'open',
        endingEventID: null,
        continuingInboxID: null,
        words: { name: 'Dispatches', brief: 'Read the update.' },
        setByActorID: 'person',
        authorActorID: 'person',
      },
      wait: {
        id: 'old-wait',
        on: 'conversation.quiet',
        mode: 'event',
        match: { minutes: 30 },
        broken: null,
      },
      originalAgentID: 'original',
      originalAgentActorID: 'assistant',
      userActorID: 'person',
    },
    null,
  );

  expect(start).toStrictEqual({
    kind: 'trigger',
    waitID: 'old-wait',
    inboxID: null,
    agentID: 'original',
    on: 'conversation.quiet',
    match: { minutes: 30 },
  });
});

test('it keeps the pending due time and existing inbox when the original agent is unknown', () => {
  const start = pickConvertedStart(
    {
      task: {
        state: 'open',
        endingEventID: null,
        continuingInboxID: 'garden-chat',
        words: { name: 'Seedlings', brief: 'Water the seedlings.' },
        setByActorID: 'assistant',
        authorActorID: 'person',
      },
      wait: { id: 'old-wait', on: 'time.at', mode: 'at', match: { at: 1000 }, broken: null },
      originalAgentID: null,
      originalAgentActorID: null,
      userActorID: 'person',
    },
    { kind: 'at', at: 3000 },
  );

  expect(start).toStrictEqual({
    kind: 'reminder',
    waitID: 'old-wait',
    inboxID: 'garden-chat',
    name: 'Seedlings',
    note: 'Water the seedlings.',
    timing: { kind: 'at', at: 3000 },
  });
});

test('it preserves recurrence progress and attributes the scheduled message to its writer', () => {
  const timing = {
    kind: 'repeat',
    schedule: { repeat: { frequency: 'daily' }, zone: 'UTC', catchUp: 'skip' },
    progress: { afterMs: 3000, handledKey: 'old-timer|slot-1', dueAtMs: 5000 },
  } as const;

  const start = pickConvertedStart(
    {
      task: {
        state: 'open',
        endingEventID: null,
        continuingInboxID: null,
        words: { name: 'Seedlings', brief: 'Check the tray.' },
        setByActorID: 'person',
        authorActorID: 'assistant',
      },
      wait: { id: 'old-wait', on: 'time.repeats', mode: 'repeat', match: {}, broken: null },
      originalAgentID: 'original',
      originalAgentActorID: 'assistant',
      userActorID: 'person',
    },
    timing,
  );

  expect(start).toStrictEqual({
    kind: 'schedule',
    waitID: 'old-wait',
    agentID: 'original',
    message: 'Check the tray.',
    timing,
    author: { kind: 'agent', agentID: 'original' },
    setBy: { kind: 'user' },
  });
});

test('it holds a scheduled opening when its author is unknown', () => {
  const start = pickConvertedStart(
    {
      task: {
        state: 'open',
        endingEventID: null,
        continuingInboxID: null,
        words: { name: 'Seedlings', brief: 'Check the tray.' },
        setByActorID: 'person',
        authorActorID: 'unknown',
      },
      wait: { id: 'old-wait', on: 'time.at', mode: 'at', match: { at: 1000 }, broken: null },
      originalAgentID: 'original',
      originalAgentActorID: 'assistant',
      userActorID: 'person',
    },
    { kind: 'at', at: 1000 },
  );

  expect(start).toStrictEqual({ kind: 'held', waitID: 'old-wait', reason: 'unknown-author' });
});

test.each([
  { state: 'stopped', endingEventID: null, match: null, expected: { kind: 'none' } },
  { state: 'done', endingEventID: null, match: null, expected: { kind: 'none' } },
  { state: 'open', endingEventID: 'old-ending', match: null, expected: { kind: 'none' } },
  {
    state: 'open',
    endingEventID: null,
    match: undefined,
    expected: { kind: 'held', waitID: 'old-wait', reason: 'unreadable-wait' },
  },
] as const)('it maps a $state record to $expected', (row) => {
  const start = pickConvertedStart(
    {
      task: {
        state: row.state,
        endingEventID: row.endingEventID,
        continuingInboxID: null,
        words: { name: 'Dispatches', brief: 'Read the update.' },
        setByActorID: 'person',
        authorActorID: 'person',
      },
      wait: { id: 'old-wait', on: 'mail.arrived', mode: 'event', match: row.match, broken: null },
      originalAgentID: 'original',
      originalAgentActorID: 'assistant',
      userActorID: 'person',
    },
    null,
  );

  expect(start).toStrictEqual(row.expected);
});
