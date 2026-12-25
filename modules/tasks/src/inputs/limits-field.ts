import { z } from 'zod';

export const limitsField = z
  .strictObject({
    turns: z.int().positive().optional().describe('The most model turns a run may take.'),
    dollars: z.number().positive().optional().describe('The most US dollars a run may spend.'),
  })
  .describe(
    'The most each run may use, such as { "turns": 40, "dollars": 2 }. Leave a meter out for ' +
      'its default. A run that reaches a limit pauses until {{ owner.name }} raises it.',
  );

export const changeLimitsField = z
  .strictObject({
    turns: z.int().positive().nullable().exactOptional().describe('null goes back to the default.'),
    dollars: z
      .number()
      .positive()
      .nullable()
      .exactOptional()
      .describe('null goes back to the default.'),
  })
  .describe('The most each run may use, from the next run on. Leave a meter out to keep it.');
