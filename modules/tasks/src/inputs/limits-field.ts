import { z } from 'zod';

const limitsShape = {
  turns: z.int().positive().optional().describe('The most model turns a run may take.'),
  dollars: z.number().positive().optional().describe('The most US dollars a run may spend.'),
};

export const limitsField = z
  .object(limitsShape)
  .describe(
    'The most each run may use, such as { "turns": 40, "dollars": 2 }. Leave a meter out for ' +
      'its default. A run that reaches a limit pauses until {{ owner.name }} raises it.',
  );
