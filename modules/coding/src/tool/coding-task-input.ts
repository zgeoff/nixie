import { z } from 'zod';

export const codingTaskInput = z
  .string()
  .describe(
    'The ID of a coding task that has a session, as coding.start or task.list shows ' +
      'it, such as t6m2k9p4xa.',
  );
