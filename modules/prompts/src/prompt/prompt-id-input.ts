import { z } from 'zod';
import { promptIDs } from './prompt-ids';

export const promptIDInput = z
  .enum([...promptIDs])
  .describe(
    'The prompt: content-checker and retirement-checker for the checks that gate what ' +
      "reaches memory, session for the conversation's own prompt, compaction for the " +
      'instruction that shortens a long session, or task for the prompt a task starts from.',
  );
