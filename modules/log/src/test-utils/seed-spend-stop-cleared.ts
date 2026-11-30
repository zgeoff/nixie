import { spendStopClearedCodec } from '../pause/spend-stop-cleared-codec';
import type { LogSeederDeps } from './log-seeder-deps';
import { seedRecord } from './seed-record';

// The clear of a spending stop, as a raise of the limit writes it.
export function seedSpendStopCleared(deps: LogSeederDeps) {
  return seedRecord(deps, {
    kind: spendStopClearedCodec.kind,
    payload: spendStopClearedCodec.encode({ reason: 'raised' }),
  });
}
