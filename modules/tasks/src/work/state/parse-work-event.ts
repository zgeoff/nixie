import { z } from 'zod';
import { TASK_KINDS } from '../constants.ts';

const text = z.string();
const flag = z.boolean();
const count = z.number();
const nothing = z.object({});
const meters = z.object({ turns: count.nullable(), dollars: count.nullable() });
const context = z.object({ persona: flag, memory: flag });
const source = z.enum(['nixie', 'server', 'trigger']);
const actions = z.array(z.object({ name: text, source }));
const skipReason = z.enum(['held', 'running']);
const waitBreak = z.enum(['match', 'source-gone', 'refused', 'missed', 'held']);
const meter = z.enum(['turns', 'dollars', 'unpriced', 'no-price']);
const runOutcome = z.enum(['done', 'failed', 'stopped']);
const endState = z.enum(['done', 'failed', 'stopped', 'ended', 'skipped']);

const created = z.object({
  isOngoing: flag,
  actions: actions.nullable(),
  context,
  limits: meters,
});

const runOpened = z.object({ taskID: text, threadID: text, limits: meters });
const replied = z.object({ runID: text });
const runEnded = z.object({ outcome: runOutcome });
const ended = z.object({ state: endState });
const skipped = z.object({ waitID: text, reason: skipReason });
const waitBroken = z.object({ reason: waitBreak });
const metered = z.object({ turns: count, dollars: count });
const limitReached = z.object({ meter });

// null once a price is there again, which raises no limit.
const limitsRaised = z.object({ limits: meters.nullable() });
const toolGone = z.object({ runID: text, actions });
const transcriptErased = z.object({ threadID: text });

// What each event of a task and its runs holds in the clear: IDs, counts and states.
const workEvent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal(TASK_KINDS.created), clear: created }),
  z.object({ kind: z.literal(TASK_KINDS.runOpened), clear: runOpened }),
  z.object({ kind: z.literal(TASK_KINDS.replied), clear: replied }),
  z.object({ kind: z.literal(TASK_KINDS.runEnded), clear: runEnded }),
  z.object({ kind: z.literal(TASK_KINDS.ending), clear: nothing }),
  z.object({ kind: z.literal(TASK_KINDS.ended), clear: ended }),
  z.object({ kind: z.literal(TASK_KINDS.skipped), clear: skipped }),
  z.object({ kind: z.literal(TASK_KINDS.waitBroken), clear: waitBroken }),
  z.object({ kind: z.literal(TASK_KINDS.waitSet), clear: nothing }),
  z.object({ kind: z.literal(TASK_KINDS.woken), clear: nothing }),
  z.object({ kind: z.literal(TASK_KINDS.metered), clear: metered }),
  z.object({ kind: z.literal(TASK_KINDS.limitReached), clear: limitReached }),
  z.object({ kind: z.literal(TASK_KINDS.limitsRaised), clear: limitsRaised }),
  z.object({ kind: z.literal(TASK_KINDS.toolGone), clear: toolGone }),
  z.object({ kind: z.literal(TASK_KINDS.transcriptErased), clear: transcriptErased }),
]);

export type WorkEvent = z.infer<typeof workEvent>;

export function parseWorkEvent(kind: string, clear: unknown): WorkEvent {
  return workEvent.parse({ kind, clear: clear ?? {} });
}
