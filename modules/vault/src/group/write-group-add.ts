import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultGroupAddedCodec } from '../record/vault-group-added-codec';
import { readGroupByName } from '../store/read-group-by-name';
import type { VaultContext } from '../types';
import type { GroupWriteRequest } from './types';

export type GroupAddResult =
  | { readonly kind: 'added'; readonly groupID: string }
  | { readonly kind: 'exists' }
  | { readonly kind: 'refused' };

// Adds a group with a name that no live group holds. A removed group's name is free again, and the
// new group gets a new ID, so a rule that named the old one matches nothing.
export function writeGroupAdd(
  context: VaultContext,
  request: GroupWriteRequest,
): Promise<GroupAddResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<GroupAddResult> => {
    if (!(await request.guard(tx))) {
      return { kind: 'refused' };
    }

    if ((await readGroupByName(tx, request.name)) !== undefined) {
      return { kind: 'exists' };
    }

    const groupID = crypto.randomUUID();

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultGroupAddedCodec.kind,
        definitions: context.definitions(),
        payload: vaultGroupAddedCodec.encode({ groupID, name: request.name }),
      },
    ]);

    return { kind: 'added', groupID };
  });
}
