import { expect, test } from 'bun:test';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createProjectionStore } from '../test-utils/create-projection-store.ts';
import { CREDITS_PROJECTION } from './credits-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: KERNEL_OWNER,
    projection: CREDITS_PROJECTION,
    readRows: (db) => db.selectFrom('kernel_credits').selectAll().orderBy('subject_id').execute(),
  });

  return {
    ...projection,
    ruleAction: (item: string, atMs: number) =>
      projection.append(
        {
          kind: 'kernel.action-ruled',
          subject: { type: 'kernel.action', id: 'action-1' },
          clear: {
            position: atMs,
            check: 'new',
            phase: 'commit',
            ruling: 'allow',
            credits: [{ item: { type: 'gate.rule', id: item }, version: 1 }],
          },
        },
        atMs,
      ),
    rulePlace: (item: string, atMs: number) =>
      projection.append(
        {
          kind: 'kernel.reach-ruled',
          subject: { type: 'kernel.worker', id: `round-${atMs}` },
          clear: {
            work: 'mail.poll',
            ruling: 'allow',
            place: 'place-1',
            credits: [{ item: { type: 'gate.rule', id: item }, version: 1 }],
          },
        },
        atMs,
      ),
  };
}

test('it holds the newest time each item decided on an action or a place, live and rebuilt', async () => {
  const ctx = await setupTest();

  await ctx.ruleAction('dawn', 1500);
  await ctx.rulePlace('dawn', 1800);
  await ctx.rulePlace('dusk', 1600);
  await ctx.ruleAction('dusk', 1700);

  const rows = [
    { subject_type: 'gate.rule', subject_id: 'dawn', last_at_ms: 1800 },
    { subject_type: 'gate.rule', subject_id: 'dusk', last_at_ms: 1700 },
  ] as const;

  const read = await ctx.readLiveAndRebuilt();

  expect(read).toStrictEqual({ live: [...rows], rebuilt: [...rows] });
});
