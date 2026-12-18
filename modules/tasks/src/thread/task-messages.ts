import { messageType } from '@heynixie/threads';
import { z } from 'zod';

const words = z.object({ text: z.string() });

// What a run is for. It stands for the user's own words, as v1 showed a task its brief.
export const brief = messageType({
  value: words,
  words: (shown) => shown.text,
  shownAs: () => 'owner',
});

// Words from the main thread, another task, or nixie's own note on the run.
export const told = messageType({
  value: z.object({ text: z.string(), sender: z.string() }),
  words: (shown) => shown.text,
  shownAs: () => 'task-messages',
});

// A note from tasks itself, such as that the user raised a limit.
export const noted = messageType({ value: words, words: (shown) => shown.text });
export const TASK_MESSAGES = { brief, told, noted } as const;
