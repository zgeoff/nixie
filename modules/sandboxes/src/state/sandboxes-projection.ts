import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { SANDBOX_KINDS } from '../constants.ts';
import type { SandboxesTables } from '../types.ts';
import { parseSandboxClear } from './parse-sandbox-clear.ts';

// Every row comes from an event's clear fields, so a forget changes none.
export const SANDBOXES_PROJECTION: Projection<SandboxesTables> = {
  name: 'sandboxes',
  version: 3,
  kinds: Object.values(SANDBOX_KINDS),
  reset: async (db) => {
    await db.deleteFrom('sandboxes_sandboxes').execute();
  },
  apply: writeEvent,
  forget: (db, event, isReplaying) =>
    isReplaying === true ? writeEvent(db, event) : Promise.resolve(),
};

async function writeEvent(
  db: Parameters<Projection<SandboxesTables>['apply']>[0],
  event: EventEnvelope,
): Promise<void> {
  const id = event.subject.id;

  await match(parseSandboxClear(event.kind, event.clear))
    .with({ kind: SANDBOX_KINDS.began }, async (began) => {
      const clear = began.clear;

      await db
        .insertInto('sandboxes_sandboxes')
        .values({
          sandbox_id: id,
          kind: clear.kind,
          key: clear.key,
          state: 'began',
          spec: clear.spec,
          matters: clear.matters ? 1 : 0,
          is_awake: 1,
          slept_at_ms: null,
        })
        .execute();
    })
    .with({ kind: SANDBOX_KINDS.ready }, async (ready) => {
      const clear = ready.clear;

      if (clear.replaces !== null) {
        await setRow(db, clear.replaces, { state: 'leaving' });
      }

      await setRow(db, id, { state: 'ready' });
    })
    .with({ kind: SANDBOX_KINDS.slept }, () =>
      setRow(db, id, { is_awake: 0, slept_at_ms: event.atMs }),
    )
    .with({ kind: SANDBOX_KINDS.woken }, () => setRow(db, id, { is_awake: 1, slept_at_ms: null }))
    .with({ kind: SANDBOX_KINDS.leaving }, () => setRow(db, id, { state: 'leaving' }))
    .with({ kind: SANDBOX_KINDS.gone }, async () => {
      await db.deleteFrom('sandboxes_sandboxes').where('sandbox_id', '=', id).execute();
    })
    .exhaustive();
}

type Db = Parameters<Projection<SandboxesTables>['apply']>[0];

async function setRow(
  db: Db,
  id: string,
  values: Partial<
    Pick<SandboxesTables['sandboxes_sandboxes'], 'state' | 'is_awake' | 'slept_at_ms'>
  >,
): Promise<void> {
  await db.updateTable('sandboxes_sandboxes').set(values).where('sandbox_id', '=', id).execute();
}
