import type { Projection } from '@heynixie/kernel';
import { GROUP_KINDS, GROUP_SUBJECT_TYPE } from '../constants.ts';
import type { VaultTables } from '../types.ts';
import { parseVaultEvent } from './parse-vault-event.ts';

export const GROUPS_PROJECTION: Projection<VaultTables> = {
  name: 'groups',
  version: 1,
  kinds: Object.values(GROUP_KINDS),
  reset: async (db) => {
    await db.deleteFrom('vault_groups').execute();
  },
  apply: async (db, event) => {
    if (event.kind === GROUP_KINDS.added) {
      await db
        .insertInto('vault_groups')
        .values({
          group_id: event.subject.id,
          name: parseVaultEvent.groupName(event.data),
          is_default: 0,
        })
        .execute();
    } else if (event.kind === GROUP_KINDS.removed) {
      await db.deleteFrom('vault_groups').where('group_id', '=', event.subject.id).execute();
    } else {
      await db.updateTable('vault_groups').set({ is_default: 0 }).execute();

      await db
        .updateTable('vault_groups')
        .set({ is_default: 1 })
        .where('group_id', '=', event.subject.id)
        .execute();
    }
  },
  forget: async (db, event) => {
    if (event.subject.type === GROUP_SUBJECT_TYPE) {
      await db.deleteFrom('vault_groups').where('group_id', '=', event.subject.id).execute();
    }
  },
};
