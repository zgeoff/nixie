import { requireKeys, wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';

const subject = z.enum(['owner', 'self', 'shared']);

const recalledVersion = {
  change: z.string(),
  state: z.string(),
  text: z.string(),
  about: z
    .string()
    .describe(
      'where the version came from: its ID and version, its date, who noted it, what backs it ' +
        'and who confirmed it, and for a past version the version that replaced it',
    ),
  quote: z.string().exactOptional().describe('the words the version came from'),
  image: z
    .looseObject({ eventID: z.string(), number: wholeNumber() })
    .exactOptional()
    .describe(
      "the owner's photo the version came from: the eventID of the message that holds it and " +
        'its number, which log.read_image opens',
    ),
  model: z.string().nullable().describe('the model that wrote the version'),
};

const historySchema = z
  .array(z.looseObject({ ...recalledVersion, textVersion: wholeNumber() }))
  .exactOptional();

const nestedItemSchema3 = z.strictObject({
  revision: wholeNumber(),
  gist: z.string(),
  topic: z.string(),
  triggers: z.array(z.string()),
});

const labelHistorySchema = z
  .array(nestedItemSchema3)
  .exactOptional()
  .describe('every label set the item has had, oldest first');

const momentsSchema = z
  .array(z.looseObject({ momentID: z.string(), title: z.string() }))
  .exactOptional()
  .describe('the moments linked to the item, each by its momentID and title');

const linkedNote = z.strictObject({
  note: z.string(),
  title: z.string(),
  type: z.string(),
  item: wholeNumber().exactOptional(),
});

const nestedItemSchema2 = z.looseObject({
  ...recalledVersion,
  version: wholeNumber().describe(
    'the number to pass back as the version of memory.edit, retire, pin and unpin',
  ),
  gist: z.string().describe('a one-line summary of the item'),
  topic: z.string().describe('the topic the item belongs to'),
  triggers: z.array(z.string()).describe('the phrases that bring the item up'),
  itemID: z.string(),
  usage: z
    .string()
    .describe(
      'how often searches and pushes surfaced the item, when it last surfaced and when ' +
        'you last recalled it by ID',
    ),
  isPinned: z.boolean(),
  subject: subject.describe(
    'owner for a fact about the owner, shared for something between the owner and you, such as ' +
      'a deal, a nickname or a running joke, self for a self-note you wrote about yourself',
  ),
  disputedBy: wholeNumber()
    .exactOptional()
    .describe('how many notes in your notebook dispute the item; left out at 0'),
  supersededBy: wholeNumber()
    .exactOptional()
    .describe('how many notes in your notebook supersede the item; left out at 0'),
  history: historySchema,
  labelHistory: labelHistorySchema,
  moments: momentsSchema,
  notes: z
    .array(linkedNote)
    .exactOptional()
    .describe(
      'Notes linked to this item, with checklist item numbers where present, when you have notebook.read.',
    ),
  notesCut: z
    .boolean()
    .exactOptional()
    .describe('true when more linked notes exist than fit in the result.'),
});

const itemsSchema = z.array(nestedItemSchema2).exactOptional();

const linesSchema = z
  .array(z.strictObject({ itemID: z.string(), gist: z.string(), subject }))
  .exactOptional()
  .describe('the items under the topic, each by its ID and gist');

const topicsSchema = z
  .array(z.strictObject({ topic: z.string(), subject, items: wholeNumber() }))
  .exactOptional()
  .describe('every topic of the memory index with its subject and item count');

const searchedSchema = z
  .strictObject({
    query: z.string().exactOptional(),
    itemIDs: z.array(z.string()).exactOptional(),
    topic: z.string().exactOptional(),
    topics: z.boolean().exactOptional(),
    subjects: z.array(subject).exactOptional(),
  })
  .describe(
    'the search of the call, copied: its query, itemIDs, topic or topics, and its subjects',
  );

const leftOutSchema = z
  .strictObject({
    count: wholeNumber().describe('the items the result leaves out'),
    itemIDs: z.array(z.string()).describe('the IDs of the items left out, to recall'),
    versions: wholeNumber().describe(
      'the past versions and past label revisions of the first item that the result leaves out',
    ),
  })
  .exactOptional()
  .describe('what the page leaves out because it is capped in size');

const nestedItemSchema = z.strictObject({
  items: itemsSchema,
  lines: linesSchema,
  topics: topicsSchema,
  next: z.string().nullable().exactOptional(),
  searched: searchedSchema,
  leftOut: leftOutSchema,
});

export const recallOutputSchema = requireKeys(nestedItemSchema, 'anyOf', [
  'items',
  'lines',
  'topics',
]);
