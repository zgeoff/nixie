import { SendRefusedError } from '@heynixie/kernel';
import type { Worker, WorkerContext } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { isRefused } from '../accounts/is-refused.ts';
import type { CallAccount } from '../accounts/make-account-caller.ts';
import type { ReadAccountShortID } from '../accounts/make-short-id-read.ts';
import { toAccountReach } from '../accounts/to-account-reach.ts';
import type { AccountMemory, BreakParts } from '../accounts/types.ts';
import { readUnnotedEnds, writeEndedAccounts } from '../accounts/write-ended-accounts.ts';
import { writeRefusedAccounts } from '../accounts/write-refused-accounts.ts';
import { writeWorksAgain } from '../accounts/write-works-again.ts';
import {
  ACCOUNT_KINDS,
  ACCOUNT_SUBJECT_TYPE,
  APIS_ORIGIN,
  DAY_MS,
  GMAIL_ORIGIN,
  PERMISSIONS,
  PERMISSION_SCOPES,
} from '../constants.ts';
import { readAccount } from '../state/read-account.ts';
import { readAccounts } from '../state/read-accounts.ts';
import type { Account, GoogleScope, Permission, PermissionState } from '../types.ts';
import { classifyProbe } from './classify-probe.ts';
import { pickRetry } from './pick-retry.ts';
import { PROBE_REQUESTS } from './probe-requests.ts';

interface CheckParts extends BreakParts {
  readonly callAccount: CallAccount;
  readonly memory: Pick<AccountMemory, 'lastWorkedAtMs' | 'refused' | 'retries' | 'shortIDs'>;
  readonly readShortID: ReadAccountShortID;
}

// Makes one cheap read for each permission of each account that is on, once a day and right after a
// sign-in. An answer that says nothing keeps the last result, and that account alone waits. It also
// notes each sign-in that ends, at the time of its end.
export function buildCheckAccounts(parts: CheckParts): Worker<GoogleScope> {
  const retries = parts.memory.retries;

  return {
    name: 'check-accounts',
    everyMs: DAY_MS,
    runsWhileHeld: 'only-a-pause',
    wakesOn: { kinds: [ACCOUNT_KINDS.signedIn, ACCOUNT_KINDS.changed] },
    reaches: async (tx) => {
      const accounts = await readAccounts(tx);

      return accounts
        .filter((account) => isCheckable(account))
        .flatMap((account) =>
          [GMAIL_ORIGIN, APIS_ORIGIN].map((origin) => toAccountReach(account, origin)),
        );
    },
    work: async (context) => {
      const ends = await context.read((tx) => readUnnotedEnds(tx));

      if (ends.length > 0) {
        await context.write((tx) => writeEndedAccounts(tx, parts));
      }

      const every = await context.read((tx) => readAccounts(tx));

      const accounts = every.filter((account) => isCheckable(account));

      const live = new Set<string>(accounts.map((account) => account.accountID));

      for (const accountID of retries.keys()) {
        if (!live.has(accountID)) {
          retries.delete(accountID);
        }
      }

      const failures: unknown[] = [];

      for (const account of accounts) {
        if (context.closing.aborted || pickDueAtMs(account, retries) > context.atMs) {
          continue;
        }

        const checked = await toSettledResult(checkAccount(context, account, parts));

        if (checked.status === 'fulfilled') {
          retries.delete(account.accountID);
          continue;
        }

        await writeRefusedAccounts(context, parts);

        const now = await context.read((tx) => readAccount(tx, account.accountID));

        // It broke, or you turned it off or forgot it, while the check was out.
        if (now === null || !isCheckable(now)) {
          continue;
        }

        const retryAfterMs =
          checked.reason instanceof SendRefusedError ? checked.reason.retryAfterMs : null;

        failures.push(checked.reason);

        const shortID = await context.read((tx) => parts.readShortID(tx, account.accountID));

        parts.memory.shortIDs.set(account.accountID, shortID);

        retries.set(
          account.accountID,
          pickRetry(retries.get(account.accountID), account, {
            nowMs: context.atMs,
            retryAfterMs,
          }),
        );
      }

      const after = await context.read((tx) => readAccounts(tx));

      // An end that came during this round lies before now, so the next round follows at once.
      const endsAtMs = after.flatMap((account) =>
        account.endsAtMs === null || account.endsAtMs <= context.atMs ? [] : [account.endsAtMs],
      );

      const checksAtMs = after
        .filter((account) => isCheckable(account))
        .map((account) => pickDueAtMs(account, retries));

      const dueAtMs = [...endsAtMs, ...checksAtMs];

      return {
        nextAtMs: dueAtMs.length === 0 ? null : Math.min(...dueAtMs),
        failures,
        isStillFailing: retries.size > 0,
      };
    },
  };
}

// A sign-in that no longer renews is tried again by what keeps it. One that renews and that Google
// refuses all the same is tried here.
function isCheckable(account: Account): boolean {
  return account.isOn && (account.state === 'working' || isRefused(account));
}

function pickDueAtMs(account: Account, retries: AccountMemory['retries']): number {
  const retry = retries.get(account.accountID);

  if (retry?.signedInSeq === account.signedInSeq) {
    return retry.retryAtMs;
  }

  if (isRefused(account)) {
    return 0;
  }

  return account.checkedAtMs === null ? 0 : account.checkedAtMs + DAY_MS;
}

// Throws for an answer that says nothing of the permission, with how long Google asks to wait.
async function checkAccount(
  context: WorkerContext<GoogleScope>,
  account: Account,
  parts: CheckParts,
): Promise<void> {
  const found: Partial<Record<Permission, PermissionState>> = {};

  for (const permission of PERMISSIONS) {
    // What you left out on Google's page stays out, though a narrower permission can pass its read.
    if (!account.scopes.includes(PERMISSION_SCOPES[permission])) {
      found[permission] = 'left-out';
      continue;
    }

    const reply = await parts.callAccount(context, account.accountID, PROBE_REQUESTS[permission]);

    const state = classifyProbe(reply);

    if (state === null) {
      const retryAfterMs = reply.kind === 'rate-limited' ? reply.retryAfterMs : null;

      throw new SendRefusedError(`Google answered the check of ${permission} with ${reply.kind}`, {
        changed: 'nothing',
        ...(retryAfterMs === null ? {} : { retryAfterMs }),
      });
    }

    found[permission] = state;
  }

  await context.write(async (tx) => {
    const now = await readAccount(tx, account.accountID);

    // You signed in again or forgot it while the check was out, so a newer check comes or none.
    if (now?.signedInSeq !== account.signedInSeq) {
      return;
    }

    const subject = { type: ACCOUNT_SUBJECT_TYPE, id: account.accountID } as const;

    await tx.append({
      kind: ACCOUNT_KINDS.checked,
      subject,
      clear: { permissions: { ...found } },
    });

    if (isRefused(now)) {
      await tx.append({
        kind: ACCOUNT_KINDS.changed,
        subject,
        clear: { now: 'working', why: null, lastWorkedAtMs: tx.nowMs },
      });

      await writeWorksAgain(tx, parts.desk, now);
    }
  });
}
