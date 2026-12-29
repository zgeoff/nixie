import type { Listing } from '../types.ts';

const KERNEL_OPERATION_NAMES: readonly `kernel.${string}`[] = [
  'kernel.answer',
  'kernel.withdraw',
  'kernel.mark-seen',
  'kernel.questions',
  'kernel.list-proposals',
  'kernel.activity',
  'kernel.result',
  'kernel.forget',
  'kernel.actors',
  'kernel.pause',
  'kernel.resume',
  'kernel.status',
];

// What a rule may know of each kernel operation before a host starts: each is its own one effect,
// and only kernel.answer marks free text, in its edits.
export const KERNEL_OPERATION_FACTS: readonly Pick<Listing, 'operation' | 'effects' | 'content'>[] =
  KERNEL_OPERATION_NAMES.map((operation) => ({
    operation,
    effects: [operation],
    content: operation === 'kernel.answer' ? ['edits'] : null,
  }));

// The tool names of the kernel's operations whose own names say nothing to a model.
export const KERNEL_TOOL_NAMES = {
  'kernel.activity': 'actions_list',
  'kernel.actors': 'log_list_actors',
  'kernel.forget': 'log_forget',
  'kernel.pause': 'nixie_pause',
  'kernel.result': 'log_read_result',
  'kernel.resume': 'nixie_resume',
  'kernel.status': 'nixie_status',
  'kernel.list-proposals': 'proposals_list',
  'kernel.withdraw': 'proposals_withdraw',
} as const;
