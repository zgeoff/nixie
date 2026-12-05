import type { ActionSettler, SettledAttempt } from '@heynixie/actions';
import { readActionArguments } from '@heynixie/actions';
import type { Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { purchaseSubmittingCodec } from '../record/purchase-submitting-codec';
import type { WalletContext, WalletTables } from '../types';
import { payArguments } from './pay-arguments';
import { writePurchaseRecordedInTransaction } from './write-purchase-recorded';
import type { SubmittingPurchase } from './write-purchase-submitting';

const payTool = 'wallet.pay';

// How the wallet settles a wallet.pay attempt that ended with no result. One that wrote
// `purchase.submitting` may have clicked: a retry is refused, and an answer that it happened or was
// dropped writes `purchase.recorded` from that record. An attempt with none never clicked.
export function buildPurchaseSettler(context: WalletContext): ActionSettler {
  return {
    probeNotReached: async (log, db, attempt) => {
      const submitting = await readSubmitting(log, db, attempt);

      return attempt.tool === payTool && submitting === null;
    },
    probeRetryRefused: async (log, db, attempt) => {
      const submitting = await readSubmitting(log, db, attempt);

      return attempt.tool === payTool && submitting !== null;
    },
    writeAnswered: async (tx, log, answer) => {
      if (answer.tool !== payTool) {
        return;
      }

      const submitting = await readSubmitting(log, tx, answer);

      if (submitting === null) {
        return;
      }

      const isRecorded = await probeRecorded(tx, submitting.purchase);

      if (isRecorded) {
        return;
      }

      const stored = await readActionArguments(log, tx, answer.actionID);

      const parsed = payArguments.safeParse(stored?.arguments);

      await writePurchaseRecordedInTransaction(tx, context, {
        submitting,
        item: parsed.success ? parsed.data.item : '[forgotten]',
        pageTotalMicros: null,
      });
    },
  };
}

const pageSize = 200;

async function readSubmitting(
  log: Log,
  db: Kysely<unknown>,
  attempt: SettledAttempt,
): Promise<SubmittingPurchase | null> {
  const reader = { ...log, writer: { ...log.writer, db } };

  // the newest records come first, because the attempt that asks is the latest one of its task
  for (let beforeSequence = Number.MAX_SAFE_INTEGER; ;) {
    const page = await readRecords(reader, {
      afterSequence: 0,
      beforeSequence,
      thread: attempt.taskID,
      kinds: [purchaseSubmittingCodec.kind],
      order: 'newest',
      limit: pageSize,
    });

    const found = page
      .map((entry) => entry.record.payload)
      .find(
        (payload) =>
          payload['actionID'] === attempt.actionID && payload['attempt'] === attempt.attempt,
      );

    if (found !== undefined) {
      return purchaseSubmittingCodec.parse(found);
    }

    const oldest = page.at(-1);

    if (page.length < pageSize || oldest === undefined) {
      return null;
    }

    beforeSequence = oldest.record.sequence;
  }
}

async function probeRecorded(db: Kysely<unknown>, purchase: string): Promise<boolean> {
  const row = await db
    .$extendTables<WalletTables>()
    .selectFrom('wallet_purchases')
    .select('purchase')
    .where('purchase', '=', purchase)
    .executeTakeFirst();

  return row !== undefined;
}
