import { match } from 'ts-pattern';
import type { HealthRead } from './types.ts';

// How nixie is as a whole, in one sentence. Failing advice leaves the status ready, so a ready nixie
// can still have a part that needs a look.
export function formatHealthStatus(report: HealthRead): string {
  return match(report.status)
    .with('unready', () => 'nixie can’t work right now.')
    .with('degraded', () => 'nixie works, but something it needs isn’t well.')
    .with('ready', () =>
      report.parts.every((part) => part.isReady)
        ? 'All is well.'
        : 'nixie works, and something needs a look.',
    )
    .exhaustive();
}
