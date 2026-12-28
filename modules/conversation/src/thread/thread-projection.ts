import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { THREAD_KINDS } from './constants.ts';
import { parseThreadClear } from './parse-thread-clear.ts';
import type { ThreadClearOf } from './parse-thread-clear.ts';
import type { ThreadTables } from './types.ts';

// The threads, their memberships and inboxes, and what each publishes to whom. An event holds no
// words: each message stays in the record of the inbox that holds it.
export const THREAD_PROJECTION: Projection<ThreadTables> = {
  name: 'threads',
  version: 1,
  kinds: Object.values(THREAD_KINDS),
  reset: async (db) => {
    await db.deleteFrom('conversation_threads').execute();
    await db.deleteFrom('conversation_memberships').execute();
    await db.deleteFrom('conversation_inboxes').execute();
    await db.deleteFrom('conversation_publications').execute();
    await db.deleteFrom('conversation_readers').execute();
    await db.deleteFrom('conversation_deliveries').execute();
    await db.deleteFrom('conversation_waits').execute();
  },
  apply: async (db, event) => {
    const placed = { subjectID: event.subject.id, seq: event.seq };

    await match(parseThreadClear(event.kind, event.clear))
      .with({ kind: THREAD_KINDS.opened }, (found) => applyOpened(db, placed, found.clear))
      .with({ kind: THREAD_KINDS.memberAdded }, (found) =>
        applyMemberAdded(db, placed, found.clear),
      )
      .with({ kind: THREAD_KINDS.modelChosen }, (found) =>
        db
          .updateTable('conversation_memberships')
          .set({ model: found.clear.model === null ? null : JSON.stringify(found.clear.model) })
          .where('membership_id', '=', placed.subjectID)
          .execute(),
      )
      .with({ kind: THREAD_KINDS.inboxOpened }, (found) =>
        applyInboxOpened(db, placed, found.clear),
      )
      .with({ kind: THREAD_KINDS.inboxChanged }, (found) =>
        applyInboxChanged(db, placed, found.clear),
      )
      .with({ kind: THREAD_KINDS.published }, (found) => applyPublished(db, placed, found.clear))
      .with({ kind: THREAD_KINDS.delivered }, (found) =>
        db
          .insertInto('conversation_deliveries')
          .values({
            message_id: found.clear.messageID,
            inbox_id: found.clear.inboxID,
            copy_message_id: found.clear.copyMessageID,
            sender_key: found.clear.senderKey,
            turn_id: null,
          })
          .onConflict((conflict) => conflict.doNothing())
          .execute(),
      )
      .with({ kind: THREAD_KINDS.turnLinked }, (found) => applyTurnLinked(db, found.clear))
      .with({ kind: THREAD_KINDS.waitSet }, (found) =>
        db
          .insertInto('conversation_waits')
          .values({
            waiter_inbox_id: found.clear.waiterInboxID,
            recipient_inbox_id: found.clear.recipientInboxID,
          })
          .onConflict((conflict) => conflict.doNothing())
          .execute(),
      )
      .with({ kind: THREAD_KINDS.waitReleased }, (found) =>
        db
          .deleteFrom('conversation_waits')
          .where('waiter_inbox_id', '=', found.clear.waiterInboxID)
          .where('recipient_inbox_id', '=', found.clear.recipientInboxID)
          .execute(),
      )
      .exhaustive();
  },

  // Nothing erases a thread, and an erased message leaves its place in the history.
  forget: () => Promise.resolve(),
};

type ThreadDB = Parameters<Projection<ThreadTables>['apply']>[0];

// Where one event of a thread sits.
interface Placed {
  readonly subjectID: string;
  readonly seq: number;
}

async function applyOpened(
  db: ThreadDB,
  placed: Placed,
  clear: ThreadClearOf<typeof THREAD_KINDS.opened>,
): Promise<void> {
  await db
    .insertInto('conversation_threads')
    .values({
      thread_id: placed.subjectID,
      creator_inbox_id: clear.creatorInboxID,
      origin_message_id: clear.originMessageID,
      changed_seq: placed.seq,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

async function applyMemberAdded(
  db: ThreadDB,
  placed: Placed,
  clear: ThreadClearOf<typeof THREAD_KINDS.memberAdded>,
): Promise<void> {
  await db
    .insertInto('conversation_memberships')
    .values({
      membership_id: placed.subjectID,
      thread_id: clear.threadID,
      agent_id: clear.agentID,
      model: null,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

async function applyInboxOpened(
  db: ThreadDB,
  placed: Placed,
  clear: ThreadClearOf<typeof THREAD_KINDS.inboxOpened>,
): Promise<void> {
  await db
    .insertInto('conversation_inboxes')
    .values({
      inbox_id: clear.inboxID,
      thread_id: clear.threadID,
      membership_id: clear.membershipID,
      assignment_id: placed.subjectID,
      kind: clear.kind,
      state: 'open',
      continues_inbox_id: clear.continuesInboxID,
      start_message_id: null,
      reply_message_id: null,
      return_inbox_id: clear.returnInboxID,
      return_wake: clear.returnWake ? 1 : 0,
      report_thread_id: clear.reportThreadID,
      is_blind: clear.isBlind ? 1 : 0,
      operations: clear.operations === null ? null : JSON.stringify(clear.operations),
      only_uses: JSON.stringify(clear.onlyUses),
      has_final: 0,
      linked_seq: 0,
      opened_seq: placed.seq,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();

  await applyChanged(db, clear.threadID, placed.seq);
}

// The list of threads orders by the newest change.
async function applyChanged(db: ThreadDB, threadID: string, seq: number): Promise<void> {
  await db
    .updateTable('conversation_threads')
    .set({ changed_seq: seq })
    .where('thread_id', '=', threadID)
    .execute();
}

async function applyInboxChanged(
  db: ThreadDB,
  placed: Placed,
  clear: ThreadClearOf<typeof THREAD_KINDS.inboxChanged>,
): Promise<void> {
  const changes = {
    ...(clear.startMessageID === undefined ? {} : { start_message_id: clear.startMessageID }),
    ...(clear.state === undefined ? {} : { state: clear.state }),
    ...(clear.replyMessageID === undefined ? {} : { reply_message_id: clear.replyMessageID }),
    ...(clear.hasFinal === undefined ? {} : { has_final: clear.hasFinal ? 1 : 0 }),
    ...(clear.linkedSeq === undefined ? {} : { linked_seq: clear.linkedSeq }),
  };

  await db
    .updateTable('conversation_inboxes')
    .set(changes)
    .where('assignment_id', '=', placed.subjectID)
    .execute();

  if (clear.state === undefined) {
    return;
  }

  const inbox = await db
    .selectFrom('conversation_inboxes')
    .select('thread_id')
    .where('assignment_id', '=', placed.subjectID)
    .executeTakeFirst();

  if (inbox !== undefined) {
    await applyChanged(db, inbox.thread_id, placed.seq);
  }
}

async function applyPublished(
  db: ThreadDB,
  placed: Placed,
  clear: ThreadClearOf<typeof THREAD_KINDS.published>,
): Promise<void> {
  const threadID = placed.subjectID;

  await db
    .insertInto('conversation_publications')
    .values({
      thread_id: threadID,
      message_id: clear.messageID,
      inbox_id: clear.inboxID,
      sender_inbox_id: clear.senderInboxID,
      assignment_id: clear.assignmentID,
      turn_id: clear.turnID,
      audience: clear.audience,
      seq: placed.seq,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();

  for (const membershipID of clear.readerIDs) {
    await db
      .insertInto('conversation_readers')
      .values({ thread_id: threadID, message_id: clear.messageID, membership_id: membershipID })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }

  await applyChanged(db, threadID, placed.seq);
}

async function applyTurnLinked(
  db: ThreadDB,
  clear: ThreadClearOf<typeof THREAD_KINDS.turnLinked>,
): Promise<void> {
  if (clear.copyMessageIDs.length === 0) {
    return;
  }

  await db
    .updateTable('conversation_deliveries')
    .set({ turn_id: clear.turnID })
    .where('inbox_id', '=', clear.inboxID)
    .where('copy_message_id', 'in', clear.copyMessageIDs)
    .execute();
}
