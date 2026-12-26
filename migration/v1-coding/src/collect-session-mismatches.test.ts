import { expect, test } from 'bun:test';
import { collectSessionMismatches } from './collect-session-mismatches.ts';
import type { StagedSessionEvent } from './collect-session-mismatches.ts';
import type { PlannedSession } from './types.ts';

function setupTest() {
  const target = {
    actors: { ownerID: 'owner-1', assistantID: 'assistant-1', systemID: 'system-1' },
  };

  const session: PlannedSession = {
    adapter: 'yard',
    externalID: 'gate',
    shortID: 's2gate',
    isOpen: false,
    events: [
      {
        type: 'event',
        kind: 'coding.found',
        atMs: 6000,
        by: 'assistant',
        clear: { externalID: 'gate', target: 'unknown', state: 'waiting' },
        payload: { name: 'Fix the gate' },
      },
      { type: 'told', atMs: 7000, messageRef: null, threadID: 'conversation' },
    ],
    sequences: [6],
  };

  const common = {
    subject: { type: 'coding.session', id: 'session-1' },
    shortID: 's2gate',
    references: [],
  };

  const found: StagedSessionEvent = {
    ...common,
    eventID: 'event-1',
    kind: 'coding.found',
    atMs: 6000,
    actorID: 'assistant-1',
    clear: { externalID: 'gate', target: 'unknown', state: 'waiting' },
    payload: { name: 'Fix the gate' },
  };

  const told: StagedSessionEvent = {
    ...common,
    eventID: 'event-2',
    kind: 'coding.told',
    atMs: 7000,
    actorID: 'system-1',
    clear: { eventID: 'event-1', messageRef: null, threadID: 'conversation', rounds: null },
    payload: {},
  };

  return { target, session, found, told };
}

test('it finds no mismatch in the events that the import writes', () => {
  const ctx = setupTest();

  expect(collectSessionMismatches([ctx.session], [ctx.found, ctx.told], ctx.target)).toStrictEqual(
    [],
  );
});

test('it names the fields that differ, and no word of the session', () => {
  const ctx = setupTest();
  const found = { ...ctx.found, payload: null };
  const told = { ...ctx.told, clear: { ...ctx.told.clear, eventID: 'event-9' } };

  expect(collectSessionMismatches([ctx.session], [found, told], ctx.target)).toStrictEqual([
    { what: 'coding session s2gate', detail: 'its staged events differ from v1 in clear, payload' },
  ]);
});

test('it finds an event that is missing', () => {
  const ctx = setupTest();

  expect(collectSessionMismatches([ctx.session], [ctx.found], ctx.target)).toStrictEqual([
    { what: 'coding session s2gate', detail: 'has 1 staged events, expected 2' },
  ]);
});

test('it finds a session that is missing', () => {
  const ctx = setupTest();

  expect(collectSessionMismatches([ctx.session], [], ctx.target)).toStrictEqual([
    { what: 'coding session s2gate', detail: 'is 0 sessions in the staged store, expected 1' },
  ]);
});

test('it finds a session that the plan has not', () => {
  const ctx = setupTest();

  expect(collectSessionMismatches([], [ctx.found], ctx.target)).toStrictEqual([
    { what: 'coding sessions', detail: 'the staged log holds 1 coding sessions, expected 0' },
  ]);
});
