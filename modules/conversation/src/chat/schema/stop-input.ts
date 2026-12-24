import { z } from 'zod';

// Far over what a page of open actions holds.
const MOST_SENDS = 500;
const LONGEST_SENTENCE = 1000;

const sendSchema = z.strictObject({
  actionID: z.string().min(1).meta({ field: 'id', subjectType: 'kernel.action' }),
  sendID: z.string().min(1),

  // What the page shows of it, so the assistant can tell two of one tool apart. Left out for an action
  // with private words.
  sentence: z.string().max(LONGEST_SENTENCE).exactOptional(),
});

export const stopInput = z.strictObject({
  sends: z
    .array(sendSchema)
    .max(MOST_SENDS)
    .describe('The queued sends of the conversation that the page shows, which never go.'),
});

export type StopInput = z.infer<typeof stopInput>;

const stoppedSend = z.object({ actionID: z.string(), sendID: z.string() });

export const stopOutput = z.object({ stopped: z.array(stoppedSend) });
