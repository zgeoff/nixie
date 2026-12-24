import { threads } from '@heynixie/threads';
import { z } from 'zod';

// Wakes a new script's thread for its first step.
export const startMessage = threads.messages.type({ value: z.object({}), isForThread: true });
