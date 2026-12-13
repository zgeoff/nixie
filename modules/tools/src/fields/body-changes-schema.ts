import { z } from 'zod';

export const bodyChangesSchema = z
  .array(
    z.strictObject({
      find: z
        .string()
        .min(1)
        .describe(
          'The exact text to replace, in the same case, such as "due in May". Each change ' +
            'applies to the result of the one before.',
        ),
      replace: z.string().describe('The text to put in its place, or "" to delete it.'),
      all: z
        .boolean()
        .exactOptional()
        .describe(
          'true replaces every match. Leave it out to need exactly one match, so a change ' +
            'that matches twice is refused.',
        ),
    }),
  )
  .min(1)
  .max(50)
  .exactOptional()
  .describe(
    'Up to 50 find and replace pairs, applied in order, such as [{ "find": "May", ' +
      '"replace": "June" }]. When one fails, none applies. Refusals number them from 0.',
  );
