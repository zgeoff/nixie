import type { ToolSurfaceOptions } from '@heynixie/tool-surface';

// How the assistant and its tasks read the tools of the kernel's operations, whose own words name
// no conversation or task.
export const TOOL_WORDING = {
  'kernel.withdraw': {
    name: 'proposal_withdraw',
    description: [
      "Withdraws an open proposal of yours, so it leaves {{ owner.name }}'s list, and returns withdrawn, or closed when it was already answered, lapsed or withdrawn.",
      'Use it when a proposal no longer fits, such as after {{ owner.name }} changed the plan.',
      "You can't withdraw a proposal that only another task made.",
    ].join(' '),
    fields: {
      proposalID:
        'The ID of the proposal, such as qst_7k2m, as the result that waits for approval gave it.',
    },
  },
  'kernel.activity': {
    fields: {
      about:
        'Lists only the actions done for this one thing, such as a task, and those that read or drew on it.',
    },
  },
} as const satisfies NonNullable<ToolSurfaceOptions['tools']>;
