import type { Projection } from '../../core-tier/types.ts';
import type { KernelTables } from '../../schema/kernel-tables.ts';

// Lists the kind so the log takes it. The record is the event itself, read from the log by the
// worker's subject, so no table holds it.
export const WORKER_FAILURES_PROJECTION: Projection<KernelTables> = {
  name: 'kernel-worker-failures',
  version: '1',
  kinds: ['kernel.worker-failed'],
  reset: () => Promise.resolve(),
  apply: () => Promise.resolve(),
  forget: () => Promise.resolve(),
};
