import type { WriteGuard } from '@heynixie/log/records';
import type { EntryAddResult } from '../entry/write-entry-add';
import { writeEntryAdd } from '../entry/write-entry-add';
import type { VaultContext } from '../types';
import type { CardSecret } from './card-secret-schema';
import { readCardFingerprint } from './read-card-fingerprint';

export interface CardAddRequest {
  readonly label: string;
  readonly secret: CardSecret;
  readonly group: string | undefined;
  readonly guard: WriteGuard;
}

export type CardAddResult = EntryAddResult | { readonly kind: 'wallet_off' };

// Adds a card entry. The number, the expiry and the code seal as one secret, as a password seals,
// and the entry keeps only the HMAC of the number. A card needs the wallet, so the vault adds none
// while the wallet is off.
export async function writeCardAdd(
  context: VaultContext,
  isCardsOn: boolean,
  request: CardAddRequest,
): Promise<CardAddResult> {
  if (!isCardsOn) {
    return { kind: 'wallet_off' };
  }

  return writeEntryAdd(context, {
    label: request.label,
    origins: [],
    username: null,
    password: JSON.stringify(request.secret),
    group: request.group,
    isAssistantOwned: false,
    guard: request.guard,
    card: { fingerprint: await readCardFingerprint(context.bindingKey, request.secret.number) },
  });
}
