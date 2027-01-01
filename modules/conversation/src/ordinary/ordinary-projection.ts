import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import type { ChatTables } from '../chat/types.ts';
import { LEGACY_THREADS_CONVERTED } from '../constants.ts';
import { schemas } from './schemas.ts';

export const ORDINARY_KINDS = {
  opened: 'conversation.thread-opened',
  renamed: 'conversation.thread-renamed',
  historyImported: 'conversation.history-imported',
  historyReferenced: 'conversation.history-referenced',
  membershipOpened: 'conversation.membership-opened',
  membershipClosed: 'conversation.membership-closed',
  messageShared: 'conversation.message-shared',
  posted: 'conversation.message-posted',
  delivered: 'conversation.message-delivered',
  modelChanged: 'conversation.model-changed',
  heartbeatChanged: 'conversation.thread-heartbeat-changed',
} as const;

const posted = schemas.messageMetadata.extend({
  threadID: z.string(),
  receiptKey: z.string(),
  isOpening: z.boolean(),
  isUserOnly: z.boolean().default(false),
});

const delivered = z.object({ wakes: z.boolean(), wakeLimitReached: z.boolean() });

const imported = z.object({
  sourceKey: z.string(),
  membershipID: z.string(),
  titleEventID: z.string(),
});

const referenced = schemas.storedMetadata.extend({
  threadID: z.string(),
  receiptKey: z.string(),
  atMs: z.number(),
  seq: z.number(),
  historySource: schemas.historySource,
});

const heldStart = z.object({ waitID: z.string(), reason: z.string() });
const converted = z.object({ held: z.array(heldStart).default([]) });

export const ORDINARY_PROJECTION: Projection<ChatTables> = {
  name: 'ordinary-threads',
  version: 4,
  kinds: [...Object.values(ORDINARY_KINDS), LEGACY_THREADS_CONVERTED],
  reset: async (db) => {
    await db.deleteFrom('conversation_shares').execute();
    await db.deleteFrom('conversation_held_legacy_starts').execute();
    await db.deleteFrom('conversation_messages').execute();
    await db.deleteFrom('conversation_history_imports').execute();
    await db.deleteFrom('conversation_participants').execute();
    await db.deleteFrom('conversation_threads').execute();
  },
  apply: (db, event) => writeEvent(db, event),

  // Keep the metadata and receipt when the payload is forgotten. A replay hasn't seen them yet.
  forget: (db, event, isReplaying) =>
    isReplaying === true ? writeEvent(db, event) : Promise.resolve(),
};

// Reads the clear fields alone, so an erased event gives the rows it gave before.
async function writeEvent(db: Transaction<ChatTables>, event: EventEnvelope): Promise<void> {
  if (event.kind === LEGACY_THREADS_CONVERTED) {
    const marker = parseStored(event.kind, converted, event.clear);

    if (marker.held.length > 0) {
      await db
        .insertInto('conversation_held_legacy_starts')
        .values(marker.held.map((start) => ({ wait_id: start.waitID, reason: start.reason })))
        .execute();
    }
  }

  if (event.kind === ORDINARY_KINDS.opened) {
    await db
      .insertInto('conversation_threads')
      .values({
        thread_id: event.subject.id,
        membership_version: 0,
        opening_id: null,
        title_event_id: null,
        changed_seq: event.seq,
        heartbeat_minutes: null,
      })
      .execute();
  }

  if (event.kind === ORDINARY_KINDS.heartbeatChanged) {
    const changed = z.object({ minutes: z.number().nullable() }).parse(event.clear);

    // A setting is no activity, so the thread keeps its place in the list.
    await db
      .updateTable('conversation_threads')
      .set({ heartbeat_minutes: changed.minutes })
      .where('thread_id', '=', event.subject.id)
      .execute();
  }

  if (event.kind === ORDINARY_KINDS.renamed) {
    // Renaming a thread doesn't change its place among recent conversations.
    await db
      .updateTable('conversation_threads')
      .set({ title_event_id: event.clear['reset'] === true ? null : event.eventID })
      .where('thread_id', '=', event.subject.id)
      .execute();
  }

  if (event.kind === ORDINARY_KINDS.membershipOpened) {
    const participant = schemas.participantSchema.parse({
      ...event.clear,
      membershipID: event.subject.id,
    });

    await db
      .insertInto('conversation_participants')
      .values({
        membership_id: participant.membershipID,
        thread_id: participant.threadID,
        inbox_id: participant.inboxID,
        agent_id: participant.agentID,
        model: participant.model,
        left_seq: null,
      })
      .execute();
  }

  if (event.kind === ORDINARY_KINDS.membershipClosed) {
    await db
      .updateTable('conversation_participants')
      .set({ left_seq: event.seq })
      .where('membership_id', '=', event.subject.id)
      .execute();
  }

  if (
    event.kind === ORDINARY_KINDS.membershipOpened ||
    event.kind === ORDINARY_KINDS.membershipClosed
  ) {
    const changed = z.object({ threadID: z.string() }).parse(event.clear);

    await db
      .updateTable('conversation_threads')
      .set((eb) => ({
        membership_version: eb('membership_version', '+', 1),
        changed_seq: event.seq,
      }))
      .where('thread_id', '=', changed.threadID)
      .execute();
  }

  if (event.kind === ORDINARY_KINDS.messageShared) {
    const shared = z.object({ messageID: z.string() }).parse(event.clear);

    await db
      .insertInto('conversation_shares')
      .values({ membership_id: event.subject.id, message_id: shared.messageID })
      .execute();
  }

  if (event.kind === ORDINARY_KINDS.historyImported) {
    const source = imported.parse(event.clear);

    await db
      .insertInto('conversation_history_imports')
      .values({
        thread_id: event.subject.id,
        membership_id: source.membershipID,
        source_key: source.sourceKey,
        title_event_id: source.titleEventID,
      })
      .execute();
  }

  if (event.kind === ORDINARY_KINDS.historyReferenced) {
    const { threadID, receiptKey, atMs, seq, ...metadata } = referenced.parse(event.clear);

    await db
      .insertInto('conversation_messages')
      .values({
        message_id: event.subject.id,
        event_id: event.eventID,
        thread_id: threadID,
        seq,
        at_ms: atMs,
        is_user_only: 0,
        source_message_id: null,
        metadata: JSON.stringify(metadata),
        receipt_key: receiptKey,
        wakes: 0,
        wake_limit_reached: 0,
      })
      .execute();
  }

  if (event.kind === ORDINARY_KINDS.posted) {
    const { threadID, receiptKey, isOpening, isUserOnly, ...metadata } = posted.parse(event.clear);

    await db
      .insertInto('conversation_messages')
      .values({
        message_id: event.subject.id,
        event_id: event.eventID,
        thread_id: threadID,
        seq: event.seq,
        at_ms: event.atMs,
        is_user_only: Number(isUserOnly),
        source_message_id: metadata.sourceMessageID,
        metadata: JSON.stringify(metadata),
        receipt_key: receiptKey,
        wakes: null,
        wake_limit_reached: null,
      })
      .execute();

    await db
      .updateTable('conversation_threads')
      .set({
        changed_seq: event.seq,
        ...(isOpening ? { opening_id: event.subject.id } : {}),
      })
      .where('thread_id', '=', threadID)
      .execute();
  }

  if (event.kind === ORDINARY_KINDS.delivered) {
    const delivery = delivered.parse(event.clear);

    await db
      .updateTable('conversation_messages')
      .set({
        wakes: Number(delivery.wakes),
        wake_limit_reached: Number(delivery.wakeLimitReached),
      })
      .where('message_id', '=', event.subject.id)
      .execute();
  }

  if (event.kind === ORDINARY_KINDS.modelChanged) {
    const changed = z.object({ model: z.string().nullable() }).parse(event.clear);

    await db
      .updateTable('conversation_participants')
      .set({ model: changed.model })
      .where('membership_id', '=', event.subject.id)
      .execute();
  }
}
