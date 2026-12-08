import type { ActionSettler, SettledAttempt } from '@heynixie/actions';
import { readActionArguments } from '@heynixie/actions';
import type { Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { Kysely, Transaction } from 'kysely';
import { purchaseSubmittingCodec } from '../record/purchase-submitting-codec';
import type { WalletContext, WalletTables } from '../types';
import { payArguments } from './pay-arguments';
import { writePurchaseRecordedInTransaction } from './write-purchase-recorded';
import type { SubmittingPurchase } from './write-purchase-submitting';

const payTool = 'wallet.pay';

// How the wallet settles a wallet.pay attempt that ended with no result. One that wrote
// `purchase.submitting` may have clicked, so it settles as an unconfirmed purchase with no question
// to the user, and a retry is refused. An attempt with none never clicked.
export function buildPurchaseSettler(context: WalletContext): ActionSettler {
  return {
    probeNotReached: async (log, db, attempt) => {
      const submitting = await readSubmitting(log, db, attempt);

      return attempt.tool === payTool && submitting === null;
    },
    probeUnconfirmed: async (log, db, attempt) => {
      const submitting = await readSubmitting(log, db, attempt);

      return attempt.tool === payTool && submitting !== null;
    },
    writeUnconfirmed: async (tx, log, attempt) => {
      await writeSettledPurchase(context, { tx, log, attempt, status: 'unconfirmed' });
    },
    probeRetryRefused: async (log, db, attempt) => {
      const submitting = await readSubmitting(log, db, attempt);

      return attempt.tool === payTool && submitting !== null;
    },
    writeAnswered: async (tx, log, answer) => {
      await writeSettledPurchase(context, {
        tx,
        log,
        attempt: answer,
        status: answer.choice === 'happened' ? 'paid' : 'unconfirmed',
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

interface SettledPurchase {
  readonly tx: Transaction<unknown>;
  readonly log: Log;
  readonly attempt: SettledAttempt;
  readonly status: 'paid' | 'unconfirmed';
}

// Writes the purchase of a settled attempt from its submitting record, unless one is written
async function writeSettledPurchase(
  context: WalletContext,
  settled: SettledPurchase,
): Promise<void> {
  if (settled.attempt.tool !== payTool) {
    return;
  }

  const submitting = await readSubmitting(settled.log, settled.tx, settled.attempt);

  if (submitting === null) {
    return;
  }

  const isRecorded = await probeRecorded(settled.tx, submitting.purchase);

  if (isRecorded) {
    return;
  }

  const stored = await readActionArguments(settled.log, settled.tx, settled.attempt.actionID);

  const parsed = payArguments.safeParse(stored?.arguments);

  await writePurchaseRecordedInTransaction(settled.tx, context, {
    submitting,
    item: parsed.success ? parsed.data.item : '[forgotten]',
    pageTotalMicros: submitting.pageTotalMicros ?? null,
    status: settled.status,
  });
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
