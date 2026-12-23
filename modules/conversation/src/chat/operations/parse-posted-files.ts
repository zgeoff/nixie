import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const storedFiles = z.object({ fileIDs: z.array(z.string()).optional() });

// The files that a message holds, or undefined when it holds none. The thread checked the words.
export function parsePostedFiles(value: unknown): readonly string[] | undefined {
  return parseStored('threads.delivered', storedFiles, value).fileIDs;
}
