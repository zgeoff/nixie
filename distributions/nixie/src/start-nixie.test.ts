import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Policy } from '@heynixie/core';
import { manualClock } from '@heynixie/core/test-utils';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { nixiePolicy } from './build-nixie-features.ts';
import type { NixieOperations } from './build-nixie-features.ts';
import { installNixie } from './install-nixie.ts';
import { startNixie } from './start-nixie.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-distribution-'));

  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));

  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const clock = manualClock(Date.UTC(2031, 2, 4, 9, 0, 0));

  const startHost = async (policy?: Policy<NixieOperations>) => {
    const started = await startNixie(config, { clock, ...(policy ? { policy } : {}) });

    invariant(started.kind === 'running', 'the host did not start');
    onTestFinished(() => started.stop());

    return started;
  };

  const startHostAt = async (atMs: number) => {
    const hostClock = manualClock(atMs);

    const started = await startNixie(config, { clock: hostClock });

    invariant(started.kind === 'running', 'the host did not start');
    onTestFinished(() => started.stop());

    const owner = started.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'no owner actor');

    const countKind = (kind: string) => {
      const events = [];

      for (let page = started.history({ limit: 500 }); page.length > 0;) {
        events.push(...page);

        page = started.history({ afterSeq: page.at(-1)?.seq ?? 0, limit: 500 });
      }

      return events.filter((event) => event.kind === kind).length;
    };

    return { host: started, clock: hostClock, client: started.client(owner), countKind };
  };

  // Sets one reminder at atMs and stops, so the next start models nixie coming back later.
  const setReminderAndStop = async (atMs: number, text: string, dueAtMs: number) => {
    const started = await startHostAt(atMs);
    const set = await started.client.call('reminders.set', { text, dueAtMs });

    invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

    const setEvent = started.host
      .history({ limit: 500 })
      .find((event) => event.kind === 'reminders.set');

    invariant(setEvent, 'no reminders.set event');

    await started.host.stop();

    return { ...set.value, setEventID: setEvent.eventID };
  };

  const withStoppedStore = (work: (store: Parameters<typeof seedStaleProjections>[0]) => void) => {
    const opened = openSqliteStore(config.dataPath);

    invariant(opened.kind === 'opened', 'the store did not open');
    work(opened.store);

    opened.store.close();
  };

  return {
    config,
    clock,
    install: () => installNixie(config, { clock }),
    start: () => startNixie(config, { clock }),
    startHost,
    startHostAt,
    setReminderAndStop,
    withStoppedStore,
  };
}

test('it refuses to start when no store is at the data path', async () => {
  const ctx = setupTest();

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'check',
    error: `not-installed: no store at ${ctx.config.dataPath}; run nixie install first`,
    closed: [],
  });
});

test('it leaves the data path empty when it refuses to start a missing store', async () => {
  const ctx = setupTest();

  await ctx.start();

  expect(existsSync(ctx.config.dataPath)).toBeFalse();
});

test('it refuses to start an empty file left at the data path, such as an import stopped right after creating it', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.config.dataPath, '');

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'failed',
    step: 'check',
    error: `partial: the file at ${ctx.config.dataPath} is empty, left by an install or import that stopped part way; move the file aside and check what it holds before you run again`,
    closed: [],
  });
});

test('it leaves an empty file at the data path unchanged when it refuses to start', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.config.dataPath, '');

  await ctx.start();

  expect(statSync(ctx.config.dataPath).size).toBe(0);
});

test('it refuses to start with a root key other than the one the store was installed with', async () => {
  const ctx = setupTest();

  ctx.install();

  writeFileSync(ctx.config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const started = await ctx.start();

  expect(started).toMatchObject({
    kind: 'failed',
    step: 'check',
    error: expect.stringMatching(/^key-mismatched/u),
  });
});

test('it refuses to start without a root key file', async () => {
  const ctx = setupTest();

  ctx.install();

  rmSync(ctx.config.rootKeyPath);

  const started = await ctx.start();

  expect(started).toMatchObject({
    kind: 'failed',
    step: 'build',
    error: expect.stringContaining('missing-root'),
  });
});

test('it refuses a second host on a store another host holds', async () => {
  const ctx = setupTest();

  ctx.install();

  await ctx.startHost();

  const second = await ctx.start();

  expect(second).toMatchObject({
    kind: 'failed',
    step: 'build',
    error: expect.stringContaining('store-locked'),
  });
});

test('it delivers a reminder set before a restart into the conversation once after it', async () => {
  const ctx = setupTest();

  ctx.install();

  const first = await ctx.startHost();

  const firstOwner = first.actors().find((actor) => actor.role === 'owner');

  invariant(firstOwner);

  await first
    .client(firstOwner)
    .call('reminders.set', { text: 'water the ferns', dueAtMs: Date.UTC(2031, 2, 4, 9, 5, 0) });

  await first.stop();

  const second = await ctx.startHost();

  const owner = second.actors().find((actor) => actor.role === 'owner');

  invariant(owner);

  ctx.clock.advance(6 * 60_000);

  await second.idle();

  ctx.clock.advance(6 * 60_000);

  await second.idle();

  const messages = await second.client(owner).call('conversation.read', {});

  expect(messages).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: expect.any(Number),
        author: { kind: 'sender', sender: 'reminders' },
        state: 'present',
        text: 'water the ferns',
      },
    ],
  });
});

test('it holds a reminder the assistant sets more than a week out under a policy that asks for it', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost({
    ...nixiePolicy,
    'reminders.set': (call) =>
      call.actor.role === 'assistant' && call.input.dueAtMs > call.nowMs + 7 * 86_400_000
        ? { kind: 'hold', reason: 'the owner approves reminders more than a week out' }
        : { kind: 'allow' },
  });

  const assistant = host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant);

  const result = await host.client(assistant).call('reminders.set', {
    text: 'renew the library card',
    dueAtMs: Date.UTC(2031, 3, 4, 9, 0, 0),
  });

  expect(result).toStrictEqual({
    kind: 'held',
    holdID: expect.any(String),
    reason: 'the owner approves reminders more than a week out',
  });
});

test('it runs an approved hold once when the owner approves it twice', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost({
    ...nixiePolicy,
    'reminders.set': (call) =>
      call.actor.role === 'assistant'
        ? { kind: 'hold', reason: "the owner approves the assistant's reminders" }
        : { kind: 'allow' },
  });

  const assistant = host.actors().find((actor) => actor.role === 'assistant');
  const owner = host.actors().find((actor) => actor.role === 'owner');

  invariant(assistant && owner);

  const held = await host.client(assistant).call('reminders.set', {
    text: 'renew the library card',
    dueAtMs: Date.UTC(2031, 3, 4, 9, 0, 0),
  });

  invariant(held.kind === 'held');

  await host.settle(owner, held.holdID, 'approve');

  const second = await host.settle(owner, held.holdID, 'approve');

  expect(second).toStrictEqual({ kind: 'already-settled', verdict: 'approve' });
});

test('it lets the assistant set a reminder more than a week out under the standard policy', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost();

  const assistant = host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant);

  const result = await host.client(assistant).call('reminders.set', {
    text: 'renew the library card',
    dueAtMs: Date.UTC(2031, 3, 4, 9, 0, 0),
  });

  expect(result).toStrictEqual({
    kind: 'done',
    value: {
      kind: 'set',
      reminderID: expect.any(String),
      occurrenceID: expect.any(String),
      dueAtMs: Date.UTC(2031, 3, 4, 9, 0, 0),
    },
  });
});

test('it refuses the assistant forgetting a message, which its grant leaves out', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost();

  const assistant = host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant);

  const result = await host
    .client(assistant)
    .call('conversation.forget', { messageID: crypto.randomUUID() });

  expect(result).toStrictEqual({ kind: 'out-of-scope', operation: 'conversation.forget' });
});

test('it refuses the assistant forgetting a delivered reminder, which its grant leaves out', async () => {
  const ctx = setupTest();

  ctx.install();

  const started = await ctx.startHostAt(Date.UTC(2031, 2, 4, 9, 0, 0));

  const set = await started.client.call('reminders.set', {
    text: 'return the library books',
    dueAtMs: Date.UTC(2031, 2, 4, 9, 1, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

  started.clock.advance(120_000);

  await started.host.idle();

  const assistant = started.host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const result = await started.host
    .client(assistant)
    .call('reminders.forget', { reminderID: set.value.reminderID });

  expect(result).toStrictEqual({ kind: 'out-of-scope', operation: 'reminders.forget' });
});

test('it lets the owner forget a delivered reminder, which erases its conversation copy', async () => {
  const ctx = setupTest();

  ctx.install();

  const started = await ctx.startHostAt(Date.UTC(2031, 2, 4, 9, 0, 0));

  const set = await started.client.call('reminders.set', {
    text: 'renew the parking permit',
    dueAtMs: Date.UTC(2031, 2, 4, 9, 1, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

  started.clock.advance(120_000);

  await started.host.idle();
  await started.client.call('reminders.forget', { reminderID: set.value.reminderID });

  const messages = await started.client.call('conversation.read', {});

  expect(messages).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: expect.any(Number),
        author: { kind: 'sender', sender: 'reminders' },
        state: 'forgotten',
      },
    ],
  });
});

test('it lets the assistant cancel a pending reminder it set', async () => {
  const ctx = setupTest();

  ctx.install();

  const started = await ctx.startHostAt(Date.UTC(2031, 2, 4, 9, 0, 0));

  const assistant = started.host.actors().find((actor) => actor.role === 'assistant');

  invariant(assistant, 'no assistant actor');

  const client = started.host.client(assistant);

  const set = await client.call('reminders.set', {
    text: 'call the plumber back',
    dueAtMs: Date.UTC(2031, 2, 4, 10, 0, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

  const result = await client.call('reminders.cancel', { reminderID: set.value.reminderID });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'cancelled' } });
});

test('it keeps a forgotten reminder copy erased and an unrelated message present after a rebuild', async () => {
  const ctx = setupTest();

  ctx.install();

  const first = await ctx.startHost();

  const firstOwner = first.actors().find((actor) => actor.role === 'owner');

  invariant(firstOwner);

  const firstClient = first.client(firstOwner);

  await firstClient.call('conversation.post', { text: 'the plumber comes on thursday' });

  const set = await firstClient.call('reminders.set', {
    text: 'quince-lantern-7731',
    dueAtMs: Date.UTC(2031, 2, 4, 9, 1, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set');

  ctx.clock.advance(2 * 60_000);

  await first.idle();
  await firstClient.call('reminders.forget', { reminderID: set.value.reminderID });
  await first.stop();

  const opened = openSqliteStore(ctx.config.dataPath);

  invariant(opened.kind === 'opened');
  seedStaleProjections(opened.store);

  opened.store.close();

  const second = await ctx.startHost();

  const owner = second.actors().find((actor) => actor.role === 'owner');

  invariant(owner);

  const messages = await second.client(owner).call('conversation.read', {});

  expect(messages).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: expect.any(String),
        atMs: expect.any(Number),
        author: expect.anything(),
        state: 'present',
        text: 'the plumber comes on thursday',
      },
      {
        messageID: expect.any(String),
        atMs: expect.any(Number),
        author: expect.anything(),
        state: 'forgotten',
      },
    ],
  });
});

test('it leaves no forgotten reminder text in any store file', async () => {
  const ctx = setupTest();

  ctx.install();

  const host = await ctx.startHost();

  const owner = host.actors().find((actor) => actor.role === 'owner');

  invariant(owner);

  const client = host.client(owner);

  const set = await client.call('reminders.set', {
    text: 'marmot-ledger-2290',
    dueAtMs: Date.UTC(2031, 2, 4, 9, 1, 0),
  });

  invariant(set.kind === 'done' && set.value.kind === 'set');

  ctx.clock.advance(2 * 60_000);

  await host.idle();
  await client.call('reminders.forget', { reminderID: set.value.reminderID });
  await host.stop();

  const bytes = ['', '-wal', '-shm']
    .map((suffix) =>
      readFileSync(`${ctx.config.dataPath}${suffix}`, { flag: 'a+' }).toString('latin1'),
    )
    .join('');

  expect(bytes).not.toContain('marmot-ledger-2290');
});

test('it delivers a reminder that came due while stopped once at the next start, with both times readable', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'water the fig tree', startMs + 600_000);
  const late = await ctx.startHostAt(startMs + 10_800_000);

  await late.host.idle();

  const listed = await late.client.call('reminders.list', { include: 'all' });

  expect(late.countKind('conversation.received')).toBe(1);

  expect(listed).toStrictEqual({
    kind: 'done',
    value: [
      {
        reminderID: set.reminderID,
        occurrenceID: set.occurrenceID,
        ownerID: expect.any(String),
        text: 'water the fig tree',
        dueAtMs: startMs + 600_000,
        state: 'delivered',
        attempts: expect.any(Number),
        lastReason: null,
        receipt: expect.any(String),
        createdAtMs: startMs,
        settledAtMs: startMs + 10_800_000,
      },
    ],
  });
});

test('it never delivers an overdue reminder again at the start after its delivery', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  await ctx.setReminderAndStop(startMs, 'water the fig tree', startMs + 600_000);

  const late = await ctx.startHostAt(startMs + 10_800_000);

  await late.host.idle();
  await late.host.stop();

  const again = await ctx.startHostAt(startMs + 21_600_000);

  await again.host.idle();

  again.clock.advance(3_600_000);

  await again.host.idle();

  expect(again.countKind('conversation.received')).toBe(1);
});

test('it delivers a rescheduled reminder only at the new time, across a restart, with the same occurrence', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'return the library books', startMs + 600_000);
  const first = await ctx.startHostAt(startMs + 60_000);

  await first.client.call('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: startMs + 3_600_000,
  });

  first.clock.advance(1_200_000);

  await first.host.idle();

  const receivedAtOldTime = first.countKind('conversation.received');

  await first.host.stop();

  const second = await ctx.startHostAt(startMs + 3_660_000);

  await second.host.idle();

  const listed = await second.client.call('reminders.list', { include: 'all' });

  expect(receivedAtOldTime).toBe(0);

  expect(listed).toStrictEqual({
    kind: 'done',
    value: [
      {
        reminderID: set.reminderID,
        occurrenceID: set.occurrenceID,
        ownerID: expect.any(String),
        text: 'return the library books',
        dueAtMs: startMs + 3_600_000,
        state: 'delivered',
        attempts: expect.any(Number),
        lastReason: null,
        receipt: expect.any(String),
        createdAtMs: startMs,
        settledAtMs: startMs + 3_660_000,
      },
    ],
  });
});

test('it never delivers a cancelled reminder after a restart past its due time', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'renew the parking permit', startMs + 600_000);
  const first = await ctx.startHostAt(startMs + 60_000);

  await first.client.call('reminders.cancel', { reminderID: set.reminderID });
  await first.host.stop();

  const late = await ctx.startHostAt(startMs + 3_600_000);

  await late.host.idle();

  expect(late.countKind('conversation.received')).toBe(0);
});

test('it never delivers a forgotten pending reminder after a restart', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'feed the neighbour cat', startMs + 600_000);
  const first = await ctx.startHostAt(startMs + 60_000);

  await first.client.call('reminders.forget', { reminderID: set.reminderID });
  await first.host.stop();

  const late = await ctx.startHostAt(startMs + 3_600_000);

  await late.host.idle();

  expect(late.countKind('conversation.received')).toBe(0);
});

test.each([
  { offsetMs: 0, when: 'at now' },
  { offsetMs: -1000, when: 'one second before now' },
])('it refuses a new reminder $when and records nothing', async (row) => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const started = await ctx.startHostAt(startMs);

  const result = await started.client.call('reminders.set', {
    text: 'call the vet',
    dueAtMs: startMs + row.offsetMs,
  });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'in-the-past', nowMs: startMs } });
  expect(started.countKind('reminders.set')).toBe(0);
});

test('it refuses a reschedule to now and still delivers at the old time', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'book the boiler service', startMs + 600_000);
  const started = await ctx.startHostAt(startMs + 60_000);

  const result = await started.client.call('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: startMs + 60_000,
  });

  started.clock.advance(600_000);

  await started.host.idle();

  expect(result).toStrictEqual({
    kind: 'done',
    value: { kind: 'in-the-past', nowMs: startMs + 60_000 },
  });

  expect(started.countKind('conversation.received')).toBe(1);
});

test('it fails the start at the projection step, naming the event, when a sealed payload is damaged', async () => {
  const ctx = setupTest();

  ctx.install();

  const startMs = Date.UTC(2031, 6, 12, 8);

  const set = await ctx.setReminderAndStop(startMs, 'collect the dry cleaning', startMs + 600_000);

  ctx.withStoppedStore((store) => {
    seedDamagedPayload(store, set.setEventID);
    seedStaleProjections(store);
  });

  const started = await startNixie(ctx.config, { clock: manualClock(startMs + 60_000) });

  expect(started).toMatchObject({
    kind: 'failed',
    step: 'project',
    error: expect.stringContaining(set.setEventID),
  });
});
