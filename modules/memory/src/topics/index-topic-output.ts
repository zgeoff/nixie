import { field } from '@heynixie/kernel';
import { z } from 'zod';

const gist = z.object({ itemID: field.id('memory.item'), shortID: z.string(), gist: z.string() });

// itemID is its newest item, whose topic gave the name.
const subTopic = z.object({
  name: z.string(),
  count: z.int(),
  itemID: field.id('memory.item'),
});

// One topic of the index, by its whole path. A folded one gives the gists of its newest items alone.
export const indexTopicOutput = z.object({
  subject: z.enum(['owner', 'shared', 'self']),
  topic: z.string(),
  count: z.int(),
  isFolded: z.boolean(),
  gists: z.array(gist),

  // the sub-topics of a topic that is folded whole
  subTopics: z.array(subTopic).optional(),
});

export type IndexTopic = z.infer<typeof indexTopicOutput>;
