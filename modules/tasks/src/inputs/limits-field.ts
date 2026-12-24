import { z } from 'zod';

const usesField = z.record(z.string(), z.int().positive());

const USES =
  'How often a run may use one tool, by the tool\'s name, such as { "notebook_write": 5 }. A call past that is refused, and the run goes on.';

export const limitsField = z
  .strictObject({
    turns: z.int().positive().optional().describe('The most model turns a run may take.'),
    dollars: z.number().positive().optional().describe('The most US dollars a run may spend.'),
    uses: usesField.exactOptional().describe(USES),
  })
  .describe(
    'The most each run may use, such as { "turns": 40, "dollars": 2 }. Leave a meter out for ' +
      'its default. A run that reaches its limit of turns or dollars pauses until {{ owner.name }} raises it.',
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
    uses: usesField
      .nullable()
      .exactOptional()
      .describe(`${USES} It replaces every cap the task has, and null takes them all away.`),
  })
  .describe('The most each run may use, from the next run on. Leave a meter out to keep it.');
