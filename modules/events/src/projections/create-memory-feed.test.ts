import { expect, onTestFinished, test } from 'bun:test';
import type { WriteTransaction } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openLocalKeyRing } from '../crypto/open-local-key-ring.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { openEventLog } from '../open-event-log.ts';
import { buildOwnedProjections } from '../projections/build-owned-projections.ts';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
import { seedDamagedClear, seedDamagedPayload } from '../test-utils/index.ts';
import type {
  AppendDraft,
  MarkedProjection,
  MemoryProjection,
  StoppedProjection,
} from '../types.ts';

async function setupTest() {
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const hookErrors: unknown[] = [];

  const store = await createTestStore([EVENTS_OWNER, NOTES_OWNER], {
    onCommitHookError: (error) => {
      hookErrors.push(error);
    },
  });

  onTestFinished(() => {
    expect(hookErrors).toStrictEqual([]);
  });

  const seen: string[] = [];

  const recorder: MemoryProjection = {
    name: 'recorder',
    kinds: ['notes.written'],
    apply: (event) => {
      seen.push(`load ${event.eventID} ${JSON.stringify(event.data)}`);
    },
    forget: (event) => {
      seen.push(`forget ${event.eventID}`);
    },
    clear: () => {},
  };

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(1)])],
    inMemory: [recorder],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const pairSeen: string[] = [];
  const stopped: StoppedProjection[] = [];
  const skipped: MarkedProjection[] = [];

  const words = new Map<string, unknown>();

  // Holds each note's text, and can't forget one that is stuck.
  const index: MemoryProjection = {
    name: 'index',
    kinds: ['notes.written'],
    apply: (event) => {
      words.set(event.eventID, event.data['text']);
    },
    forget: (event) => {
      if (event.eventID.startsWith('stuck')) {
        throw new Error(`the index is stuck on ${event.eventID}`);
      }

      words.delete(event.eventID);
    },
    clear: () => {
      words.clear();
    },
  };

  const indexLog = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(1)])],
    inMemory: [index],
    onProjectionStopped: (projection) => {
      stopped.push(projection);
    },
    onProjectionMarked: (projection) => {
      skipped.push(projection);
    },
  });

  const fragile: MemoryProjection = {
    name: 'fragile',
    kinds: ['notes.written'],
    apply: (event) => {
      if (event.data['text'] === 'unloadable') {
        throw new Error(`fragile cannot load ${event.eventID}`);
      }
    },
    forget: () => {},
    clear: () => {},
  };

  const steady: MemoryProjection = {
    name: 'steady',
    kinds: ['notes.written', 'events.erased'],
    apply: (event) => {
      pairSeen.push(`steady load ${event.kind} ${event.subject.id}`);
    },
    forget: (event) => {
      pairSeen.push(`steady forget ${event.kind} ${event.subject.id}`);
    },
    clear: () => {},
  };

  const pairLog = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(1)])],
    inMemory: [fragile, steady],
    onProjectionStopped: (projection) => {
      stopped.push(projection);
    },
  });

  return {
    store,
    log,
    seen,
    pairLog,
    pairSeen,
    stopped,
    skipped,
    words,
    indexLog,
    buildNote: (eventID: string, text: string): AppendDraft => ({
      eventID,
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: eventID },
      payload: { text },
    }),
    write: <T>(work: (tx: WriteTransaction) => Promise<T>) => store.withWriteTransaction(work),
    takeHookErrors: () => hookErrors.splice(0),
  };
}

test('it replays committed events into a memory projection once, after the replay commits', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.append(tx, ctx.buildNote('e-1', 'first'));
    await ctx.log.append(tx, ctx.buildNote('e-2', 'second'));
    await ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 });
  });

  const replay = await ctx.write(async (tx) => {
    const result = await ctx.log.replayInMemory(tx);

    return { result, seenInside: [...ctx.seen] };
  });

  expect({ replay, seen: ctx.seen }).toStrictEqual({
    replay: { result: { events: 2 }, seenInside: [] },
    seen: ['forget e-1', 'load e-2 {"text":"second"}'],
  });
});

test('it replays 450 events in 25 statements', async () => {
  const ctx = await setupTest();

  const eventIDs = Array.from({ length: 450 }, (_, index) => `e-${index}`);

  await ctx.write(async (tx) => {
    for (const eventID of eventIDs) {
      await ctx.log.append(tx, ctx.buildNote(eventID, 'one of many'));
    }
  });

  const recorded = ctx.store.recordStatements();

  await ctx.write((tx) => ctx.log.replayInMemory(tx));

  expect(ctx.seen).toHaveLength(450);

  // 7 for each of 3 pages, then the transaction, the key check and the page that finds no more
  expect(recorded).toHaveLength(25);
});

test('it feeds a memory projection an appended event only after its transaction commits', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.replayInMemory(tx));

  const seenInside = await ctx.write(async (tx) => {
    await ctx.log.append(tx, ctx.buildNote('e-1', 'kept'));

    return [...ctx.seen];
  });

  expect({ seenInside, seen: ctx.seen }).toStrictEqual({
    seenInside: [],
    seen: ['load e-1 {"text":"kept"}'],
  });
});

test('it never feeds a memory projection an event whose transaction rolled back', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.replayInMemory(tx));

  const attempt = ctx.write(async (tx) => {
    await ctx.log.append(tx, ctx.buildNote('e-1', 'rolled back'));

    throw new Error('the feature failed after appending');
  });

  await attempt.catch(() => {});

  expect(ctx.seen).toStrictEqual([]);
});

test('it never feeds a memory projection an event whose savepoint rolled back, and feeds the rest', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.replayInMemory(tx));

  await ctx.write(async (tx) => {
    await tx
      .withSavepoint(async (inner) => {
        await ctx.log.append(inner, ctx.buildNote('e-1', 'undone'));

        throw new Error('the step failed');
      })
      .catch(() => {});

    await ctx.log.append(tx, ctx.buildNote('e-2', 'kept'));
  });

  expect(ctx.seen).toStrictEqual(['load e-2 {"text":"kept"}']);
});

test('it feeds a memory projection the forget of an erasure after the erasure commits', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.log.replayInMemory(tx);
    await ctx.log.append(tx, ctx.buildNote('e-1', 'gone soon'));
  });

  await ctx.write((tx) => ctx.log.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }));

  expect(ctx.seen).toStrictEqual(['load e-1 {"text":"gone soon"}', 'forget e-1']);
});

test('it feeds nothing before the replay and loads each earlier event once through the replay', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.append(tx, ctx.buildNote('e-1', 'before')));

  await ctx.write(async (tx) => {
    await ctx.log.append(tx, ctx.buildNote('e-2', 'same transaction, before the replay'));
    await ctx.log.replayInMemory(tx);
    await ctx.log.append(tx, ctx.buildNote('e-3', 'same transaction, after the replay'));
  });

  expect(ctx.seen).toStrictEqual([
    'load e-1 {"text":"before"}',
    'load e-2 {"text":"same transaction, before the replay"}',
    'load e-3 {"text":"same transaction, after the replay"}',
  ]);
});

test('it replays again after a replay whose transaction rolled back, with no event fed twice', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.append(tx, ctx.buildNote('e-1', 'before')));

  const rolledBack = ctx.write(async (tx) => {
    await ctx.log.replayInMemory(tx);

    throw new Error('start failed after the replay');
  });

  await rolledBack.catch(() => {});
  await ctx.write((tx) => ctx.log.append(tx, ctx.buildNote('e-2', 'between')));
  await ctx.write((tx) => ctx.log.replayInMemory(tx));

  expect(ctx.seen).toStrictEqual(['load e-1 {"text":"before"}', 'load e-2 {"text":"between"}']);
});

test('it refuses a second replay once the first committed', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.log.replayInMemory(tx));

  await expect(ctx.write((tx) => ctx.log.replayInMemory(tx))).rejects.toThrow(
    'the memory projections were already replayed; replay them once, at start',
  );
});

test.each([
  { damaged: 'payload', seed: seedDamagedPayload },
  { damaged: 'clear part', seed: seedDamagedClear },
])('it skips an event with a damaged $damaged in the replay, and feeds the others', async (row) => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.indexLog.append(tx, ctx.buildNote('e-1', 'damaged'));
    await ctx.indexLog.append(tx, ctx.buildNote('e-2', 'buy seed'));
  });

  await row.seed(ctx.store, 'e-1');
  await ctx.write((tx) => ctx.indexLog.replayInMemory(tx));

  expect({
    errors: ctx.takeHookErrors().length,
    words: [...ctx.words.keys()],
    stopped: ctx.stopped,
    skipped: ctx.skipped,
  }).toStrictEqual({
    errors: 1,
    words: ['e-2'],
    stopped: [],
    skipped: [{ name: 'index', reason: expect.stringContaining('it skipped event e-1: ') }],
  });
});

test('it feeds the other memory projections an event one of them threw on, and names the one that threw', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.pairLog.replayInMemory(tx));
  await ctx.write((tx) => ctx.pairLog.append(tx, ctx.buildNote('e-1', 'unloadable')));

  expect({ hookErrors: ctx.takeHookErrors(), seen: ctx.pairSeen }).toStrictEqual({
    hookErrors: [
      expect.objectContaining({
        message: 'in-memory projection fragile stopped at event e-1: fragile cannot load e-1',
      }),
    ],
    seen: ['steady load notes.written e-1'],
  });
});

test('it tells the host once of a memory projection that threw, by its name and why', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.pairLog.replayInMemory(tx));
  await ctx.write((tx) => ctx.pairLog.append(tx, ctx.buildNote('e-1', 'unloadable')));
  await ctx.write((tx) => ctx.pairLog.append(tx, ctx.buildNote('e-2', 'unloadable')));

  ctx.takeHookErrors();

  expect(ctx.stopped).toStrictEqual([{ name: 'fragile', reason: 'fragile cannot load e-1' }]);
});

test('it feeds a memory projection that threw no later event, and keeps feeding the others', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.pairLog.replayInMemory(tx));
  await ctx.write((tx) => ctx.pairLog.append(tx, ctx.buildNote('e-1', 'unloadable')));

  ctx.takeHookErrors();

  await ctx.write((tx) => ctx.pairLog.append(tx, ctx.buildNote('e-2', 'unloadable')));

  expect({ hookErrors: ctx.takeHookErrors(), seen: ctx.pairSeen }).toStrictEqual({
    hookErrors: [],
    seen: ['steady load notes.written e-1', 'steady load notes.written e-2'],
  });
});

test('it finishes a replay for the other memory projections when one throws, and names the one that threw', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.pairLog.append(tx, ctx.buildNote('e-1', 'unloadable'));
    await ctx.pairLog.append(tx, ctx.buildNote('e-2', 'kept'));
  });

  await ctx.write((tx) => ctx.pairLog.replayInMemory(tx));

  expect({ hookErrors: ctx.takeHookErrors(), seen: ctx.pairSeen }).toStrictEqual({
    hookErrors: [
      expect.objectContaining({
        message: 'in-memory projection fragile stopped at event e-1: fragile cannot load e-1',
      }),
    ],
    seen: ['steady load notes.written e-1', 'steady load notes.written e-2'],
  });
});

test('it goes live after a replay in which a memory projection threw', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.pairLog.append(tx, ctx.buildNote('e-1', 'unloadable')));
  await ctx.write((tx) => ctx.pairLog.replayInMemory(tx));

  ctx.takeHookErrors();

  await ctx.write((tx) => ctx.pairLog.append(tx, ctx.buildNote('e-2', 'kept')));

  expect({ hookErrors: ctx.takeHookErrors(), seen: ctx.pairSeen }).toStrictEqual({
    hookErrors: [],
    seen: ['steady load notes.written e-1', 'steady load notes.written e-2'],
  });
});

test('it feeds a memory projection that lists the erasure kind the erasure record after the erasure commits', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.pairLog.replayInMemory(tx));
  await ctx.write((tx) => ctx.pairLog.append(tx, ctx.buildNote('e-1', 'kept')));

  await ctx.write((tx) =>
    ctx.pairLog.erase(tx, { eventID: 'e-1' }, { actorID: 'actor-a', atMs: 2 }),
  );

  expect(ctx.pairSeen).toStrictEqual([
    'steady load notes.written e-1',
    'steady forget notes.written e-1',
    'steady load events.erased e-1',
  ]);
});

test('it clears a memory projection that throws from a forget, and feeds it nothing more', async () => {
  const ctx = await setupTest();

  await ctx.write((tx) => ctx.indexLog.replayInMemory(tx));

  await ctx.write(async (tx) => {
    await ctx.indexLog.append(tx, ctx.buildNote('stuck-1', 'the gate code'));
    await ctx.indexLog.append(tx, ctx.buildNote('e-2', 'buy seed'));
  });

  await ctx.write((tx) =>
    ctx.indexLog.erase(tx, { eventID: 'stuck-1' }, { actorID: 'actor-a', atMs: 2 }),
  );

  await ctx.write((tx) => ctx.indexLog.append(tx, ctx.buildNote('e-3', 'sow peas')));

  expect({
    errors: ctx.takeHookErrors().length,
    words: [...ctx.words],
    stopped: ctx.stopped,
  }).toStrictEqual({
    errors: 1,
    words: [],
    stopped: [{ name: 'index', reason: 'the index is stuck on stuck-1' }],
  });
});

test('it skips an erased event that a memory projection cannot forget in the replay, and goes on feeding it', async () => {
  const ctx = await setupTest();

  await ctx.write(async (tx) => {
    await ctx.indexLog.append(tx, ctx.buildNote('stuck-1', 'the gate code'));
    await ctx.indexLog.append(tx, ctx.buildNote('e-2', 'buy seed'));
    await ctx.indexLog.erase(tx, { eventID: 'stuck-1' }, { actorID: 'actor-a', atMs: 2 });
  });

  await ctx.write((tx) => ctx.indexLog.replayInMemory(tx));
  await ctx.write((tx) => ctx.indexLog.append(tx, ctx.buildNote('e-3', 'sow peas')));

  expect({
    errors: ctx.takeHookErrors().length,
    words: [...ctx.words.keys()],
    stopped: ctx.stopped,
    skipped: ctx.skipped,
  }).toStrictEqual({
    errors: 1,
    words: ['e-2', 'e-3'],
    stopped: [],
    skipped: [{ name: 'index', reason: 'it skipped event stuck-1: the index is stuck on stuck-1' }],
  });
});
