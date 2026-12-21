import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { THREADS_MIGRATIONS } from '../schema/threads-migrations.ts';
import type { ThreadsTables } from '../types.ts';
import { THREADS_PROJECTION } from './threads-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<ThreadsTables>('threads', THREADS_MIGRATIONS),
    projection: THREADS_PROJECTION,
    readRows: (db) =>
      db.selectFrom('threads_threads').select(['thread_id', 'is_stepping']).execute(),
  });

  return {
    ...projection,
    appendToThread: (kind: string, threadID: string, clear: object) =>
      projection.append(
        { kind, subject: { type: 'threads.thread', id: threadID }, clear: { ...clear } },
        1000,
      ),
    appendToMessage: (kind: string, messageID: string, clear: object) =>
      projection.append(
        { kind, subject: { type: 'threads.message', id: messageID }, clear: { ...clear } },
        2000,
      ),
  };
}

test.each([
  ['held for the step that acted', { isHeld: true }, []],
  ['dropped by the step that heard it another way', { isHeld: false }, ['threads.dropped']],
])(
  'it leaves the thread at rest when a late result %s is forgotten after its step ended',
  async (_case, held, after) => {
    const ctx = await setupTest();

    await ctx.appendToThread('threads.opened', 'home', {
      feature: 'desk',
      kind: 'desk',
      cause: [],
      startedBy: null,
      withheld: [],
      inheritedUses: [],
    });

    await ctx.appendToMessage('threads.delivered', 'late-1', {
      threadID: 'home',
      type: 'threads.lateResult',
      sender: 'threads',
      keyDigest: 'digest-1',
      from: { kind: 'feature', id: 'threads', actionID: null },
      wakes: true,
      wakesAtMs: 0,
      asks: false,
      answers: null,
      wakesInRow: 0,
      actionID: 'action-1',
      isForUser: false,
      ...held,
    });

    for (const kind of after) {
      await ctx.appendToMessage(kind, 'late-1', {});
    }

    await ctx.appendToThread('threads.step-ended', 'home', {
      nextAtMs: null,
      heardInterrupt: false,
    });

    await ctx.erase({ subject: { type: 'threads.message', id: 'late-1' } });

    const rows = await ctx.readLiveAndRebuilt();

    expect(rows).toStrictEqual({
      live: [{ thread_id: 'home', is_stepping: 0 }],
      rebuilt: [{ thread_id: 'home', is_stepping: 0 }],
    });
  },
);
