import type { Worker } from '@heynixie/kernel';
import { COMPUTER_KINDS } from '../constants.ts';
import { connectWith, openWithLast } from '../session/open-desktop.ts';
import type { DesktopPlan } from '../session/open-desktop.ts';
import { readOpenings } from '../state/read-openings.ts';
import { readSitesToClear } from '../state/read-sites-to-clear.ts';
import type { ComputerScope } from '../types.ts';

const HOUR_MS = 60 * 60_000;

// Takes a forgotten sign-in out of the browser at once. When nothing may open the desktop now, the
// next act that opens it does this first.
export function buildClearSites(plan: DesktopPlan): Worker<ComputerScope> {
  return {
    name: 'clear-sites',
    everyMs: HOUR_MS,
    backOffMs: { first: 60_000, longest: HOUR_MS },
    wakesOn: { kinds: [COMPUTER_KINDS.siteNoted] },
    work: async (context) => {
      const noted = await context.read(readSitesToClear);

      if (noted.clearingIDs.length === 0) {
        return;
      }

      const openings = await context.read(readOpenings);
      const sandbox = await openWithLast(plan, openings, context.signal);

      if (sandbox === 'none') {
        return;
      }

      if (sandbox === null) {
        throw new Error('the computer moves to a new version, so its sites are cleared later');
      }

      // Connecting clears them.
      const desktop = await connectWith(plan, sandbox, context);

      await desktop[Symbol.asyncDispose]();
    },
  };
}
