import type { Projection } from '@heynixie/kernel';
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

    if (event.kind === SANDBOX_KINDS.began) {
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
        })
        .execute();

      return;
    }

    if (event.kind === SANDBOX_KINDS.gone) {
      await db.deleteFrom('sandboxes_sandboxes').where('sandbox_id', '=', id).execute();

      return;
    }

    if (event.kind === SANDBOX_KINDS.ready) {
      const clear = SANDBOX_SCHEMAS.ready.parse(event.clear);

      if (clear.replaces !== null) {
        await db
          .updateTable('sandboxes_sandboxes')
          .set({ state: 'leaving' })
          .where('sandbox_id', '=', clear.replaces)
          .execute();
      }
    }

    await db
      .updateTable('sandboxes_sandboxes')
      .set({ state: event.kind === SANDBOX_KINDS.ready ? 'ready' : 'leaving' })
      .where('sandbox_id', '=', id)
      .execute();
  },
  forget: async () => {},
};
