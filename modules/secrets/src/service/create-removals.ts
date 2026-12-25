import type { ReadTx, Worker } from '@heynixie/kernel';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { SecretRef } from '../stored/types.ts';
import type { SecretOptions } from './attach-use.ts';
import { createRemovalWait } from './create-removal-wait.ts';
import type { ServiceParts } from './service-parts.ts';
import { SITES_KINDS } from './sites-projection.ts';
import type { RemovalOutcome } from './sites-projection.ts';
import { toHolderPrefix } from './to-holder-prefix.ts';
import { waitForTellTimeout } from './wait-for-tell-timeout.ts';

const REMOVE_EVERY_MS = 60_000;
const REMOVE_BACK_OFF_MS = 5000;

export interface Removals {
  readonly worker: Worker<ServiceScope>;

  // Ends once isUnderWay says no, or after the time a provider has to answer.
  readonly waitFor: (isUnderWay: () => Promise<boolean>) => Promise<void>;
}

type RemovalParts = Omit<ServiceParts, 'hooks'> & {
  // each withdrawn secret whose removal has not been written
  readonly readRemoving: (tx: ReadTx<ServiceScope>) => Promise<readonly SecretRef[]>;
};

// Tells each provider that a removed sign-in ended, and then erases it.
export function createRemovals(parts: RemovalParts): Removals {
  const getRunning = parts.getRunning;
  const holders = parts.holders;
  const kit = parts.kit;
  const readUse = parts.readUse;
  const stored = parts.stored;
  const removals = createRemovalWait();
  const listRemoving = kit.readPort(parts.readRemoving);

  // The last step, with what the provider answered, in one commit.
  const writeRemoved = kit.port(async (tx, ref: SecretRef, outcome: RemovalOutcome) => {
    const row = await tx.db
      .selectFrom('secrets_sites')
      .select('subject_id')
      .where('ref', '=', ref)
      .executeTakeFirst();

    await stored.erase(tx, ref);

    if (row !== undefined) {
      await tx.forget({ type: 'secrets.secret', id: row.subject_id });
    }

    await tx.append({
      kind: SITES_KINDS.removed,
      subject: tx.newSubject('secrets.secret'),
      clear: { ref, outcome },
    });
  });

  const tellProvider = async (
    ref: SecretRef,
    own: SecretOptions,
    signal: AbortSignal,
  ): Promise<RemovalOutcome> => {
    const running = getRunning();

    // Its sites and sign-in can't be read, so a provider may still hold it, and nobody can be told.
    const use = await readUse({ ref, options: own }).catch(() => null);

    if (use === null) {
      return 'unknown';
    }

    if (use.grant?.revokeURL === undefined) {
      return 'not-attempted';
    }

    // The provider would end the other sign-in with this one.
    const isShared = await use.grant.readIsShared();

    if (isShared) {
      return 'not-attempted';
    }

    const last = stored.lastSource(ref, (work) => running.context.read(work));

    const told = await running.door.revoke(use, last, signal);

    return told === 'ended' ? 'confirmed' : told;
  };

  // Tells the provider of each removed secret, then erases it. A crash between the two tells it
  // twice, which changes nothing. A secret whose feature is gone has nobody to tell, so it is only
  // erased. A removal that fails is tried again next round, after the ones behind it.
  const worker = kit.worker({
    name: 'remove-secrets',
    everyMs: REMOVE_EVERY_MS,
    backOffMs: REMOVE_BACK_OFF_MS,

    // You ended the sign-in, so a pause doesn't keep it alive at the provider.
    runsWhileHeld: 'only-a-pause',

    // A remove commits its withdrawal on the secret's subject, and the provider is told soon after.
    wakesOn: { subjectTypes: ['secrets.secret'] },
    work: async (context) => {
      const refs = await context.read((tx) => listRemoving(tx.wired));

      const failed: unknown[] = [];

      for (const ref of refs) {
        if (context.closing.aborted) {
          break;
        }

        const own = holders.get(toHolderPrefix(ref));

        const late = new AbortController();

        const signal = AbortSignal.any([context.signal, late.signal]);

        const outcome =
          own === undefined
            ? 'not-attempted'
            : await Promise.race([
                tellProvider(ref, own, signal).catch(() => 'unknown' as const),
                waitForTellTimeout(getRunning().context.clock, signal),
              ]);

        late.abort();

        // nixie is stopping, so the next start tells the provider again.
        if (context.signal.aborted) {
          return;
        }

        try {
          await context.write((tx) => writeRemoved(tx.wired, ref, outcome));

          removals.endRound();
        } catch (error) {
          failed.push(error);
        }
      }

      if (failed.length > 0) {
        throw new AggregateError(failed, `${failed.length} removals could not be written`);
      }
    },
  });

  return {
    worker,
    waitFor: async (isUnderWay) => {
      const over = new AbortController();

      const timeout = waitForTellTimeout(getRunning().context.clock, over.signal);

      await Promise.race([timeout, removals.wait(isUnderWay, over.signal)]);

      over.abort();
    },
  };
}
