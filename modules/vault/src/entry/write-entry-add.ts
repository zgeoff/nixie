import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { toCardBudgetID } from '../card/to-card-budget-id';
import type { CardEntryFields } from '../card/types';
import { vaultEntryAddedCodec } from '../record/vault-entry-added-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { removeSealedKeys } from '../seal/remove-sealed-keys';
import { writeSealedValue } from '../seal/write-sealed-value';
import { readDefaultGroup } from '../store/read-default-group';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { readFreeShortID } from '../store/read-free-short-id';
import { readGroupByName } from '../store/read-group-by-name';
import type { VaultContext } from '../types';
import { readOriginPlaceID } from './read-origin-place-id';

export interface EntryAddRequest {
  readonly label: string;
  readonly origins: readonly string[];
  readonly username: string | null;
  readonly password: string;
  readonly group: string | undefined;
  readonly isAssistantOwned: boolean;

  // 'pending' for a sign-up's entry; an entry added with none is ready
  readonly state?: 'pending';

  // set for a card entry, whose `password` holds the sealed JSON of its number, expiry and code
  readonly card?: CardEntryFields;
  readonly guard: WriteGuard;
}

export type EntryAddResult =
  | { readonly kind: 'added'; readonly account: string }
  | { readonly kind: 'unknown_group' }
  | { readonly kind: 'refused' };

// Adds a password or card entry. The label and the password are sealed in the key store under keys of their
// own, which the record names, so no record, row or log line holds either. A write that does not
// commit, or that throws, removes the keys it made.
export async function writeEntryAdd(
  context: VaultContext,
  request: EntryAddRequest,
): Promise<EntryAddResult> {
  const reader = context.log.writer.db;

  const known =
    request.group === undefined
      ? await readDefaultGroup(reader)
      : await readGroupByName(reader, request.group);

  if (known === undefined) {
    return { kind: 'unknown_group' };
  }

  const placeID = await readOriginPlaceID(context, request.origins[0]);

  const keyIDs: string[] = [];

  try {
    const labelKeyID = await writeSealedValue(context, 'label', request.label);

    keyIDs.push(labelKeyID);

    const secretKeyID = await writeSealedValue(context, 'secret', request.password);

    keyIDs.push(secretKeyID);

    const result = await withWriteTransaction(
      context.log.writer,
      async (tx): Promise<EntryAddResult> => {
        if (!(await request.guard(tx))) {
          return { kind: 'refused' };
        }

        const group =
          request.group === undefined
            ? await readDefaultGroup(tx)
            : await readGroupByName(tx, request.group);

        if (group === undefined) {
          return { kind: 'unknown_group' };
        }

        const account = await readFreeShortID(
          context.createShortID,
          async (shortID) => (await readEntryByAccount(tx, shortID)) !== undefined,
        );

        await writeRecordsInTransaction(tx, context.log, [
          {
            kind: vaultEntryAddedCodec.kind,
            definitions: context.definitions(),
            payload: vaultEntryAddedCodec.encode({
              entryID: crypto.randomUUID(),
              account,
              kind: request.card === undefined ? 'password' : 'card',
              groupID: group.group_id,
              isAssistantOwned: request.isAssistantOwned,
              origins: [...request.origins],
              username: request.username,
              ...(request.state === undefined ? {} : { state: request.state }),
              placeID,
              labelKeyID,
              secretKeyID,
              ...(request.card === undefined
                ? {}
                : {
                    fingerprint: request.card.fingerprint,
                    frameOrigins: [...request.card.frameOrigins],
                    currency: request.card.currency,
                    budget: toCardBudgetID(account),
                  }),
            }),
          },
        ]);

        if (request.card !== undefined) {
          await request.card.hooks.writeBudgetSet(tx, {
            account,
            budgetID: toCardBudgetID(account),
            limitMicros:
              request.card.monthlyBudgetMicros ?? request.card.hooks.defaultMonthlyBudgetMicros,
          });
        }

        await removeKeyMarks(tx, keyIDs);

        return { kind: 'added', account };
      },
    );

    if (result.kind !== 'added') {
      await removeSealedKeys(context, keyIDs);
    }

    return result;
  } catch (error) {
    // a key that this removal misses keeps its mark, and the next start removes it
    await removeSealedKeys(context, keyIDs).catch(() => null);

    throw error;
  }
}
