import { z } from 'zod';
import { historyPage } from './history-page.ts';

export const historyOutput = z.union([
  historyPage,
  z.object({ messageID: z.string(), text: z.string() }),
]);

export type HistoryOutput = z.infer<typeof historyOutput>;
