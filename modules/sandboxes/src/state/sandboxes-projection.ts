import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { SANDBOX_KINDS } from '../constants.ts';
import type { SandboxesTables } from '../types.ts';
import { SANDBOX_SCHEMAS } from './sandbox-schemas.ts';

// Every row comes from an event's clear fields, so a forget changes none.
export const SANDBOXES_PROJECTION: Projection<SandboxesTables> = {
  name: 'sandboxes',
  version: '1',
  kinds: Object.values(SANDBOX_KINDS),
  reset: async (db) => {
    await db.deleteFrom('sandboxes_sandboxes').execute();
  },
  apply: async (db, event) => {
    const id = event.subject.id;

    await match(event.kind)
      .with(SANDBOX_KINDS.began, async () => {
        const clear = SANDBOX_SCHEMAS.began.parse(event.clear);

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
      .with(SANDBOX_KINDS.ready, async () => {
        const clear = SANDBOX_SCHEMAS.ready.parse(event.clear);

        if (clear.replaces !== null) {
          await setRow(db, clear.replaces, { state: 'leaving' });
        }

        await setRow(db, id, { state: 'ready' });
      })
      .with(SANDBOX_KINDS.slept, () => setRow(db, id, { is_awake: 0, slept_at_ms: event.atMs }))
      .with(SANDBOX_KINDS.woken, () => setRow(db, id, { is_awake: 1, slept_at_ms: null }))
      .with(SANDBOX_KINDS.leaving, () => setRow(db, id, { state: 'leaving' }))
      .with(SANDBOX_KINDS.gone, async () => {
        await db.deleteFrom('sandboxes_sandboxes').where('sandbox_id', '=', id).execute();
      })
      .otherwise(() => Promise.resolve());
  },
  forget: async () => {},
};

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
