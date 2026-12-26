import type { StagedStore } from '@heynixie/v1-import/extension';
import type { ImportedPurchase, WalletImport } from '@heynixie/wallet/import';
import type { V1Purchase } from './types.ts';

export interface ImportMoment extends Pick<StagedStore, 'actors' | 'eventIDOf'> {
  readonly newID: () => string;

  // what each purchase bought, by its short ID, with none for one that v1 forgot
  readonly items: ReadonlyMap<string, string>;
}

// v1's purchases as the wallet takes them. Each keeps its v1 short ID, so what an old message names
// still opens.
export function toWalletImport(
  purchases: readonly V1Purchase[],
  moment: ImportMoment,
): WalletImport {
  return {
    assistantID: moment.actors.assistantID,
    ownerID: moment.actors.ownerID,
    newID: moment.newID,
    purchases: purchases.map((purchase) => toImportedPurchase(purchase, moment)),
  };
}

// No entry has this ID, so the purchase counts among the cards that you forgot.
const GONE_CARD = 'forgotten-card';

function toImportedPurchase(purchase: V1Purchase, moment: ImportMoment): ImportedPurchase {
  return {
    purchaseID: purchase.purchase,
    shortID: purchase.purchase,
    itemID: purchase.purchase,
    item: moment.items.get(purchase.purchase) ?? null,
    sourceEventID: moment.eventIDOf(purchase.sequence),
    actionID: purchase.actionID,
    threadID: toThreadID(purchase.thread),
    purchasedAtMs: purchase.purchasedAtMs,
    amountMicros: purchase.amountMicros,
    currency: purchase.currency,
    pageTotalMicros: purchase.pageTotalMicros,
    chargedMicros: purchase.chargedMicros,
    rate: purchase.rate,
    shop: purchase.merchant,
    cardID: purchase.entryID ?? GONE_CARD,
    status: purchase.status === 'paid' ? 'paid' : 'unconfirmed',
    allowedBy: purchase.allowedBy === 'approval' ? 'approval' : 'rule',
    repeats: purchase.repeats,
    notChargedAtMs:
      purchase.status === 'not_charged'
        ? (purchase.notChargedAtMs ?? purchase.purchasedAtMs)
        : null,
    cancelledAtMs: purchase.cancelledAtMs,
  };
}

// v1 named the thread of a task by the task's ID, and nixie puts it under tasks/.
function toThreadID(thread: string | null): string | null {
  return thread === null || thread === 'conversation' ? thread : `tasks/${thread}`;
}
