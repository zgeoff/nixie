import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import type { JsonObject } from '../../core-tier/types.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import type { ProbeResult } from '../../types.ts';
import { whenDone } from './when-done.ts';

interface CourierTables {
  readonly courier_notes: { note_id: string; send_key: string; text: string };
}

export interface CourierRequest {
  readonly key: string;
  readonly attempt: number;
  readonly to: string;
  readonly given: JsonObject | null;
  readonly signal: AbortSignal;
}

// A stand-in for a mail service that shows a sent mail only minutes later: each attempt and each
// probe answers as the test sets it. The record step files each mail that went, with its message ID
// when the service gave one, and fails when filing fails.
export interface Mailbox {
  deliver: (request: CourierRequest) => Promise<string>;
  look: (key: string) => Promise<ProbeResult<string>>;
  file: (messageID: string | null) => Promise<void>;

  // Runs in the record step of a mail nixie gave up on, so a rejection here is a record that fails.
  strike?: () => Promise<void>;
  readonly requests: CourierRequest[];
  readonly looks: string[];
}

// Mails a letter the way a hosted mail service takes one: with a key, a probe, and five minutes
// before a sent mail shows up. Before each request it keeps a note under the send's key. Every mail
// uses the one account acc-1, and a newer mail's question replaces an older one's.
export function buildTestCourier(mailbox: Mailbox) {
  const kit = defineFeature<CourierTables>()({
    name: 'courier',
    subjects: {
      note: { shortIDPrefix: 'nte', forget: 'plain' },
      account: { shortIDPrefix: 'acc', forget: 'plain' },
    },
    migrations: [
      {
        name: 'create-notes',
        up: (db) =>
          db.schema
            .createTable('courier_notes')
            .addColumn('note_id', 'text', (column) => column.primaryKey())
            .addColumn('send_key', 'text', (column) => column.notNull())
            .addColumn('text', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const notes = kit.projection({
    name: 'notes',
    version: 1,
    kinds: ['courier.noted'],
    reset: async (db) => {
      await db.deleteFrom('courier_notes').execute();
    },
    apply: async (db, event) => {
      await db
        .insertInto('courier_notes')
        .values({
          note_id: event.subject.id,
          send_key: pickText(event.clear['key']),
          text: pickText(event.clear['text']),
        })
        .execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('courier_notes').where('note_id', '=', event.subject.id).execute();
    },
  });

  const mail = kit.operation({
    description: 'Mails a letter.',
    input: z.object({ to: z.string() }),
    output: z.object({ messageID: z.string() }),
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'service', id: 'mail.test' }],
      widensAccess: false,
      uses: [{ type: 'courier.account', id: 'acc-1' }],
      replacesOlder: true,
      price: 0,
    }),
    describe: (input) => ({ sentence: `Mail ${input.to}`, fields: [] }),
    apply: (tx, input) => tx.send({ to: input.to }),
    send: {
      intent: z.object({ to: z.string() }),
      retry: { kind: 'with-key', windowMs: 86_400_000 },
      settlesWithinMs: 300_000,
      attempt: async (intent, context) => {
        await context.write(async (tx) => {
          await tx.append({
            kind: 'courier.noted',
            subject: tx.newSubject('courier.note'),
            clear: { key: context.key, text: `mailing ${intent.to}` },
          });
        });

        const request = {
          key: context.key,
          attempt: context.attempt,
          to: intent.to,
          given: context.given,
          signal: context.signal,
        };

        mailbox.requests.push(request);

        return mailbox.deliver(request);
      },
      probe: (_intent, context) => {
        mailbox.looks.push(context.key);

        return mailbox.look(context.key);
      },
      record: async (_tx, _intent, outcome) => {
        if (outcome.kind === 'abandoned') {
          await mailbox.strike?.();
        }

        return whenDone(outcome, async (sent) => {
          await mailbox.file(sent);

          return sent === null ? undefined : done({ messageID: sent });
        });
      },
    },
  });

  return kit.feature({ projections: [notes], operations: { 'courier.mail': mail } });
}

function pickText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
