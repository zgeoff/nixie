import { z } from 'zod';
import { WATCHED_EVENTS } from '../constants.ts';

const common = {
  codingID: z.string(),

  // The service that was connected then.
  serviceID: z.string(),

  // The event that keeps its name, its brief and its repository.
  wordsID: z.string(),
  threadID: z.string().nullable(),
  watched: z.array(z.enum(WATCHED_EVENTS)),
};

export const startIntent = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('start'),
    ...common,
    target: z.string(),
    agent: z.string().nullable(),
    model: z.string().nullable(),
  }),
  z.object({ kind: z.literal('join'), ...common, externalID: z.string() }),
]);

export type StartIntent = z.infer<typeof startIntent>;
