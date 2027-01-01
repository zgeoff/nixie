import { z } from 'zod';
import { schemas } from '../../ordinary/schemas.ts';

const sendIDs = z.array(z.string().min(1));

export const stopInput = z.strictObject({
  threadID: schemas.threadIDInput,
  sendIDs: sendIDs.describe('The queued sends of the thread that the page shows, which never go.'),
});
