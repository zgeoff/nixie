import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { PURCHASE_PAGE } from './constants.ts';

const ACTION_SUBJECT_TYPE = 'kernel.action';

// What a forget of a payment takes: what it bought, and never the amounts. null for any other action,
// and for a payment that made no purchase.
export async function describePaymentForget(
  subject: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'wallet'> | null> {
  if (subject.type !== ACTION_SUBJECT_TYPE) {
    return null;
  }

  const activity = await read('kernel.activity', { actionID: subject.id });

  if (activity.records[0]?.operation !== 'wallet.pay') {
    return null;
  }

  const purchaseID = await readPurchaseID(subject.id, read, {});

  return purchaseID === null
    ? null
    : {
        lines: [
          {
            sentence:
              'nixie forgets what this payment bought. The amounts, the shop and the date stay on the Wallet page, so each total stays right.',
            items: [],
          },
        ],
        forget: { operation: 'wallet.forget', input: { purchaseID } },
      };
}

interface PurchasesFrom {
  // the last purchase of the page before, or left out for the newest
  readonly before?: string;
}

// The result of a payment that was cut off names no purchase, so the purchases say which one it made.
async function readPurchaseID(
  actionID: string,
  read: ReadAct,
  from: PurchasesFrom,
): Promise<string | null> {
  const listed = await read('wallet.read', { limit: PURCHASE_PAGE, ...from });

  const made = listed.page?.details.find((detail) => detail.actionID === actionID);

  if (made !== undefined || listed.next === null) {
    return made?.purchaseID ?? null;
  }

  return readPurchaseID(actionID, read, { before: listed.next });
}
