import type { KernelOperationEntry, KernelOpsKit } from '../../kernel-parts.ts';
import type { ActivityPage, ActivityRequest, KernelScope, Operation } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
import { readActivityPage } from './read-activity-page.ts';

const DESCRIPTION = [
  'Lists what nixie did and why: each action with who asked, under what cause, every ruling the policy gave with its reason, what it read, the kind of its result and its sends.',
  'Records come in the order their results last changed, and a record shows again when its result changes.',
  'By default it lists the oldest first, after afterSeq; to read on, pass back nextAfterSeq.',
  'To see the latest first, pass newestFirst: true; to page back, pass back nextBeforeSeq as beforeSeq.',
  'Each page holds at most limit records: 50 when you leave limit out, and never more than 200. hasMore says whether more records wait in that order.',
  'To read one stretch of time, pass fromMs and toMs. To read what was done for one thing, such as a task, and the action that made it, pass it as about.',
  'account says what an action does, in words kept when it ran.',
  'A record holds no input and no result value. To see the questions waiting on an answer, use kernel.questions.',
].join(' ');

export const READ_IMPACT = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

export function buildActivityEntry(kit: KernelOpsKit): KernelOperationEntry {
  const operation: Operation<KernelScope, ActivityRequest, ActivityPage> = {
    description: DESCRIPTION,
    input: KERNEL_OP_SCHEMAS.activityRequest,
    output: KERNEL_OP_SCHEMAS.activityPage,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List what nixie did and why.', fields: [] }),

    // Each record repeats words from what its action touched, so a forget of any of it follows them.
    sources: (page) =>
      page.records.flatMap((record) => [
        ...record.reads,
        ...(record.sources === 'untraced' ? [] : record.sources),
      ]),
    apply: async (tx, request) => ({
      kind: 'done',
      value: await readActivityPage(kit.context, kit.enter(tx), request, tx.action.actor.id),
    }),
  };

  return { operation, outside: null, impact: null, storesResult: false };
}
