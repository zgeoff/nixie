import type { ImportRecord } from '@heynixie/events/import';
import {
  ITEM_KINDS,
  ITEM_SUBJECT_TYPE,
  PURCHASE_KINDS,
  PURCHASE_SUBJECT_TYPE,
} from '../constants.ts';
import type { ImportedPurchase, WalletImport } from './types.ts';

// The events that a running wallet writes for the purchases of an earlier nixie.
export function buildWalletRecords(given: WalletImport): readonly ImportRecord[] {
  return given.purchases.flatMap((purchase) => buildPurchaseRecords(purchase, given));
}

const NOTHING = { kind: 'present', payload: {} } as const;

function buildPurchaseRecords(
  purchase: ImportedPurchase,
  given: Omit<WalletImport, 'purchases'>,
): readonly ImportRecord[] {
  const subject = { type: PURCHASE_SUBJECT_TYPE, id: purchase.purchaseID };

  const paid = {
    atMs: purchase.purchasedAtMs,
    actorID: given.assistantID,
    references: [{ role: 'cause', target: { type: 'event', id: purchase.sourceEventID } }] as const,
  };

  return [
    {
      ...paid,
      eventID: given.newID(),
      kind: ITEM_KINDS.kept,
      subject: { type: ITEM_SUBJECT_TYPE, id: purchase.itemID },
      content:
        purchase.item === null
          ? { kind: 'erased', erasedAtMs: null }
          : { kind: 'present', payload: { item: purchase.item } },
    },
    {
      ...paid,
      eventID: given.newID(),
      kind: PURCHASE_KINDS.purchased,
      subject,
      shortID: purchase.shortID,
      clear: {
        actionID: purchase.actionID,
        threadID: purchase.threadID,
        itemID: purchase.itemID,
        purchasedAtMs: purchase.purchasedAtMs,
        amountMicros: purchase.amountMicros,
        currency: purchase.currency,
        pageTotalMicros: purchase.pageTotalMicros,
        chargedMicros: purchase.chargedMicros,
        rate: purchase.rate,
        shop: purchase.shop,
        cardID: purchase.cardID,
        status: purchase.status,
        allowedBy: purchase.allowedBy,
        repeats: purchase.repeats,
      },
      content: NOTHING,
    },
    ...(purchase.notChargedAtMs === null
      ? []
      : [
          {
            eventID: given.newID(),
            atMs: purchase.notChargedAtMs,
            actorID: given.ownerID,
            kind: PURCHASE_KINDS.notCharged,
            subject,
            content: NOTHING,
          },
        ]),
    ...(purchase.cancelledAtMs === null
      ? []
      : [
          {
            eventID: given.newID(),
            atMs: purchase.cancelledAtMs,
            actorID: given.assistantID,
            kind: PURCHASE_KINDS.cancelled,
            subject,
            content: NOTHING,
          },
        ]),
  ];
}
