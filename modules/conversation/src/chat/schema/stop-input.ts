import { z } from 'zod';

const sendIDs = z.array(z.string().min(1));

export const stopInput = z.strictObject({
  sendIDs: sendIDs.describe(
    'The queued sends of the conversation that the page shows, which never go.',
  ),
});
