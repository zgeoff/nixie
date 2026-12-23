import { z } from 'zod';

const text = z.string();
const flag = z.boolean();
const count = z.number();
const meters = z.object({ turns: count.nullable(), dollars: count.nullable() });
const context = z.object({ persona: flag, memory: flag });
const source = z.enum(['nixie', 'server', 'trigger']);
const actions = z.array(z.object({ name: text, source }));
const skipReason = z.enum(['held', 'running']);
const waitBreak = z.enum(['match', 'source-gone', 'refused', 'missed', 'held']);
const meter = z.enum(['turns', 'dollars', 'unpriced', 'no-price']);
const runOutcome = z.enum(['done', 'failed', 'stopped']);
const endState = z.enum(['done', 'failed', 'stopped', 'ended', 'skipped']);

// What each event of a task and its runs holds in the clear: IDs, counts and states.
export const WORK_SCHEMAS = {
  created: z.object({ isOngoing: flag, actions: actions.nullable(), context, limits: meters }),
  runOpened: z.object({ taskID: text, threadID: text, limits: meters }),
  replied: z.object({ runID: text }),
  runEnded: z.object({ outcome: runOutcome }),
  ended: z.object({ state: endState }),
  skipped: z.object({ waitID: text, reason: skipReason }),
  waitBroken: z.object({ reason: waitBreak }),
  metered: z.object({ turns: count, dollars: count }),
  limitReached: z.object({ meter }),

  // null once a price is there again, which raises no limit.
  limitsRaised: z.object({ limits: meters.nullable() }),
  toolGone: z.object({ runID: text, actions }),
  transcriptErased: z.object({ threadID: text }),
};
