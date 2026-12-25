import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { ENTRY_KINDS, GROUP_KINDS, PAGE_KINDS } from '../constants.ts';

const id = z.string().min(1);

const entryAdded = z.object({
  kind: z.enum(['card', 'password']),
  groupID: id,
  isAssistantOwned: z.boolean(),
  isPending: z.boolean(),
});

// The whole entry as it stands after the change, less its words.
const entryChanged = z.object({
  groupID: id,
  isPending: z.boolean(),
  version: z.int().positive(),
  refs: z.array(id),
  nextRef: id.nullable(),
});

const entryWords = z.object({
  label: z.string(),
  username: z.string().nullable(),
  sites: z.array(z.string()),
});

const changedSites = z.object({ sites: entryWords.shape.sites.exactOptional() });
const groupName = z.object({ name: z.string().min(1) });

export type EntryAdded = z.infer<typeof entryAdded>;

export type EntryChanged = z.infer<typeof entryChanged>;

// The one reader of what the vault's entries, groups and pages keep. It throws for what doesn't fit.
export const parseVaultEvent = {
  // what an event keeps in the clear
  entryAdded: (clear: JsonObject) => parseStored(ENTRY_KINDS.added, entryAdded, clear),
  entryChanged: (clear: JsonObject) => parseStored(ENTRY_KINDS.changed, entryChanged, clear),
  pageKept: (clear: JsonObject) =>
    parseStored(PAGE_KINDS.kept, z.object({ fileID: id }), clear).fileID,

  // what it seals
  entryWords: (payload: JsonObject) => parseStored(ENTRY_KINDS.added, entryWords, payload),

  // Null for a change that left the sites as they were.
  changedSites: (payload: JsonObject) =>
    parseStored(ENTRY_KINDS.changed, changedSites, payload).sites ?? null,
  groupName: (payload: JsonObject) => parseStored(GROUP_KINDS.added, groupName, payload).name,
};
