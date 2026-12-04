import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultOriginAddedCodec } from '../record/vault-origin-added-codec';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';
import { parseOrigins } from './parse-origins';

export interface OriginAddRequest {
  readonly account: string;
  readonly origin: string;

  // the version the call was approved on, so an entry that changed since adds nothing
  readonly version: number;
}

export type OriginAddResult =
  | { readonly kind: 'added'; readonly origins: readonly string[] }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'known' };

// Adds an exact origin to an entry, and raises its version so that an approval of the entry as it
// was no longer matches.
export function writeOriginAdd(
  context: VaultContext,
  request: OriginAddRequest,
): Promise<OriginAddResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<OriginAddResult> => {
    const entry = await readEntryByAccount(tx, request.account);

    if (entry === undefined) {
      return { kind: 'not_found' };
    }

    if (entry.state === 'forgotten') {
      return { kind: 'forgotten' };
    }

    if (entry.version !== request.version) {
      return { kind: 'changed' };
    }

    const origins = parseOrigins(entry.origins);

    if (origins.includes(request.origin)) {
      return { kind: 'known' };
    }

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultOriginAddedCodec.kind,
        definitions: context.definitions(),
        payload: vaultOriginAddedCodec.encode({
          entryID: entry.entry_id,
          origin: request.origin,
          version: entry.version + 1,
        }),
      },
    ]);

    return { kind: 'added', origins: [...origins, request.origin] };
  });
}
