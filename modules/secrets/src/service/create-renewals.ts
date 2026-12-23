import type { Worker, WorkerContext } from '@heynixie/kernel';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { SIGN_IN_KINDS } from '../sign-in/sign-in-kinds.ts';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import { RETRY_FIRST_MS, buildRetry } from './build-retry.ts';
import { collectSignInRenewals } from './collect-sign-in-renewals.ts';
import type { RenewalRetry, SignInRenewals } from './collect-sign-in-renewals.ts';
import { readAllOwnSites } from './own-sites.ts';
import type { ServiceParts } from './service-parts.ts';

// The longest the renewal worker sleeps. Each round returns when the next sign-in is due.
const RENEW_LOOK_EVERY_MS = 60 * 60_000;

// The worker that renews sign-ins nobody uses, and those that keep failing.
export function createRenewals(parts: Omit<ServiceParts, 'hooks'>): Worker<ServiceScope> {
  const getRunning = parts.getRunning;
  const holders = parts.holders;
  const kit = parts.kit;
  const readUse = parts.readUse;
  const stored = parts.stored;

  const listSignIns = kit.readPort(async (tx) => {
    const failing = await tx.db.selectFrom('secrets_failing_sign_ins').select('ref').execute();

    return {
      kept: await stored.listRenewedAt(tx),
      sites: await readAllOwnSites(tx),
      failing: new Set(failing.map((row) => row.ref)),
    };
  });

  // In memory, as v1 kept it: a restart tries each failed renewal again at once.
  const retries = new Map<string, RenewalRetry>();

  const readDueSignIns = async (context: WorkerContext<ServiceScope>): Promise<SignInRenewals> => {
    const found = await context.read((tx) => listSignIns(tx.wired));

    const nowMs = getRunning().context.clock.now();

    return collectSignInRenewals({ ...found, holders, retries, nowMs });
  };

  // Renews each sign-in that nobody used for 7 days, as v1 did, so a provider that drops an idle
  // refresh token keeps this one. A busy or broken provider never ends a sign-in: its renewal is
  // tried again after a back-off. A failure that is no refusal is reported once the round ends.
  return kit.worker({
    name: 'renew-sign-ins',
    everyMs: RENEW_LOOK_EVERY_MS,
    backOffMs: RETRY_FIRST_MS,

    // A provider may drop a sign-in that stays idle through a long pause.
    runsWhileHeld: 'paused',

    // One that begins to fail is tried until it works, though nobody uses it.
    wakesOn: { kinds: [SIGN_IN_KINDS.troubleChanged] },
    work: async (context) => {
      const first = await readDueSignIns(context);

      if (first.due.length === 0) {
        return { nextAtMs: first.nextAtMs };
      }

      const failed: unknown[] = [];

      for (const signIn of first.due) {
        if (context.closing.aborted) {
          break;
        }

        try {
          const use = await readUse(signIn);

          await getRunning().door.renew(use);

          retries.delete(signIn.ref);
        } catch (error) {
          const nowMs = getRunning().context.clock.now();

          retries.set(signIn.ref, buildRetry(retries.get(signIn.ref), nowMs));

          if (!(error instanceof SecretRefusedError)) {
            failed.push(error);
          }
        }
      }

      if (failed.length > 0) {
        throw new AggregateError(failed, `${failed.length} sign-ins could not be renewed`);
      }

      const after = await readDueSignIns(context);

      return { nextAtMs: after.nextAtMs };
    },
  });
}
