import type { WriteGuard } from '@heynixie/log/records';
import type { EntryAddResult } from '../entry/write-entry-add';
import { writeEntryAdd } from '../entry/write-entry-add';
import type { VaultContext } from '../types';
import type { CardSecret } from './card-secret-schema';
import { parseMonthlyBudget } from './parse-monthly-budget';
import { readCardFingerprint } from './read-card-fingerprint';
import type { VaultCardHooks } from './types';

export interface CardAddRequest {
  readonly label: string;
  readonly currency: string | null;
  readonly secret: CardSecret;
  readonly frameOrigins: readonly string[];
  readonly group: string | undefined;

  // the monthly limit in dollars, as text; absent for the wallet's default
  readonly monthlyBudget: string | undefined;
  readonly guard: WriteGuard;
}

export type CardAddResult =
  | EntryAddResult
  | { readonly kind: 'wallet_off' }
  | { readonly kind: 'bad_budget' };

// Adds a card entry. The number, the expiry and the code seal as one secret, as a password seals,
// and the entry keeps only the HMAC of the number. The card's budget record commits with the entry.
export async function writeCardAdd(
  context: VaultContext,
  hooks: VaultCardHooks | null,
  request: CardAddRequest,
): Promise<CardAddResult> {
  if (hooks === null) {
    return { kind: 'wallet_off' };
  }

  const monthlyBudgetMicros =
    request.monthlyBudget === undefined ? null : parseMonthlyBudget(request.monthlyBudget);

  if (request.monthlyBudget !== undefined && monthlyBudgetMicros === null) {
    return { kind: 'bad_budget' };
  }

  return writeEntryAdd(context, {
    label: request.label,
    origins: [],
    username: null,
    password: JSON.stringify(request.secret),
    group: request.group,
    isAssistantOwned: false,
    guard: request.guard,
    card: {
      fingerprint: await readCardFingerprint(context.bindingKey, request.secret.number),
      frameOrigins: request.frameOrigins,
      currency: request.currency,
      monthlyBudgetMicros,
      hooks,
    },
  });
}
