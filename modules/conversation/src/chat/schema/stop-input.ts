import { z } from 'zod';

// Far over what a page of open actions holds.
const MOST_SENDS = 500;
const sendIDs = z.array(z.string().min(1));

export const stopInput = z.strictObject({
  sendIDs: sendIDs
    .max(MOST_SENDS)
    .describe('The queued sends of the conversation that the page shows, which never go.'),
});

export const stopOutput = z.object({ stopped: z.array(z.string()) });
