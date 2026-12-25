import type { Projection } from '@heynixie/kernel';
import { MAILBOX_KINDS } from '../constants.ts';
import type { MailTables } from '../types.ts';
import { parseMailEvent } from './parse-mail-event.ts';

// Each mailbox that was ever connected. One that you connect again goes on from its place.
export const mailboxesProjection: Projection<MailTables> = {
  name: 'mailboxes',
  version: 1,
  kinds: Object.values(MAILBOX_KINDS),
  reset: async (db) => {
    await db.deleteFrom('mail_mailboxes').execute();
  },
  apply: async (db, event) => {
    const mailboxID = event.subject.id;

    if (event.kind === MAILBOX_KINDS.connected) {
      const clear = parseMailEvent.connectedClear(event.clear);

      const latest = {
        event_id: event.eventID,
        secret_ref: clear.secretRef,
        connected_by: clear.actionID,
        is_connected: 1,
      };

      await db
        .insertInto('mail_mailboxes')
        .values({
          ...latest,
          mailbox_id: mailboxID,
          since_seq: event.seq,
          starts_at_ms: clear.startsAtMs,
          connected_at_ms: event.atMs,
          cursor: null,
          found_origins: '[]',
        })
        .onConflict((conflict) =>
          conflict.column('mailbox_id').doUpdateSet({
            ...latest,

            // a new token of the mailbox that is connected changes nothing about since when it is
            connected_at_ms: (eb) =>
              eb
                .case()
                .when('mail_mailboxes.is_connected', '=', 1)
                .then(eb.ref('mail_mailboxes.connected_at_ms'))
                .else(event.atMs)
                .end(),
          }),
        )
        .execute();

      return;
    }

    if (event.kind === MAILBOX_KINDS.originFound) {
      const row = await db
        .selectFrom('mail_mailboxes')
        .select('found_origins')
        .where('mailbox_id', '=', mailboxID)
        .executeTakeFirstOrThrow();

      const found = new Set([
        ...parseOrigins(row.found_origins),
        parseMailEvent.originClear(event.clear).origin,
      ]);

      await db
        .updateTable('mail_mailboxes')
        .set({ found_origins: JSON.stringify([...found]) })
        .where('mailbox_id', '=', mailboxID)
        .execute();

      return;
    }

    const change =
      event.kind === MAILBOX_KINDS.disconnected
        ? { is_connected: 0 }
        : { cursor: JSON.stringify(parseMailEvent.cursorClear(event.clear).cursor) };

    await db
      .updateTable('mail_mailboxes')
      .set(change)
      .where('mailbox_id', '=', mailboxID)
      .execute();
  },

  // Nothing forgets a mailbox: you disconnect it.
  forget: () => Promise.resolve(),
};

function parseOrigins(stored: string): readonly string[] {
  const origins: unknown = JSON.parse(stored);

  return Array.isArray(origins)
    ? origins.filter((origin): origin is string => typeof origin === 'string')
    : [];
}
