import { defineFeature, done, field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';

interface WalletPorts {
  // The user's currency, which every price in a rule is in.
  readonly currency: string;

  // The day's rate from a shop's currency to the user's, or null when nixie has none.
  readonly findRate: (from: string, to: string) => number | null;

  // Each page the wallet paid, in order.
  readonly paid: string[];
}

interface WalletTables {
  readonly wallet_cards: { card_id: string };
  readonly wallet_pages: { page_id: string; host: string; total: string; currency: string };
}

const INSIDE = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

// A wallet that keeps cards and checkout pages, and pays a page with one card. A payment reports
// the card it uses and its price in the user's currency, at the day's rate.
export function buildWalletFeature(ports: WalletPorts) {
  const kit = defineFeature<WalletTables>()({
    name: 'wallet',
    subjects: { card: { shortIDPrefix: 'crd' }, page: { shortIDPrefix: 'wpg' } },
    migrations: [
      {
        name: 'create-cards-and-pages',
        up: async (db) => {
          await db.schema
            .createTable('wallet_cards')
            .addColumn('card_id', 'text', (column) => column.primaryKey())
            .execute();

          await db.schema
            .createTable('wallet_pages')
            .addColumn('page_id', 'text', (column) => column.primaryKey())
            .addColumn('host', 'text', (column) => column.notNull())
            .addColumn('total', 'text', (column) => column.notNull())
            .addColumn('currency', 'text', (column) => column.notNull())
            .execute();
        },
      },
    ],
  });

  const cards = kit.projection({
    name: 'cards',
    version: '1',
    kinds: ['wallet.card-added'],
    reset: async (db) => {
      await db.deleteFrom('wallet_cards').execute();
    },
    apply: async (db, event) => {
      await db.insertInto('wallet_cards').values({ card_id: event.subject.id }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('wallet_cards').where('card_id', '=', event.subject.id).execute();
    },
  });

  const pages = kit.projection({
    name: 'pages',
    version: '1',
    kinds: ['wallet.page-read'],
    reset: async (db) => {
      await db.deleteFrom('wallet_pages').execute();
    },
    apply: async (db, event) => {
      await db
        .insertInto('wallet_pages')
        .values({
          page_id: event.subject.id,
          host: String(event.clear['host']),
          total: String(event.clear['total']),
          currency: String(event.clear['currency']),
        })
        .execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('wallet_pages').where('page_id', '=', event.subject.id).execute();
    },
  });

  const toPrice = (page: WalletTables['wallet_pages']): number | null => {
    const rate =
      page.currency === ports.currency ? 1 : ports.findRate(page.currency, ports.currency);

    return rate === null ? null : Number(page.total) * rate;
  };

  const addCard = kit.operation({
    description: 'Adds a card.',
    input: z.object({}),
    output: z.object({ card: field.id('wallet.card') }),
    impact: () => INSIDE,
    describe: () => ({ sentence: 'Add a card', fields: [] }),
    apply: async (tx) => {
      const card = tx.newSubject('wallet.card');

      await tx.append({ kind: 'wallet.card-added', subject: card, clear: {} });

      return done({ card: card.id });
    },
  });

  const savePage = kit.operation({
    description: 'Saves what a checkout shows.',
    input: z.object({ host: z.string(), total: z.string(), currency: z.string() }),
    output: z.object({ page: field.id('wallet.page') }),
    impact: () => INSIDE,
    describe: () => ({ sentence: 'Save a checkout', fields: [] }),
    apply: async (tx, input) => {
      const page = tx.newSubject('wallet.page');

      await tx.append({ kind: 'wallet.page-read', subject: page, clear: { ...input } });

      return done({ page: page.id });
    },
  });

  const pay = kit.operation({
    description: 'Pays for what a saved checkout shows, with one card.',
    input: z.object({ page: z.string(), card: z.string() }),
    content: [],
    output: z.object({ status: z.literal('paid') }),
    impact: async (input, tx) => {
      const page = await readPage(tx, input.page);

      return {
        changesData: true,
        undoable: false,
        destinations: [{ kind: 'host', id: page.host }],
        widensAccess: false,
        uses: [{ type: 'wallet.card', id: input.card }],
        price: toPrice(page),
      };
    },
    describe: () => ({ sentence: 'Pay a checkout', fields: [] }),
    apply: (tx, input) => tx.send({ page: input.page }),
    send: {
      intent: z.object({ page: z.string() }),
      attempt: (intent) => {
        ports.paid.push(intent.page);

        return Promise.resolve({ status: 'paid' as const });
      },
      retry: { kind: 'never' },
      record: (_tx, _intent, outcome) => {
        const answer = outcome.kind === 'done' ? done(outcome.sent) : undefined;

        return Promise.resolve(answer);
      },
    },
  });

  return kit.feature({
    operations: { 'wallet.add-card': addCard, 'wallet.save-page': savePage, 'wallet.pay': pay },
    projections: [cards, pages],
  });
}

interface WalletScope {
  readonly name: 'wallet';
  readonly tables: WalletTables;
  readonly subjects: 'wallet.card' | 'wallet.page';
}

function readPage(tx: ReadTx<WalletScope>, page: string) {
  return tx.db
    .selectFrom('wallet_pages')
    .selectAll()
    .where('page_id', '=', page)
    .executeTakeFirstOrThrow();
}
