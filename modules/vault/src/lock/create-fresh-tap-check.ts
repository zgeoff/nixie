import { readActionArguments } from '@heynixie/actions';
import { prfUnlockSchema } from '@heynixie/contract';
import type { LogTables, WriteTransaction } from '@heynixie/log/records';
import { queueCommitHook } from '@heynixie/log/records';
import { readActionProposalCall } from '@heynixie/policy/action';
import type { FreshTapCheck, FreshTapRefusal } from '@heynixie/proposals';
import { readProposal } from '@heynixie/proposals';
import type { Kysely } from 'kysely';
import { readEntryFacts } from '../entry/read-entry-facts';
import { readExpectedWindow } from '../tool/read-expected-window';
import { readSecretAccount } from '../tool/read-secret-account';
import type { VaultContext } from '../types';
import type { HeldTaps } from './create-held-taps';
import { openSecretKey } from './open-secret-key';
import { readWantedTap } from './read-wanted-tap';

// The vault's check of a call that needs a fresh tap: a sign_in or a rotate on a locked entry. The
// call reads its secret only inside an action whose answer carried a PRF output that the server
// verified for that action, and the key that output unwraps lives in `heldTaps`.
export function createFreshTapCheck(context: VaultContext, heldTaps: HeldTaps): FreshTapCheck {
  return {
    probeRow: async (db, row) => {
      const call = await readActionProposalCall(context.log, db, row);

      if (call === null) {
        return null;
      }

      const window = readExpectedWindow(call.expectWindow);
      const account = readSecretAccount(call.tool, call.input, window);

      return account === null
        ? null
        : readLockedTarget(db, {
            account,
            actionID: call.actionID,
            revision: window?.entryVersion,
          });
    },
    probeAction: async (db, actionID) => {
      const stored = await readActionArguments(context.log, db, actionID);

      // an action takes the ID of the proposal that was approved, which holds the window it was
      // approved under
      const row = await readProposal(db, actionID);

      const call = row === null ? null : await readActionProposalCall(context.log, db, row);
      const window = readExpectedWindow(call?.expectWindow);

      const account =
        stored === null || stored.arguments === null
          ? null
          : readSecretAccount(stored.tool, stored.arguments, window);

      if (account === null) {
        return null;
      }

      return readLockedTarget(db, { account, actionID, revision: window?.entryVersion });
    },
    open: async (tx, request) => {
      const prf = prfUnlockSchema.safeParse(request.prf);

      if (!prf.success) {
        return 'no_prf';
      }

      if (prf.data.credentialID !== request.credentialID) {
        return 'prf_mismatch';
      }

      const entry = await readEntryFacts(tx, request.target.subject);

      const isChanged =
        entry === null ||
        !entry.isLocked ||
        entry.state === 'forgotten' ||
        (request.target.revision !== null && entry.version !== request.target.revision);

      if (isChanged) {
        return 'changed';
      }

      const opening = await openSecretKey(
        context,
        entry.entryID,
        { credentialID: request.credentialID, output: prf.data.output },
        tx,
      );

      if (opening.kind !== 'opened') {
        return opening.kind === 'no_copy' ? 'no_copy' : ('prf_mismatch' satisfies FreshTapRefusal);
      }

      heldTaps.hold(request.target.actionID, {
        entryID: entry.entryID,
        key: opening.key,
        sequence: await readHeadSequence(tx),
      });

      // the answer may roll back, so the key counts for the sweep only once it committed
      queueCommitHook(tx, () => {
        heldTaps.confirm(request.target.actionID);
      });

      return null;
    },
    probeWanted: async (actionID) => (await readWantedTap(context, heldTaps, actionID)) !== null,
    isHeld: (actionID) => heldTaps.read(actionID) !== null,
    drop: (actionID) => {
      heldTaps.drop(actionID);
    },
  };
}

interface LockedTargetCall {
  readonly account: string;
  readonly actionID: string;
  readonly revision?: number | undefined;
}

async function readLockedTarget(db: Kysely<unknown>, call: LockedTargetCall) {
  const entry = await readEntryFacts(db, call.account);

  return entry !== null && entry.isLocked && entry.state !== 'forgotten'
    ? { actionID: call.actionID, subject: call.account, revision: call.revision ?? null }
    : null;
}

// The sequence of the last record, which a pause after the key opened lies past.
async function readHeadSequence(tx: WriteTransaction): Promise<number> {
  const row = await tx
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select((eb) => eb.fn.max('sequence').as('last'))
    .executeTakeFirst();

  return row?.last ?? 0;
}
