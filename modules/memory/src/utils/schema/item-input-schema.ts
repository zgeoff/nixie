import { wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';

// The JSON schema of the fields that name one memory item, which the tools that change an item share.
const itemID = z
  .string()
  .describe('The ID of the item, as memory.recall shows it, such as k3v9q2m7xa.');

const version = wholeNumber()
  .min(1)
  .describe(
    'The version you read with memory.recall, such as 3. The call fails when the item ' +
      'changed after you read it.',
  );

const subject = z
  .enum(['owner', 'self', 'shared'])
  .describe(
    'Whose the items are: owner for facts about {{ owner.name }}, shared for what you and ' +
      '{{ owner.name }} share, self for your self-notes.',
  );

export const itemInputSchema = { itemID, version, subject };
