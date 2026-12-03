// Long enough for a UUID.
export const itemIDMaxLength = 64;

export const recallInputSchema = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description:
        'Words to search for, such as "sister\'s birthday". Pass only one of query, itemIDs, ' +
        'topic and topics. Leave all 4 out to list every active item a page at a time.',
    },
    itemIDs: {
      type: 'array',
      items: { type: 'string', maxLength: itemIDMaxLength },
      maxItems: 100,
      description:
        'The IDs of the items to read, as recall shows them, such as k3v9q2m7xa. When a search ' +
        'or a read by ID leaves items out, pass the IDs in its leftOut here to read them.',
    },
    includeRetired: {
      type: 'boolean',
      description: 'Also return retired items. Leave it out for active items only.',
    },
    includeHistory: {
      type: 'boolean',
      description:
        'Also return every earlier version of each item. Leave it out for the current version only.',
    },
    after: {
      type: 'string',
      pattern: '^[0-9]+$',
      description:
        "The page before's next value, such as 40, to continue a list, a topic or topics. Don't " +
        'pass it with query or itemIDs.',
    },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: 100,
      description: 'The most items a page returns, from 1 to 100. Leave it out for 20.',
    },
    topic: {
      type: 'string',
      minLength: 1,
      maxLength: 40,
      description:
        'A topic, such as home or people/friends, to list the gist of every active, unpinned item ' +
        "under it, sub-topics included. Case doesn't matter. Don't pass includeRetired, " +
        'includeHistory or limit with it.',
    },
    topics: {
      type: 'boolean',
      enum: [true],
      description:
        'Set it to true to list every topic with its subject and item count. Pass no ' +
        'includeRetired, includeHistory or limit with it.',
    },
    subjects: {
      type: 'array',
      items: { type: 'string', enum: ['owner', 'self', 'shared'] },
      minItems: 1,
      maxItems: 3,
      uniqueItems: true,
      description:
        'Return only these subjects: owner for facts about {{ owner.name }}, shared for what ' +
        'you and {{ owner.name }} share, self for your self-notes. Leave it out for all 3.',
    },
  },
  additionalProperties: false,
};
