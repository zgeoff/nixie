import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { KernelOperations } from '../../types.ts';
import { ACTIVITY_SCAN_MOST, KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { readActivityPage } from './read-activity-page.ts';

const DESCRIPTION = [
  'Lists the actions taken for {{ owner.name }} and why, as a page of records. Each record has a summary of what the action did, who asked, under what cause, every ruling with its reason, what it read and drew on, how it ended and its sends.',
  'Use it when {{ owner.name }} asks what was done or why, so you answer from the record and not from what you remember.',
  'Pass fromMs and toMs for a stretch of time, about for one thing, and query to find an action by its words.',
  'Records come in the order their results last changed, oldest first unless you pass newestFirst, and a record shows again when its result changes. hasMore says whether more records wait in that order.',
  'A query reads at most 5,000 actions in one call. When isStoppedEarly is true, it stopped there, and an empty page means nothing found yet: read on, as for the next page.',
  "What {{ owner.name }} only looked at is left out, unless you pass that look's actionID.",
  "A record holds no input and no result value. Its summary is null when it was forgotten, can't be read, or only whoever asked may read it.",
].join(' ');

export const READ_IMPACT = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

// Each batch of a query opens its payloads in a few statements, and stays small enough to list its
// IDs in one.
const SCAN_BATCH = 500;

export function buildActivityEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: KernelOperations['kernel.activity'] = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.activityRequest,
    output: KERNEL_OP_SCHEMAS.activityPage,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List what nixie did and why.', fields: [] }),

    // Each record repeats words from what its action read and drew on, so a forget of any of them
    // follows to the page. A read that keeps no result, such as an earlier read of activity, drew
    // on what its own page showed, and its record repeats none of those words.
    sources: (page) =>
      page.records.flatMap((record) => [
        ...record.reads,
        ...(record.sources === 'untraced' || !isResultKept(kit, record.operation)
          ? []
          : record.sources),
      ]),
    apply: async (tx, request) => ({
      kind: 'done',
      value: await readActivityPage(kit.context, kit.enter(tx), {
        request,
        readerID: tx.action.actor.id,
        readingID: tx.action.id,
        scanMost: ACTIVITY_SCAN_MOST,
        scanBatch: SCAN_BATCH,
      }),
    }),
  };

  return { operation, outside: null, impact: null, storesResult: false };
}

// An operation the distribution no longer installs counts as keeping its result, so its record
// still follows what it drew on.
function isResultKept(kit: KernelOpsKit, operation: string): boolean {
  return kit.context.operations.get(operation)?.storesResult ?? true;
}
