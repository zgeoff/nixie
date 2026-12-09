import { expect, onTestFinished, test } from 'bun:test';
import { inboxKinds, isInboxRecord, isWakingRecord } from '@heynixie/tasks/inbox';
import { fillInboxKinds } from './fill-inbox-kinds';

function setupTest() {
  onTestFinished(() => {
    inboxKinds.set([]);
  });

  return {
    handoverAsked: {
      kind: 'computer.handover_asked' as const,
      thread: 'conversation',
      payload: {},
    },
    handoverExpired: {
      kind: 'computer.handover_closed' as const,
      thread: 'conversation',
      payload: { by: 'expired' },
    },
    handedOff: { kind: 'call.handed_off' as const, thread: 'call-task', payload: {} },
    heardCut: { kind: 'call.heard_cut' as const, thread: 'call-task', payload: {} },
    spoke: { kind: 'call.spoke' as const, thread: 'call-task', payload: {} },
    turnTimed: { kind: 'call.turn_timed' as const, thread: 'call-task', payload: {} },
    statusChanged: { kind: 'device.status_changed' as const, thread: 'conversation', payload: {} },
    pageEventKept: {
      kind: 'device.page_event' as const,
      thread: 'conversation',
      payload: { wake: true },
    },
    waitNotice: {
      kind: 'spend.wait_notice' as const,
      thread: 'conversation',
      payload: {},
    },
    toolChanged: { kind: 'tool_changed' as const, thread: 'conversation', payload: {} },
    pageEventUnkept: {
      kind: 'device.page_event' as const,
      thread: 'conversation',
      payload: { wake: false },
    },
  };
}

test('it adds the take-over and handover records to the inbox when the computer is on', () => {
  const ctx = setupTest();

  fillInboxKinds({ computer: {} });

  expect({
    asked: isInboxRecord(ctx.handoverAsked),
    wakesOnAsk: isWakingRecord(ctx.handoverAsked),
    wakesOnExpiry: isWakingRecord(ctx.handoverExpired),
  }).toStrictEqual({ asked: true, wakesOnAsk: false, wakesOnExpiry: true });
});

test('it leaves the take-over and handover records out of the inbox when the computer is off', () => {
  const ctx = setupTest();

  fillInboxKinds({ computer: {} });
  fillInboxKinds({});

  expect({
    asked: isInboxRecord(ctx.handoverAsked),
    kind: inboxKinds.byKind('computer.takeover_started'),
  }).toStrictEqual({ asked: false, kind: null });
});

test('it adds the hand-off of a call to the inbox, and no wake for a cut, when voice is on', () => {
  const ctx = setupTest();

  fillInboxKinds({ voice: {} });

  expect({
    handedOff: isWakingRecord(ctx.handedOff),
    cut: isWakingRecord(ctx.heardCut),
    spoke: isWakingRecord(ctx.spoke),
  }).toStrictEqual({ handedOff: true, cut: false, spoke: false });
});

test('it keeps the timing of a call turn out of the inbox, so no turn reads it, when voice is on', () => {
  const ctx = setupTest();

  fillInboxKinds({ voice: {} });

  expect(isInboxRecord(ctx.turnTimed)).toBeFalse();
});

test('it adds a page event to the inbox only when its wake was kept, when devices are on', () => {
  const ctx = setupTest();

  fillInboxKinds({ devices: {} });

  expect({
    kept: isInboxRecord(ctx.pageEventKept),
    unkept: isInboxRecord(ctx.pageEventUnkept),
    status: isInboxRecord(ctx.statusChanged),
    wakesOnStatus: isWakingRecord(ctx.statusChanged),
  }).toStrictEqual({ kept: true, unkept: false, status: true, wakesOnStatus: true });
});

test('it leaves the page events out of the inbox when devices are off', () => {
  const ctx = setupTest();

  fillInboxKinds({ devices: {} });
  fillInboxKinds({});

  expect({
    kept: isInboxRecord(ctx.pageEventKept),
    status: isInboxRecord(ctx.statusChanged),
    kind: inboxKinds.byKind('device.status_changed'),
  }).toStrictEqual({ kept: false, status: false, kind: null });
});

test('it leaves the call kinds out of the inbox when voice is off', () => {
  const ctx = setupTest();

  fillInboxKinds({ voice: {} });
  fillInboxKinds({});

  expect({
    kind: inboxKinds.byKind('call.started'),
    handedOff: isInboxRecord(ctx.handedOff),
    spoke: isInboxRecord(ctx.spoke),
  }).toStrictEqual({ kind: null, handedOff: false, spoke: false });
});

test('it keeps the kinds of every feature that is on', () => {
  setupTest();
  fillInboxKinds({ computer: {}, voice: {}, devices: {} });

  expect([
    inboxKinds.byKind('computer.takeover_started') === null,
    inboxKinds.byKind('call.started') === null,
    inboxKinds.byKind('device.status_changed') === null,
  ]).toStrictEqual([false, false, false]);
});

test('it adds the changed tool to the inbox, and no wake for it, when mcp is on', () => {
  const ctx = setupTest();

  fillInboxKinds({ mcp: {} });

  expect({
    inbox: isInboxRecord(ctx.toolChanged),
    wakes: isWakingRecord(ctx.toolChanged),
  }).toStrictEqual({ inbox: true, wakes: false });
});

test('it leaves the changed tool out of the inbox when mcp is off', () => {
  const ctx = setupTest();

  fillInboxKinds({ mcp: {} });
  fillInboxKinds({});

  expect({
    inbox: isInboxRecord(ctx.toolChanged),
    kind: inboxKinds.byKind('tool_changed'),
  }).toStrictEqual({ inbox: false, kind: null });
});

test('it adds the wait notice to the inbox, and no wake for it, when the spending stop is on', () => {
  const ctx = setupTest();

  fillInboxKinds({ spendStop: {} });

  expect({
    inbox: isInboxRecord(ctx.waitNotice),
    wakes: isWakingRecord(ctx.waitNotice),
  }).toStrictEqual({ inbox: true, wakes: false });
});

test('it leaves the wait notice out of the inbox when the spending stop is off', () => {
  const ctx = setupTest();

  fillInboxKinds({});

  expect({
    inbox: isInboxRecord(ctx.waitNotice),
    kind: inboxKinds.byKind('spend.wait_notice'),
  }).toStrictEqual({ inbox: false, kind: null });
});
