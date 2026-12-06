import { boundedText } from '@heynixie/tools/definition';
import { z } from 'zod';

const eventIDPattern = '^[0-9]{1,15}$';

const momentID = z
  .string()
  .describe('The ID of the moment, as moment.find or moment.keep shows it, such as m5t7c3j9qa.');

const version = z
  .int()
  .min(1)
  .describe(
    'The version you read with moment.read or moment.find, such as 2. The call fails ' +
      'when the moment was edited or retired after you read it.',
  );

const firstEventID = z
  .string()
  .regex(new RegExp(eventIDPattern, 'u'))
  .describe(
    'The eventID of the first record of the stretch, in this conversation, as ' +
      'log.read shows it, such as 4182.',
  );

const lastEventID = z
  .string()
  .regex(new RegExp(eventIDPattern, 'u'))
  .describe(
    'The eventID of the last record of the stretch, no earlier than the first, such as 4190.',
  );

const title = boundedText({ minLength: 1, maxLength: 120 }).describe(
  'A short title, up to 120 characters, such as "Agreed the budget for the trip".',
);

export const momentInputSchema = { momentID, version, firstEventID, lastEventID, title };
