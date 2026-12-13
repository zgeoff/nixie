import { z } from 'zod';
import { promptTargets } from './prompt-ids';

export const promptIDInput = z
  .enum([...promptTargets])
  .describe(
    "The prompt: session for the conversation's own prompt, compaction for the instruction " +
      'that shortens a long session, task for a task prompt, or persona for the shared persona.md file.',
  );
