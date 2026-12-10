import type { WriteTransaction } from '@heynixie/log/records';
import { readInbox } from '@heynixie/tasks/inbox';
import { buildStepRunID, markBeforeTurnFailure } from '@heynixie/tasks/runner';
import type { StepInput } from '@heynixie/tasks/task';
import type { ToolRun, ToolSession } from '@heynixie/tools/definition';
import type { ApprovedReply } from '@heynixie/tools/run';
import { makeImageReserver } from '../task/make-image-reserver';
import { makeImageRoomHolder } from '../task/make-image-room-holder';
import { makeImageRoomReader } from '../task/make-image-room-reader';
import type { ConversationRun, InStepActions } from '../types';

export interface ApprovedCallsPlan {
  // the session the calls run on
  readonly session: ToolSession;
}

// A call runs under its task run's bounds, as a call the model made in the turn would. The inbox is
// read again, so the turn takes the outcomes.
export async function runApprovedCalls(
  run: ConversationRun,
  input: StepInput,
  plan: ApprovedCallsPlan,
): Promise<StepInput> {
  const actions = run.inStepActions;

  if (actions === undefined || !(await actions.probePending(input.taskID))) {
    return input;
  }

  const images = { spent: { bytes: 0, count: 0 }, budget: run.imageBudget, isCapped: false };

  const token = run.endpoint.startStep(
    buildStepRunID(input),
    {
      ...plan.session,
      reserveImages: makeImageReserver(images),
      readImageRoom: makeImageRoomReader(images),
      ...makeImageRoomHolder(images),
    },
    buildTaskRun(input),
  );

  try {
    return await runApprovedOnToken(run, { actions, input, token: token.token });
  } finally {
    await token.stop();
  }
}

export interface HeldApprovedRun {
  readonly actions: InStepActions;
  readonly input: StepInput;

  // the token of the step that holds the task, which its caller stops
  readonly token: string;

  // the loop step's own check, which each attempt's start runs after its lease check
  readonly requireUncut?: (tx: WriteTransaction) => Promise<void>;
}

// Runs each pending call under a step token its caller holds, and gives the input with the inbox as
// it is after the calls.
export async function runApprovedOnToken(
  run: ConversationRun,
  held: HeldApprovedRun,
): Promise<StepInput> {
  const input = held.input;

  const settled = await held.actions
    .run({
      lease: input.lease,
      runCall: (request) => run.endpoint.runApproved(held.token, request),
      ...(held.requireUncut === undefined ? {} : { requireUncut: held.requireUncut }),
    })
    .catch((error: unknown) => {
      markBeforeTurnFailure(error);
      throw error;
    });

  if (settled.length === 0) {
    return input;
  }

  // an outcome can land behind a message that arrived since the step began, and the read mark
  // moves over a contiguous run of records only, so the turn takes the inbox as it is now
  const inbox = await readInbox(run.context, input.taskID);

  for (const entry of settled) {
    if (entry.reply !== null) {
      keepReply(held.actions.replies, entry.outcomeSequence, entry.reply);
    }
  }

  return { ...input, inbox };
}

export function buildTaskRun(input: StepInput): ToolRun['taskRun'] {
  return input.run === null
    ? undefined
    : { runID: input.run.runID, calls: input.run.opened.limits.calls };
}

// The newest replies a turn may still read: a batch that ends before an outcome leaves its reply
// for a later step, so a reply stays past the step that ran its call.
const keptReplies = 100;

function keepReply(
  replies: Map<number, ApprovedReply>,
  outcomeSequence: number,
  reply: ApprovedReply,
): void {
  replies.set(outcomeSequence, reply);

  for (const sequence of replies.keys()) {
    if (replies.size <= keptReplies) {
      return;
    }

    replies.delete(sequence);
  }
}
