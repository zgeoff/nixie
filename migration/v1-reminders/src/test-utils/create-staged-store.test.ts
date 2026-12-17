import { expect, test } from 'bun:test';
import { buildTimerSetDraft } from '@heynixie/scheduling';
import { createStagedStore } from './create-staged-store.ts';

async function setupTest() {
  return { staged: await createStagedStore() };
}

test('it folds an imported timer event into a scheduling row', async () => {
  const ctx = await setupTest();

  const draft = buildTimerSetDraft({
    key: 'reminders/o-1',
    topic: 'reminders',
    dueAtMs: Date.parse('2026-12-16T05:00:00.000Z'),
    payload: {},
  });

  await ctx.staged.importRecords([
    {
      eventID: ctx.staged.ids.uuid(),
      atMs: Date.parse('2026-12-16T00:00:00.000Z'),
      actorID: ctx.staged.target.actors.ownerID,
      kind: draft.kind,
      subject: draft.subject,
      content: { kind: 'present', payload: draft.payload },
    },
  ]);

  const timers = await ctx.staged.readTimerRows();

  expect(timers).toStrictEqual([
    {
      topic: 'reminders',
      due_at_ms: Date.parse('2026-12-16T05:00:00.000Z'),
      next_try_at_ms: Date.parse('2026-12-16T05:00:00.000Z'),
      state: 'pending',
    },
  ]);
});
