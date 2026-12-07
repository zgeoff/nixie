import { readActionArguments } from '@heynixie/actions';
import { prfUnlockSchema } from '@heynixie/contract';
import type { LogTables, WriteTransaction } from '@heynixie/log/records';
import { queueCommitHook } from '@heynixie/log/records';
import { readActionProposalCall } from '@heynixie/policy/action';
import type { FreshTapCheck } from '@heynixie/proposals';
import { readProposal } from '@heynixie/proposals';
import type { Kysely } from 'kysely';
import { readEntryFacts } from '../entry/read-entry-facts';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { readExpectedWindow } from '../tool/read-expected-window';
import { readSecretAccount } from '../tool/read-secret-account';
import type { VaultContext } from '../types';
import type { HeldTaps } from './create-held-taps';
import { openEntryKey } from './open-entry-key';
import { readWantedTap } from './read-wanted-tap';
import { writeLegacyMove } from './write-legacy-move';

// The vault's check of a call that needs a fresh tap: a sign_in or a rotate on a locked entry. The
// call reads its secret only inside an action whose answer carried what opens the entry's key, beside
// an assertion that the server verified for that action. The opened key waits in the held taps.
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
      const entry = await readEntryByAccount(tx, request.target.subject);

      const isChanged =
        entry === undefined ||
        entry.is_locked === 0 ||
        entry.state === 'forgotten' ||
        (request.target.revision !== null && entry.version !== request.target.revision);

      if (isChanged) {
        return 'changed';
      }

      const prf = prfUnlockSchema.safeParse(request.prf);

      // an entry key counts as brought whatever its form, so text that is no key refuses as a key
      // that does not open the entry, and never passes as a call that brought none
      const entryKey = typeof request.entryKey === 'string' ? request.entryKey : '';

      // read before the key is opened, so the key's 2 minutes start as soon as the server has it
      const sequence = await readHeadSequence(tx);

      const opening = await openEntryKey(
        context,
        entry,
        {
          credentialID: request.credentialID,
          ...(prf.success ? { prf: prf.data } : {}),
          ...(request.entryKey === undefined ? {} : { entryKey }),
        },
        tx,
      );

      if (opening.kind !== 'opened') {
        return opening.kind === 'bad_prf' ? 'prf_mismatch' : opening.kind;
      }

      heldTaps.hold(request.target.actionID, {
        entryID: entry.entry_id,
        key: opening.key,
        sequence,
        ...(entry.entry_key_id === null ? { openedBy: request.credentialID } : {}),
      });

      // the answer may roll back, so the key counts for the sweep only once it committed
      queueCommitHook(tx, () => {
        heldTaps.confirm(request.target.actionID);
      });

      return null;
    },

    // An entry locked for its own passkeys moves onto the lock key pair once one of them opened it.
    // A key that its attempt or its 2 minutes took first moves nothing, and the next opening does.
    settle: async (actionID) => {
      const tap = heldTaps.read(actionID);

      if (tap?.openedBy !== undefined) {
        await writeLegacyMove(context, {
          entryID: tap.entryID,
          credentialID: tap.openedBy,
          key: tap.key,
        });
      }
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
