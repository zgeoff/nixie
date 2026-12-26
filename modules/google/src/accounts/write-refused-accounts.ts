import type { WorkerContext } from '@heynixie/kernel';
import { readAccount } from '../state/read-account.ts';
import type { GoogleScope } from '../types.ts';
import type { AccountMemory, BreakParts } from './types.ts';
import { writeBrokenAccount } from './write-broken-account.ts';

interface RefusedParts extends BreakParts {
  readonly memory: Pick<AccountMemory, 'lastWorkedAtMs' | 'refused'>;
}

// Notes each account whose sign-in Google refused though it renews. Any call can hear that refusal, and
// a worker writes it down.
export async function writeRefusedAccounts(
  context: Pick<WorkerContext<GoogleScope>, 'write'>,
  parts: RefusedParts,
): Promise<void> {
  const refused = parts.memory.refused;

  for (const [accountID, signedInSeq] of refused) {
    await context.write(async (tx) => {
      const account = await readAccount(tx, accountID);

      // You signed in again, or it broke in another way, since Google refused it.
      if (account?.signedInSeq === signedInSeq && account.state === 'working') {
        await writeBrokenAccount(tx, account, { now: 'failing', why: 'unauthorised' }, parts);
      }
    });

    // A call may have heard a refusal of a newer sign-in meanwhile.
    if (refused.get(accountID) === signedInSeq) {
      refused.delete(accountID);
    }
  }
}
