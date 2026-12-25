import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { field } from '../../authoring/field.ts';
import { refuse } from '../../authoring/refuse.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { whenDone } from './when-done.ts';

interface PostTables {
  readonly post_items: { item_id: string; event_id: string; url: string };
}

export type OutsideAnswer =
  | { readonly kind: 'page'; readonly text: string }
  | { readonly kind: 'moved'; readonly to: string }
  | { readonly kind: 'total-changed'; readonly total: string }
  | { readonly kind: 'ok'; readonly id: string };

// A stand-in for the outside: each URL or address answers as the test sets it.
export interface Outside {
  answer: (request: string, attempt: number, signal: AbortSignal) => Promise<OutsideAnswer>;
  readonly asked: string[];
}

const refusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('moved'), to: z.string() }),
  z.object({ kind: z.literal('total-changed'), pageTotal: z.string() }),
  z.object({ kind: z.literal('no-answer') }),
]);

// Acts as web fetch, a mail read and reply, and a payment would, each as one operation.
export function buildTestPost(outside: Outside) {
  const kit = defineFeature<PostTables>()({
    name: 'post',
    subjects: {
      item: { shortIDPrefix: 'itm', forget: 'plain' },
      sent: { shortIDPrefix: 'snt', forget: 'plain' },
    },
    migrations: [
      {
        name: 'create-items',
        up: (db) =>
          db.schema
            .createTable('post_items')
            .addColumn('item_id', 'text', (column) => column.primaryKey())
            .addColumn('event_id', 'text', (column) => column.notNull())
            .addColumn('url', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const items = kit.projection({
    name: 'items',
    version: 1,
    kinds: ['post.fetched', 'post.sent'],
    reset: async (db) => {
      await db.deleteFrom('post_items').execute();
    },
    apply: async (db, event) => {
      await db
        .insertInto('post_items')
        .values({
          item_id: event.subject.id,
          event_id: event.eventID,
          url: pickText(event.clear['url']),
        })
        .execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('post_items').where('item_id', '=', event.subject.id).execute();
    },
  });

  const fetchPage = kit.operation({
    description: 'Opens a web page and returns its text.',
    input: z.object({ url: z.string() }),
    output: z.object({ page: field.id('post.item'), text: field.outsideText() }),
    refusal,
    describeRefusal: () => 'The page could not be opened.',
    impact: (input) => goesTo(new URL(input.url).host),
    describe: (input) => ({ sentence: `Open ${input.url}`, fields: [] }),
    apply: (tx, input) => tx.send({ url: input.url }),
    send: {
      intent: z.object({ url: z.string() }),
      attempt: (intent, context) => {
        outside.asked.push(intent.url);

        return outside.answer(intent.url, context.attempt, context.signal);
      },
      retry: { kind: 'repeatable' },
      waitMs: 30_000,
      record: (tx, intent, outcome) =>
        whenDone(outcome, async (sent) => {
          if (sent?.kind === 'moved') {
            return refuse({ kind: 'moved' as const, to: sent.to });
          }

          if (sent?.kind !== 'page') {
            return refuse({ kind: 'no-answer' as const });
          }

          const page = tx.newSubject('post.item');

          await tx.append({
            kind: 'post.fetched',
            subject: page,
            clear: { url: intent.url },
            copies: [],
            payload: { text: sent.text },
          });

          return done({ page: page.id, text: sent.text });
        }),
    },
  });

  // Asks the page's site whether the page changed, and quotes the saved copy when it did not, so its
  // answer rests on what the record step read.
  const quote = kit.operation({
    description: 'Quotes a page saved earlier, once its site says it is unchanged.',
    input: z.object({ url: z.string() }),
    output: z.object({ text: field.outsideText() }),
    impact: (input) => goesTo(new URL(input.url).host),
    describe: (input) => ({ sentence: `Quote ${input.url}`, fields: [] }),
    apply: (tx, input) => tx.send({ url: input.url }),
    send: {
      intent: z.object({ url: z.string() }),
      attempt: (intent, context) => outside.answer(intent.url, context.attempt, context.signal),
      retry: { kind: 'repeatable' },
      waitMs: 30_000,
      record: (tx, intent, outcome) =>
        whenDone(outcome, async () => {
          const saved = await tx.db
            .selectFrom('post_items')
            .select('event_id')
            .where('url', '=', intent.url)
            .executeTakeFirstOrThrow();

          const opened = await tx.readPayload(saved.event_id);

          const text = opened.kind === 'present' ? pickText(opened.payload['text']) : '';

          return done({ text });
        }),
    },
  });

  // Names the saved mail, so the rules read who it goes to from the store.
  const reply = kit.operation({
    description: 'Replies to a saved mail.',
    input: z.object({ to: field.id('post.item'), text: z.string() }),
    output: z.object({ sent: field.id('post.sent') }),
    impact: async (input, tx) => {
      const row = await tx.db
        .selectFrom('post_items')
        .select('url')
        .where('item_id', '=', input.to)
        .executeTakeFirstOrThrow();

      return goesTo(row.url);
    },
    describe: (input) => ({ sentence: 'Reply', fields: [{ label: 'Text', value: input.text }] }),
    apply: (tx, input) => tx.send({ text: input.text }),
    send: {
      intent: z.object({ text: z.string() }),
      attempt: (intent, context) => outside.answer(intent.text, context.attempt, context.signal),
      retry: { kind: 'with-key', windowMs: 86_400_000 },
      waitMs: 5000,
      record: (tx, _intent, outcome) =>
        whenDone(outcome, async (sent) => {
          if (sent?.kind === 'page') {
            throw new Error('the reply came back as a page');
          }

          const receipt = tx.newSubject('post.sent');

          await tx.append({
            kind: 'post.sent',
            subject: receipt,
            clear: {},
            copies: [],
            payload: {},
          });

          return done({ sent: receipt.id });
        }),
    },
  });

  const pay = kit.operation({
    description: 'Pays what the page shows.',
    input: z.object({ total: z.string() }),
    output: z.object({ status: z.enum(['paid', 'unconfirmed']) }),
    refusal,
    describeRefusal: (value) =>
      value.kind === 'total-changed' ? `The total is now ${value.pageTotal}.` : 'Nothing was paid.',
    impact: (input) => ({ ...goesTo('shop.test'), price: Number(input.total) }),
    describe: (input) => ({ sentence: `Pay ${input.total}`, fields: [] }),
    apply: (tx, input) => tx.send({ total: input.total }),
    send: {
      intent: z.object({ total: z.string() }),
      attempt: (intent, context) => outside.answer(intent.total, context.attempt, context.signal),
      retry: { kind: 'never' },
      waitMs: 30_000,
      record: (_tx, _intent, outcome) => {
        if (outcome.kind !== 'done') {
          return Promise.resolve();
        }

        if (outcome.sent?.kind === 'total-changed') {
          return Promise.resolve(
            refuse({ kind: 'total-changed' as const, pageTotal: outcome.sent.total }),
          );
        }

        const status = outcome.sent === null ? ('unconfirmed' as const) : ('paid' as const);

        return Promise.resolve(done({ status }));
      },
    },
  });

  return kit.feature({
    projections: [items],
    operations: {
      'post.fetch': fetchPage,
      'post.quote': quote,
      'post.reply': reply,
      'post.pay': pay,
    },
  });
}

function pickText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// Takes a page's address or a bare host.
function goesTo(place: string) {
  const id = URL.parse(place)?.hostname ?? place;

  return {
    changesData: true,
    undoable: false,
    destinations: [{ kind: 'host', id }],
    widensAccess: false,
    uses: [],
    price: 0,
  };
}
