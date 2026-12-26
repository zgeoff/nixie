import { SendRefusedError } from '@heynixie/kernel';
import type { Worker, WorkerContext } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { isRefused } from '../../accounts/is-refused.ts';
import type { CallAccount } from '../../accounts/make-account-caller.ts';
import type { ReadAccountShortID } from '../../accounts/make-short-id-read.ts';
import { toAccountReach } from '../../accounts/to-account-reach.ts';
import type { AccountMemory, BreakParts } from '../../accounts/types.ts';
import { writeRefusedAccounts } from '../../accounts/write-refused-accounts.ts';
import { pickRetry } from '../../checks/pick-retry.ts';
import { ACCOUNT_KINDS, GMAIL_ORIGIN } from '../../constants.ts';
import { readAccount } from '../../state/read-account.ts';
import { readAccounts } from '../../state/read-accounts.ts';
import type { Account, GoogleScope } from '../../types.ts';
import { createGmail } from '../../wire/gmail/create-gmail.ts';
import { readNewMail } from './read-new-mail.ts';
import { readPollStart } from './read-poll-start.ts';
import { writePolled } from './write-polled.ts';
import type { PollTriggers } from './write-polled.ts';

interface PollParts extends BreakParts {
  readonly callAccount: CallAccount;
  readonly memory: Pick<AccountMemory, 'lastWorkedAtMs' | 'polls' | 'refused' | 'shortIDs'>;
  readonly readShortID: ReadAccountShortID;
  readonly triggers: PollTriggers;

  // How often nixie looks in each account.
  readonly everyMs: number;
}

// Looks for new mail in each account that is on and has Gmail, and fires for what came. An account that
// fails waits alone, and its mail is read again from the same place.
export function buildPollMail(parts: PollParts): Worker<GoogleScope> {
  const polls = parts.memory.polls;

  return {
    name: 'poll-mail',
    everyMs: parts.everyMs,

    // It only reads, and the wakes of a pause come once you resume.
    runsWhileHeld: 'only-a-pause',
    wakesOn: { kinds: [ACCOUNT_KINDS.signedIn, ACCOUNT_KINDS.changed] },
    reaches: async (tx) => {
      const accounts = await readAccounts(tx);

      return accounts
        .filter((account) => isPolled(account))
        .map((account) => toAccountReach(account, GMAIL_ORIGIN));
    },
    work: async (context) => {
      // A call of a tool hears a refusal too, and this worker comes round the most often.
      await writeRefusedAccounts(context, parts);

      const every = await context.read((tx) => readAccounts(tx));

      const accounts = every.filter((account) => isPolled(account));

      const live = new Set<string>(accounts.map((account) => account.accountID));

      for (const accountID of polls.keys()) {
        if (!live.has(accountID)) {
          polls.delete(accountID);
        }
      }

      const failures: unknown[] = [];

      for (const account of accounts) {
        const earlier = polls.get(account.accountID);
        const dueAtMs = earlier?.signedInSeq === account.signedInSeq ? earlier.retryAtMs : 0;

        if (context.closing.aborted || dueAtMs > context.atMs) {
          continue;
        }

        const polled = await toSettledResult(pollAccount(context, account, parts));

        if (polled.status === 'fulfilled') {
          polls.set(account.accountID, {
            signedInSeq: account.signedInSeq,
            tries: 0,
            retryAtMs: context.atMs + parts.everyMs,
          });

          continue;
        }

        await writeRefusedAccounts(context, parts);

        const now = await context.read((tx) => readAccount(tx, account.accountID));

        // It broke, or you turned it off or forgot it, while the poll was out.
        if (now === null || !isPolled(now)) {
          polls.delete(account.accountID);
          continue;
        }

        const reason = polled.reason;

        failures.push(reason);

        const shortID = await context.read((tx) => parts.readShortID(tx, account.accountID));

        parts.memory.shortIDs.set(account.accountID, shortID);

        polls.set(
          account.accountID,
          pickRetry(earlier, account, {
            nowMs: context.atMs,
            retryAfterMs: reason instanceof SendRefusedError ? reason.retryAfterMs : null,
          }),
        );
      }

      const dueAtMs = [...polls.values()].map((poll) => poll.retryAtMs);

      return {
        nextAtMs: dueAtMs.length === 0 ? null : Math.min(...dueAtMs),
        failures,
        isStillFailing: [...polls.values()].some((poll) => poll.tries > 0),
      };
    },
  };
}

// The refusal may have come from another service, while Gmail still gives its mail.
function isPolled(account: Account): boolean {
  const isWorking = account.state === 'working' || isRefused(account);

  return account.isOn && isWorking && account.permissions.gmail === 'granted';
}

async function pollAccount(
  context: WorkerContext<GoogleScope>,
  account: Account,
  parts: PollParts,
): Promise<void> {
  const start = await context.read((tx) => readPollStart(tx, account.accountID));

  const gmail = createGmail(parts.callAccount, context, account.accountID);

  const found = await readNewMail(gmail, start);

  await context.write((tx) => writePolled(tx, parts.triggers, { account, start, found }));
}
