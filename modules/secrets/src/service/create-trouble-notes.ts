import type { WiredTx } from '@heynixie/kernel';
import { logFailure } from '../sign-in/log-failure.ts';
import { SIGN_IN_KINDS } from '../sign-in/sign-in-kinds.ts';
import type { ChangedSignIn } from '../sign-in/types.ts';
import type { SecretRef } from '../stored/types.ts';
import type { SignInTrouble } from '../use/types.ts';
import type { ServiceParts } from './service-parts.ts';
import { toHolderPrefix } from './to-holder-prefix.ts';

export interface TroubleNotes {
  readonly noteFailing: (
    wired: WiredTx,
    ref: SecretRef,
    reason: SignInTrouble['reason'],
  ) => Promise<void>;

  // Tells of what a renewal settled, in the write that says so.
  readonly noteRenewed: (wired: WiredTx, ref: SecretRef) => Promise<void>;
}

// Tells a feature when its sign-in begins to fail, works again or ends.
export function createTroubleNotes(
  parts: Pick<ServiceParts, 'getRunning' | 'hooks' | 'kit' | 'stored'>,
): TroubleNotes {
  const getRunning = parts.getRunning;
  const hooks = parts.hooks;
  const kit = parts.kit;
  const stored = parts.stored;

  const writeTrouble = kit.port(
    async (
      tx,
      ref: SecretRef,
      now: ChangedSignIn['now'],
      reason: SignInTrouble['reason'] | null,
    ) => {
      const version = await stored.readKeptVersion(tx, ref);

      const failing = await tx.db
        .selectFrom('secrets_failing_sign_ins')
        .select('ref')
        .where('ref', '=', ref)
        .executeTakeFirst();

      const isKnown = now === 'ended' ? false : (failing !== undefined) === (now === 'failing');

      if (version === null || isKnown) {
        return false;
      }

      await tx.append({
        kind: SIGN_IN_KINDS.troubleChanged,
        subject: tx.newSubject('secrets.secret'),
        clear: { ref, version, now, ...(reason === null ? {} : { reason }) },
      });

      return true;
    },
  );

  // Tells the feature of a change in whether its sign-in renews. What the feature makes of it never
  // undoes what the provider said.
  const noteTrouble = async (
    wired: WiredTx,
    ref: SecretRef,
    now: ChangedSignIn['now'],
    reason: SignInTrouble['reason'] | null,
  ): Promise<void> => {
    const told = hooks.get(toHolderPrefix(ref));

    // Nobody hears of a sign-in that no browser made.
    if (told === undefined) {
      return;
    }

    const isNew = await writeTrouble(wired, ref, now, reason);

    if (!isNew) {
      return;
    }

    try {
      await told.onChanged(wired, { ref, now, reason });
    } catch (error) {
      logFailure(getRunning().context, 'secrets.sign-in-hook-failed', error);
    }
  };

  // What a renewal settled of the version it sent, or null while its answer is out.
  const readRenewed = kit.readPort(async (tx, ref: SecretRef) => {
    const row = await tx.db
      .selectFrom('secrets_secret_current')
      .select(['is_unsure', 'is_ended'])
      .where('ref', '=', ref)
      .executeTakeFirst();

    if (row === undefined || (row.is_unsure === 1 && row.is_ended === 0)) {
      return null;
    }

    return row.is_ended === 1 ? 'ended' : 'working';
  });

  return {
    noteFailing: (wired, ref, reason) => noteTrouble(wired, ref, 'failing', reason),
    noteRenewed: async (wired, ref) => {
      const now = await readRenewed(wired, ref);

      if (now !== null) {
        await noteTrouble(wired, ref, now, null);
      }
    },
  };
}
