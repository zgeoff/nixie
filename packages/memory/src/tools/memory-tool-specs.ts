import type { JsonObject, Ref } from '@heynixie/core';
import { ITEM_SUBJECT_TYPE } from '../constants.ts';

// A tool the model loop offers, which it answers by calling the named operation with the model's
// input as it is.
export interface MemoryToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
  readonly operation: string;

  // The items whose text a done result holds, so forgetting one erases the transcript's copy.
  readonly sources?: (value: unknown) => readonly Ref[];
}

const item = {
  type: 'string',
  description: 'The item ID or the short ID that memory_recall shows, such as k3v9x0q2ab.',
} as const;

const version = {
  type: 'integer',
  minimum: 1,
  description: 'The version that memory_recall shows for the item, such as 2.',
} as const;

const labels = {
  gist: {
    type: 'string',
    maxLength: 200,
    description: 'One line that says what the item is about, such as "library opening hours".',
  },
  topic: {
    type: 'string',
    maxLength: 100,
    description: 'A topic path that groups the item with others, such as home/garden.',
  },
  triggers: {
    type: 'array',
    maxItems: 10,
    items: { type: 'string', maxLength: 100 },
    description: 'Phrases that bring the item into a turn that mentions them, such as ["dentist"].',
  },
} as const;

const content = {
  text: {
    type: 'string',
    description:
      'The fact, in your own words. At most 6,000 characters for a self-note and 2,000 for anything else.',
  },
  subject: {
    type: 'string',
    enum: ['owner', 'shared', 'self'],
    description:
      'Whose the item is: owner for a fact about the owner; shared for something between you two, such as a running joke; self for a note in your own voice about yourself.',
  },
  eventIDs: {
    type: 'array',
    maxItems: 20,
    items: { type: 'string' },
    description:
      'The IDs of the events the fact came from, such as a message of the owner or a tool result, so the owner can check the memory against where it came from.',
  },
  until: {
    type: ['string', 'null'],
    description:
      'When the fact stops being true, as an ISO time with an offset, such as 2026-10-19T23:59:59+01:00. After it, the item leaves search and turns.',
  },
  ...labels,
} as const;

// The memory tools a model may call. Forgetting stays with the owner, so no tool forgets.
export const MEMORY_TOOL_SPECS: readonly MemoryToolSpec[] = [
  {
    name: 'memory_remember',
    operation: 'memory.remember',
    sources: (value) => collectWrittenSources(value),
    description:
      'Remembers one new fact as a memory item, so it informs what you say and do later, and returns the item ID, short ID and version. Use it when the owner tells you something worth keeping, or when you learn something about yourself. To change an item that exists, use memory_edit. It refuses text with an invisible character, an until that has passed, and a cited event it cannot read.',
    inputSchema: {
      type: 'object',
      properties: {
        ...content,
        isPinned: {
          type: 'boolean',
          description: 'Pin the item into every turn. Leave it out to leave the item unpinned.',
        },
      },
      required: ['text', 'subject'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_edit',
    operation: 'memory.edit',
    sources: (value) => collectWrittenSources(value),
    description:
      "Writes a new version of a memory item, keeping each field you leave out, and returns its new version. Use it when a remembered fact changes or was wrong. To stop using an item without changing it, use memory_retire. It refuses a version other than the item's current one, so recall the item first.",
    inputSchema: {
      type: 'object',
      properties: { item, version, ...content },
      required: ['item', 'version'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_recall',
    operation: 'memory.recall',
    sources: (value) => collectRecalledSources(value),
    description:
      'Finds memory items by the words and the meaning of a query, or reads the items you name, and returns each with its text, labels, version, sources and whether it is pinned. Use it before you answer from memory, and before you edit, retire or pin an item. A query searches only items in use; name an item to read a retired one. It returns at most 50 items.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          maxLength: 2000,
          description:
            'What to look for, such as "when the library closes". Leave it out to list the newest items.',
        },
        items: {
          type: 'array',
          maxItems: 100,
          items: { type: 'string' },
          description:
            'Item IDs or short IDs to read, in the order you want them. Send either query or items.',
        },
        subjects: {
          type: 'array',
          items: { type: 'string', enum: ['owner', 'shared', 'self'] },
          description: 'Keep only items of these subjects. Leave it out for every subject.',
        },
        includeRetired: {
          type: 'boolean',
          description: 'List retired items too. Leave it out to list only items in use.',
        },
        includeHistory: {
          type: 'boolean',
          description:
            'Add every earlier version of each item. Leave it out for the current version only.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'The most items to return. Leave it out for 20.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'memory_retire',
    operation: 'memory.retire',
    sources: () => [],
    description:
      'Retires a memory item, which keeps it for history but takes it out of search and turns, and returns its version. Use it when a fact no longer holds. To bring it back, use memory_restore; to change it, use memory_edit.',
    inputSchema: {
      type: 'object',
      properties: { item, version },
      required: ['item', 'version'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_restore',
    operation: 'memory.restore',
    sources: () => [],
    description:
      'Brings a retired memory item back into search and turns, and returns its version. Use it when a retired fact holds again. It refuses an item whose until has passed; edit until first.',
    inputSchema: {
      type: 'object',
      properties: { item, version },
      required: ['item', 'version'],
      additionalProperties: false,
    },
  },
  {
    name: 'memory_pin',
    operation: 'memory.pin',
    sources: () => [],
    description:
      "Pins a memory item into every turn, or unpins it, and returns its version. Use it for a fact you need in nearly every conversation, such as the owner's name. It refuses a pin when the pinned items would pass their shared size budget; unpin another item first.",
    inputSchema: {
      type: 'object',
      properties: {
        item,
        version,
        isPinned: { type: 'boolean', description: 'true to pin the item, false to unpin it.' },
      },
      required: ['item', 'version', 'isPinned'],
      additionalProperties: false,
    },
  },
];

// The item a write changed, so forgetting it reaches the call that wrote its text.
function collectWrittenSources(value: unknown): readonly Ref[] {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('kind' in value) ||
    value.kind !== 'written' ||
    !('itemID' in value) ||
    typeof value.itemID !== 'string'
  ) {
    return [];
  }

  return [{ type: ITEM_SUBJECT_TYPE, id: value.itemID }];
}

function collectRecalledSources(value: unknown): readonly Ref[] {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('items' in value) ||
    !Array.isArray(value.items)
  ) {
    return [];
  }

  return value.items.flatMap((recalled: unknown) =>
    typeof recalled === 'object' &&
    recalled !== null &&
    'itemID' in recalled &&
    typeof recalled.itemID === 'string'
      ? [{ type: ITEM_SUBJECT_TYPE, id: recalled.itemID }]
      : [],
  );
}
