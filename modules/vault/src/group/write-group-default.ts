import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultGroupDefaultSetCodec } from '../record/vault-group-default-set-codec';
import { readGroupByName } from '../store/read-group-by-name';
import type { VaultContext } from '../types';
import type { GroupWriteRequest } from './types';

export type GroupDefaultResult =
  | { readonly kind: 'set' }
  | { readonly kind: 'unknown_group' }
  | { readonly kind: 'refused' };

// Makes a group the one that a sign-up with no group lands in
export function writeGroupDefault(
  context: VaultContext,
  request: GroupWriteRequest,
): Promise<GroupDefaultResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<GroupDefaultResult> => {
    if (!(await request.guard(tx))) {
      return { kind: 'refused' };
    }

    const group = await readGroupByName(tx, request.name);

    if (group === undefined) {
      return { kind: 'unknown_group' };
    }

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultGroupDefaultSetCodec.kind,
        definitions: context.definitions(),
        payload: vaultGroupDefaultSetCodec.encode({ groupID: group.group_id }),
      },
    ]);

    return { kind: 'set' };
  });
}
