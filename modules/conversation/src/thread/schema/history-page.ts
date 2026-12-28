import { z } from 'zod';
import { messageSchema } from '../../chat/schema/message-schema.ts';
import { summarySchema } from './summary-schema.ts';

export const historyPage = summarySchema.extend({
  // Open approval cards, for the user's view.
  questionIDs: z.array(z.string()).exactOptional(),
  items: z.array(messageSchema),
  next: z.string().nullable(),
});

export type HistoryPage = z.infer<typeof historyPage>;
