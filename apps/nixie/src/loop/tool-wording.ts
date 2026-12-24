import type { ToolSurfaceOptions } from '@heynixie/tool-surface';

// How the assistant and its tasks read the tools of the kernel's operations, whose own words name no
// conversation or task. The words are v1's where v1 had the tool.
export const TOOL_WORDING = {
  'kernel.withdraw': {
    name: 'proposal_withdraw',
    description: [
      "Withdraws an open proposal of yours, so it leaves {{ owner.name }}'s list, and returns withdrawn, or closed when it was already answered, lapsed or withdrawn.",
      'Use it when a proposal no longer fits, such as after {{ owner.name }} changed the plan.',
      'You cannot withdraw a proposal that only another task made.',
    ].join(' '),
    fields: {
      proposalID: 'The ID of the proposal, as proposal_list_pending shows it, such as qst_7k2m.',
    },
  },
  'kernel.activity': {
    description: [
      'Lists the actions taken for {{ owner.name }} and why, and returns a page of records: each with a summary of what it did, who asked, under what cause, every ruling with its reason, what it read and drew on, how it ended and its sends.',
      'Use it when {{ owner.name }} asks what was done or why, so you answer from the record and not from what you remember.',
      'To read one stretch of time, pass fromMs and toMs. To read what was done for one thing, such as a task, or what read or drew on it, pass it as about.',
      'To find an action by the words of what it returned or did, pass them as query, with newestFirst: true to find the latest first.',
      'Records come in the order their results last changed, and a record shows again when its result changes.',
      'By default it lists the oldest first, after afterSeq; to read on, pass back nextAfterSeq.',
      'To see the latest first, pass newestFirst: true; to page back, pass back nextBeforeSeq as beforeSeq.',
      "What {{ owner.name }} only looked at is left out, unless you pass that look's actionID.",
      'Each page holds at most limit records: 50 when you leave limit out, and never more than 200. hasMore says whether more records wait in that order.',
      'A query reads at most 5,000 actions in one call. When it stops there before the page is full, isStoppedEarly is true, and an empty page means nothing found yet, not nothing to find: read on with the cursor, as for the next page.',
      "A record holds no input and no result value, and its summary is null when it was forgotten, can't be read, or only whoever asked may read it.",
    ].join(' '),
    fields: {
      about:
        'Lists only the actions done for this one thing, such as a task, and those that read or drew on it.',
    },
  },
} as const satisfies NonNullable<ToolSurfaceOptions['tools']>;
