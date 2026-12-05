import { probeActionWantingTap, readActionArguments } from '@heynixie/actions';
import { prfUnlockSchema } from '@heynixie/contract';
import type { LogTables } from '@heynixie/log/records';
import { readActionProposalCall } from '@heynixie/policy/action';
import type { FreshTapCheck, FreshTapTarget } from '@heynixie/proposals';
import { readProposal } from '@heynixie/proposals';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { WalletContext, WalletTables } from '../types';

// how long a tap waits for its attempt, as the vault's taps do
const tapLifetimeMs = 120_000;

// The wallet's check of a purchase that repeats. A purchase on a locked card takes the vault's check,
// which opens the card's key. The tap opens nothing for a card that is not locked, so this check
// holds a marker that says the answer carried its tap, for the action's next attempt.
export function createPayFreshTapCheck(context: WalletContext): FreshTapCheck {
  const held = new Map<string, { readonly sequence: number; readonly timer: Timer }>();

  const drop = (actionID: string): void => {
    const marker = held.get(actionID);

    if (marker !== undefined) {
      clearTimeout(marker.timer);

      held.delete(actionID);
    }
  };

  return {
    probeRow: async (db, row) => {
      const call = await readActionProposalCall(context.log, db, row);

      return call === null || call.tool !== 'wallet.pay'
        ? null
        : readRepeatingTarget(db, {
            actionID: call.actionID,
            input: call.input,
            window: call.expectWindow,
          });
    },
    probeAction: async (db, actionID) => {
      const stored = await readActionArguments(context.log, db, actionID);

      if (stored === null || stored.tool !== 'wallet.pay') {
        return null;
      }

      // an action takes the ID of the proposal that was approved, which holds the window it was
      // approved under
      const row = await readProposal(db, actionID);

      const call = row === null ? null : await readActionProposalCall(context.log, db, row);

      return readRepeatingTarget(db, {
        actionID,
        input: stored.arguments,
        window: call?.expectWindow,
      });
    },
    open: async (tx, request) => {
      const prf = prfUnlockSchema.safeParse(request.prf);

      if (!prf.success) {
        return 'no_prf';
      }

      if (prf.data.credentialID !== request.credentialID) {
        return 'prf_mismatch';
      }

      const entry = await readCard(tx, request.target.subject);

      const isChanged =
        entry === undefined ||
        entry.state === 'forgotten' ||
        (request.target.revision !== null && entry.version !== request.target.revision);

      if (isChanged) {
        return 'changed';
      }

      drop(request.target.actionID);

      const timer = setTimeout(() => {
        drop(request.target.actionID);
      }, tapLifetimeMs);

      timer.unref();
      held.set(request.target.actionID, { sequence: await readHeadSequence(tx), timer });

      return null;
    },
    probeWanted: async (actionID) => {
      const marker = held.get(actionID);

      if (marker === undefined) {
        return false;
      }

      const isWanted = await probeActionWantingTap(
        context.log.writer.db,
        actionID,
        marker.sequence,
      );

      if (!isWanted) {
        drop(actionID);
      }

      return isWanted;
    },
    isHeld: (actionID) => held.has(actionID),
    drop,
  };
}

const windowSchema = z.object({ account: z.string(), entryVersion: z.number() });
const repeatsSchema = z.object({ repeats: z.enum(['monthly', 'yearly']) });

interface PayTapCall {
  readonly actionID: string;
  readonly input: unknown;
  readonly window: unknown;
}

// The target of a purchase that repeats on a card that is not locked, or null
async function readRepeatingTarget(
  db: Kysely<unknown>,
  call: PayTapCall,
): Promise<FreshTapTarget | null> {
  const repeats = repeatsSchema.safeParse(call.input);
  const window = windowSchema.safeParse(call.window);

  if (!repeats.success || !window.success) {
    return null;
  }

  const card = await readCard(db, window.data.account);

  return card === undefined || card.isLocked
    ? null
    : {
        actionID: call.actionID,
        subject: window.data.account,
        revision: window.data.entryVersion,
      };
}

async function readCard(db: Kysely<unknown>, account: string) {
  const row = await db
    .$extendTables<WalletTables>()
    .selectFrom('vault_entries')
    .select(['is_locked', 'state', 'version'])
    .where('account', '=', account)
    .executeTakeFirst();

  return row === undefined
    ? undefined
    : { isLocked: row.is_locked === 1, state: row.state, version: row.version };
}

// The sequence of the last record, which a pause after the tap lies past
async function readHeadSequence(db: Kysely<unknown>): Promise<number> {
  const row = await db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select((builder) => builder.fn.max('sequence').as('last'))
    .executeTakeFirst();

  return row?.last ?? 0;
}
