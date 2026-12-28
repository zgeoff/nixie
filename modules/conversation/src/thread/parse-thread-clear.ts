import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { THREAD_KINDS } from './constants.ts';
import { modelSettingSchema } from './schema/model-setting-schema.ts';
import { useLimitsSchema } from './schema/use-limits-schema.ts';

const id = z.string();
const inboxKind = z.enum(['chat', 'check']);
const inboxState = z.enum(['open', 'finished', 'failed', 'stopped']);
const audience = z.enum(['members', 'user']);
const opened = z.object({ creatorInboxID: id.nullable(), originMessageID: id.nullable() });
const memberAdded = z.object({ threadID: id, agentID: id });
const modelChosen = z.object({ model: modelSettingSchema.nullable() });

const inboxOpened = z.object({
  inboxID: id,
  threadID: id,
  membershipID: id,
  kind: inboxKind,
  continuesInboxID: id.nullable(),
  returnInboxID: id.nullable(),
  returnWake: z.boolean(),
  reportThreadID: id.nullable(),
  isBlind: z.boolean(),
  operations: z.array(id).nullable(),
  onlyUses: useLimitsSchema.default([]),
});

const inboxChanged = z.object({
  startMessageID: id.optional(),
  state: inboxState.optional(),
  replyMessageID: id.nullable().optional(),
  hasFinal: z.boolean().optional(),
  linkedSeq: z.int().optional(),
});

const published = z.object({
  messageID: id,
  inboxID: id,
  senderInboxID: id.nullable(),
  assignmentID: id.nullable(),
  turnID: id.nullable(),
  audience,
  readerIDs: z.array(id),
});

const delivered = z.object({ messageID: id, inboxID: id, copyMessageID: id, senderKey: id });
const turnLinked = z.object({ inboxID: id, turnID: id, copyMessageIDs: z.array(id) });
const wait = z.object({ waiterInboxID: id, recipientInboxID: id });

const SCHEMAS = {
  [THREAD_KINDS.opened]: opened,
  [THREAD_KINDS.memberAdded]: memberAdded,
  [THREAD_KINDS.modelChosen]: modelChosen,
  [THREAD_KINDS.inboxOpened]: inboxOpened,
  [THREAD_KINDS.inboxChanged]: inboxChanged,
  [THREAD_KINDS.published]: published,
  [THREAD_KINDS.delivered]: delivered,
  [THREAD_KINDS.turnLinked]: turnLinked,
  [THREAD_KINDS.waitSet]: wait,
  [THREAD_KINDS.waitReleased]: wait,
} as const;

type ThreadKind = keyof typeof SCHEMAS;

export type ThreadClearOf<Kind extends ThreadKind> = z.infer<(typeof SCHEMAS)[Kind]>;

export type ThreadClear = {
  [Kind in ThreadKind]: { readonly kind: Kind; readonly clear: ThreadClearOf<Kind> };
}[ThreadKind];

// The one reader of what each event of a thread keeps in the clear. It throws UnreadableEventError
// for one that doesn't fit.
export function parseThreadClear(kind: string, clear: unknown): ThreadClear {
  return match(kind)
    .returnType<ThreadClear>()
    .with(THREAD_KINDS.opened, (named) => ({
      kind: named,
      clear: parseStored(named, opened, clear),
    }))
    .with(THREAD_KINDS.memberAdded, (named) => ({
      kind: named,
      clear: parseStored(named, memberAdded, clear),
    }))
    .with(THREAD_KINDS.modelChosen, (named) => ({
      kind: named,
      clear: parseStored(named, modelChosen, clear),
    }))
    .with(THREAD_KINDS.inboxOpened, (named) => ({
      kind: named,
      clear: parseStored(named, inboxOpened, clear),
    }))
    .with(THREAD_KINDS.inboxChanged, (named) => ({
      kind: named,
      clear: parseStored(named, inboxChanged, clear),
    }))
    .with(THREAD_KINDS.published, (named) => ({
      kind: named,
      clear: parseStored(named, published, clear),
    }))
    .with(THREAD_KINDS.delivered, (named) => ({
      kind: named,
      clear: parseStored(named, delivered, clear),
    }))
    .with(THREAD_KINDS.turnLinked, (named) => ({
      kind: named,
      clear: parseStored(named, turnLinked, clear),
    }))
    .with(THREAD_KINDS.waitSet, (named) => ({
      kind: named,
      clear: parseStored(named, wait, clear),
    }))
    .with(THREAD_KINDS.waitReleased, (named) => ({
      kind: named,
      clear: parseStored(named, wait, clear),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not a thread event kind`);
    });
}
