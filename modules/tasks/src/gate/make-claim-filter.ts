import type { CommitFilter, RecordKind } from '@heynixie/log/records';
import { hasWrittenTable } from '@heynixie/log/records';
import { holdSources } from './hold-sources';

// The tables every claim reads: its leases and the task gate's. A hold that a feature adds names its
// own.
const claimTables: readonly string[] = ['leases', 'tasks', 'nixie_pause', 'pause_exemptions'];

// The gate reads this kind from the records table itself, as no projection holds it.
const gateKinds: readonly RecordKind[] = ['task.limits_raised'];

// Passes each commit that can give a claim work: one that writes a table the claim reads, which are
// `tables` and those every claim reads, or that lifts a task's limit.
export function makeClaimFilter(tables: readonly string[]): CommitFilter {
  return (commit) =>
    hasWrittenTable(commit, [
      ...tables,
      ...claimTables,
      ...holdSources.list().flatMap((source) => source.tables),
    ]) || gateKinds.some((kind) => commit.kinds.has(kind));
}
