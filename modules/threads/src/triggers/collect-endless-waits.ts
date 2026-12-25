import type { AnyTrigger } from '../types.ts';
import type { WaitRow } from './types.ts';

type EndlessFields = Pick<WaitRow, 'trigger_name' | 'owner' | 'until_ms'>;

type OfferedTriggers = ReadonlyMap<string, { readonly trigger: Pick<AnyTrigger, 'comesOnce'> }>;

// The waits that never end by themselves. One that comes once ends as it comes, and one that a feature
// set for its asker ends when that feature says. While nothing offers a trigger, nobody can tell
// whether it comes once, so its wait is left out.
export function collectEndlessWaits<Row extends EndlessFields>(
  rows: readonly Row[],
  offers: OfferedTriggers,
): Row[] {
  return rows.filter((row) => {
    const offer = offers.get(row.trigger_name);

    return (
      row.owner !== 'asker' &&
      row.until_ms === null &&
      offer !== undefined &&
      offer.trigger.comesOnce !== true
    );
  });
}
