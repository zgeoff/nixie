import { expect, test } from 'bun:test';
import {
  EVENTS_OWNER,
  buildOwnedProjections,
  openEventLog,
  openLocalKeyRing,
} from '@heynixie/events';
import { buildOwner } from '@heynixie/storage';
import type { WriteTransaction } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { toTagged } from '@zgeoff/std';
import { z } from 'zod';
import { createActsInFlight } from '../act/create-acts-in-flight.ts';
import { createCauseGrants } from '../act/create-cause-grants.ts';
import { createPreparesInFlight } from '../act/create-prepares-in-flight.ts';
import { createFailureRecorder } from '../failures/create-failure-recorder.ts';
import { createInstalledOperations } from '../host/create-installed-operations.ts';
import type { InstalledOperation, KernelEventDraft, KernelWriteTx } from '../kernel-parts.ts';
import { KERNEL_MIGRATIONS } from '../schema/kernel-migrations.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { createWiredRegistry } from '../transactions/create-wired-registry.ts';
import type { ActionID, AnyOperation } from '../types.ts';
import { createSends } from './create-sends.ts';
import { sendsProjection } from './sends-projection.ts';

async function setupTest() {
  const kernelOwner = buildOwner<KernelTables>('kernel', KERNEL_MIGRATIONS);
  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const store = await createTestStore([EVENTS_OWNER, kernelOwner]);

  const ids = {
    uuid: () => crypto.randomUUID(),
    bytes: (count: number) => crypto.getRandomValues(new Uint8Array(count)),
  };

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids,
    projections: [buildOwnedProjections(kernelOwner, [sendsProjection])],
    inMemory: [],
  });

  const clock = manualClock(1000);

  const registry = createWiredRegistry(() => ({
    operations: [],
    subjectTypes: new Set(),
    works: new Set(),
  }));

  const stopping = new AbortController();

  const waterSend: NonNullable<AnyOperation['send']> = {
    intent: z.object({ bed: z.string() }),
    attempt: () => Promise.resolve(null),
    retry: { kind: 'repeatable' },
    record: () => Promise.resolve(),
  };

  const water: AnyOperation = {
    description: 'Waters a garden bed.',
    input: z.object({ bed: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Water a bed', fields: [] }),
    apply: () => ({ kind: 'done', value: null }),
    send: waterSend,
  };

  const stamp: AnyOperation = {
    ...water,
    send: { ...waterSend, intent: z.object({ bed: z.string().transform((bed) => `${bed}!`) }) },
  };

  const operations = new Map<string, InstalledOperation>([
    [
      'garden.water',
      {
        name: 'garden.water',
        feature: 'garden',
        operation: water,
        effects: [],
        outside: null,
        kernelImpact: null,
        storesResult: true,
        broughtBy: null,
      },
    ],
    [
      'garden.stamp',
      {
        name: 'garden.stamp',
        feature: 'garden',
        operation: stamp,
        effects: [],
        outside: null,
        kernelImpact: null,
        storesResult: true,
        broughtBy: null,
      },
    ],
  ]);

  const buildWriteTx = (tx: WriteTransaction): KernelWriteTx => ({
    tx,
    db: kernelOwner.toTables(tx),
    nowMs: clock.now(),
    append: (event: KernelEventDraft) =>
      log.append(tx, {
        ...event,
        payload: event.payload ?? {},
        eventID: ids.uuid(),
        atMs: clock.now(),
        actorID: 'kernel',
      }),
    newID: ids.uuid,
    afterCommit: (hook) => {
      tx.queueCommitHook(hook);
    },
    wired: registry.wireWrite(tx),
    wire: registry.wireWrite,
    scrubText: (text: string) => text,
  });

  const write = <T>(work: (ktx: KernelWriteTx) => Promise<T>) =>
    store.withWriteTransaction((tx) => work(buildWriteTx(tx)));

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const sends = createSends(
    {
      store,
      log,
      clock,
      ids,
      policy: () => Promise.reject(new Error('these tests ask no policy')),
      policyTimeoutMs: 1000,
      resultsKeptMs: null,
      scrubText: (text) => text,
      operations: createInstalledOperations({
        fixed: operations,
        bringers: [],
        taken: new Set(),
        owners: new Map(),
      }),
      inputChecks: [],
      outbox: { get: () => () => Promise.reject(new Error('these tests deliver no notice')) },
      readFileFacts: () => Promise.resolve(null),
      signal: stopping.signal,
      grants: createCauseGrants(),
      allHeld: { isHeld: false },
      restored: { copyID: null },
      acts: createActsInFlight(),
      prepares: createPreparesInFlight(),
      failures: createFailureRecorder({ clock, scrubText: (text) => text, onFailure: () => {} }),
      write,
      read: (work) =>
        store.withReadTransaction((tx) =>
          work({ tx, db: kernelOwner.toTables(tx), nowMs: clock.now() }),
        ),
    },
    () => {
      throw new Error('these tests reach no other kernel area');
    },
  );

  return {
    clock,
    sends,
    write,
    queueSend: (actionID: string, intent: unknown) =>
      write(async (ktx) => {
        const sendID = sends.collect(ktx, {
          actionID: toTagged<ActionID>(actionID),
          operation: 'garden.water',
          intent,
        });

        await sends.flush(ktx, toTagged<ActionID>(actionID), []);

        return sendID;
      }),
    appendSendEvent: (sendID: string, event: Omit<KernelEventDraft, 'subject'>) =>
      write((ktx) => ktx.append({ ...event, subject: { type: 'kernel.send', id: sendID } })),
    eraseEvent: (eventID: string) =>
      store.withWriteTransaction((tx) =>
        log.erase(tx, { eventID }, { actorID: 'owner', atMs: clock.now() }),
      ),
    abandonForCause: (type: string, id: string) =>
      write((ktx) => sends.abandonForCause(ktx, { type, id })),
    abandonForForget: (actionID: string) =>
      write((ktx) => sends.abandonForForget(ktx, [toTagged<ActionID>(actionID)])),
    readSend: (sendID: string) =>
      store.withReadTransaction((tx) =>
        kernelOwner
          .toTables(tx)
          .selectFrom('kernel_sends')
          .selectAll()
          .where('send_id', '=', sendID)
          .executeTakeFirst(),
      ),
  };
}

test('#collect refuses a send intent whose schema changes it when it is read again', async () => {
  const ctx = await setupTest();

  const collecting = ctx.write((ktx) =>
    Promise.resolve(
      ctx.sends.collect(ktx, {
        actionID: toTagged<ActionID>('a-1'),
        operation: 'garden.stamp',
        intent: { bed: 'north' },
      }),
    ),
  );

  await expect(collecting).rejects.toThrow(/must not transform/u);
});

test('#collect refuses a second send in one action', async () => {
  const ctx = await setupTest();

  const collecting = ctx.write((ktx) => {
    ctx.sends.collect(ktx, {
      actionID: toTagged<ActionID>('a-1'),
      operation: 'garden.water',
      intent: { bed: 'north' },
    });

    return Promise.resolve(
      ctx.sends.collect(ktx, {
        actionID: toTagged<ActionID>('a-1'),
        operation: 'garden.water',
        intent: { bed: 'south' },
      }),
    );
  });

  await expect(collecting).rejects.toThrow(/sent twice/u);
});

test('#discard lets a resumed action send once again after its apply threw', async () => {
  const ctx = await setupTest();

  const sendID = await ctx.write((ktx) => {
    ctx.sends.collect(ktx, {
      actionID: toTagged<ActionID>('a-1'),
      operation: 'garden.water',
      intent: { bed: 'north' },
    });

    ctx.sends.discard(ktx, toTagged<ActionID>('a-1'));

    return Promise.resolve(
      ctx.sends.collect(ktx, {
        actionID: toTagged<ActionID>('a-1'),
        operation: 'garden.water',
        intent: { bed: 'north' },
      }),
    );
  });

  expect(sendID).toBeString();
});

test('#collect takes a send again for an action whose earlier transaction rolled back after collecting one', async () => {
  const ctx = await setupTest();

  await Promise.allSettled([
    ctx.write(async (ktx) => {
      ctx.sends.collect(ktx, {
        actionID: toTagged<ActionID>('a-1'),
        operation: 'garden.water',
        intent: { bed: 'north' },
      });

      await ktx.db.selectFrom('kernel_sends').select('send_id').execute();

      throw new Error('the hose burst');
    }),
  ]);

  const sendID = await ctx.queueSend('a-1', { bed: 'south' });
  const send = await ctx.readSend(sendID);

  expect(send).toMatchObject({ action_id: 'a-1', state: 'queued' });
});

test('#flush queues the send due now, with no question that covers it yet', async () => {
  const ctx = await setupTest();
  const sendID = await ctx.queueSend('a-1', { bed: 'north' });
  const send = await ctx.readSend(sendID);

  expect(send).toMatchObject({
    action_id: 'a-1',
    state: 'queued',
    attempts: 0,
    asked_at_ms: null,
    answered_at_ms: null,
    next_attempt_at_ms: 1000,
  });
});

test('#abandonForCause leaves a queued send whose earlier attempt may have happened', async () => {
  const ctx = await setupTest();
  const sendID = await ctx.queueSend('a-1', { bed: 'north' });

  await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-attempt-started',
    clear: { attempt: 1, key: sendID },
  });

  await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-unknown',
    clear: { attempts: 1, streak: 1, probeAtMs: null, reason: null },
  });

  await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-retry-scheduled',
    clear: { nextAtMs: 31_000, isRefusal: false },
  });

  const abandoned = await ctx.abandonForCause('garden.task', 't-1');

  expect(abandoned).toBe(0);
});

test('#abandonForForget leaves a queued send whose earlier attempt may have happened', async () => {
  const ctx = await setupTest();
  const sendID = await ctx.queueSend('a-1', { bed: 'north' });

  await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-attempt-started',
    clear: { attempt: 1, key: sendID },
  });

  await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-unknown',
    clear: { attempts: 1, streak: 1, probeAtMs: null, reason: null },
  });

  await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-retry-scheduled',
    clear: { nextAtMs: 31_000, isRefusal: false },
  });

  const abandoned = await ctx.abandonForForget('a-1');

  expect(abandoned).toBe(0);
});

test('#sweep marks an attempt a crash cut as unknown and retries a repeatable send after the schedule delay', async () => {
  const ctx = await setupTest();
  const sendID = await ctx.queueSend('a-1', { bed: 'north' });

  await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-attempt-started',
    clear: { attempt: 1, key: sendID },
  });

  await ctx.sends.sweep();

  const send = await ctx.readSend(sendID);

  expect(send).toMatchObject({ state: 'queued', unknown_streak: 1, next_attempt_at_ms: 31_000 });
});

test('#waitForOutcome reports a send that waits on the owner as unknown', async () => {
  const ctx = await setupTest();
  const sendID = await ctx.queueSend('a-1', { bed: 'north' });

  await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-attempt-started',
    clear: { attempt: 1, key: sendID },
  });

  await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-unknown',
    clear: { attempts: 1, streak: 1, probeAtMs: null, reason: 'no-retry' },
  });

  const outcome = await ctx.sends.waitForOutcome(sendID, 5000);

  expect(outcome).toStrictEqual({ kind: 'unknown', attempts: 1 });
});

test('#waitForOutcome returns null once the wait runs out on a send still in work', async () => {
  const ctx = await setupTest();
  const sendID = await ctx.queueSend('a-1', { bed: 'north' });

  const waiting = ctx.sends.waitForOutcome(sendID, 5000);

  ctx.clock.advance(5000);

  const outcome = await waiting;

  expect(outcome).toBeNull();
});

test('#waitForOutcome gives the reason of a failed send from its sealed outcome', async () => {
  const ctx = await setupTest();
  const sendID = await ctx.queueSend('a-1', { bed: 'north' });

  await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-outcome',
    clear: { kind: 'failed', by: null, confirmedBy: null },
    payload: { reason: 'the bed is flooded' },
  });

  const outcome = await ctx.sends.waitForOutcome(sendID, 5000);

  expect(outcome).toStrictEqual({ kind: 'failed', reason: 'the bed is flooded' });
});

test.each([
  [{}, { kind: 'abandoned', by: 'ruling' }],
  [{ mayHaveGone: true }, { kind: 'abandoned', by: 'ruling', mayHaveGone: true }],
] as const)(
  '#waitForOutcome reads an abandoned send whose outcome event also says %o',
  async (said, outcome) => {
    const ctx = await setupTest();
    const sendID = await ctx.queueSend('a-1', { bed: 'north' });

    await ctx.appendSendEvent(sendID, {
      kind: 'kernel.send-outcome',
      clear: { kind: 'abandoned', by: 'ruling', confirmedBy: null, ...said },
    });

    const read = await ctx.sends.waitForOutcome(sendID, 5000);

    expect(read).toStrictEqual(outcome);
  },
);

test('#waitForOutcome reads a failed send whose outcome was erased as failed, with no reason', async () => {
  const ctx = await setupTest();
  const sendID = await ctx.queueSend('a-1', { bed: 'north' });

  const ended = await ctx.appendSendEvent(sendID, {
    kind: 'kernel.send-outcome',
    clear: { kind: 'failed', by: null, confirmedBy: null },
    payload: { reason: 'the bed is flooded' },
  });

  await ctx.eraseEvent(ended.eventID);

  const outcome = await ctx.sends.waitForOutcome(sendID, 5000);

  expect(outcome).toStrictEqual({ kind: 'failed', reason: 'failed' });
});
