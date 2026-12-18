import { defineFeature, done, field, refuse } from '@heynixie/kernel';
import type { Effect, ReadTx, SubjectRef, WiredRead } from '@heynixie/kernel';
import { z } from 'zod';

interface UsableCard {
  readonly id: string;

  // what using the card does and touches, in its holder's words; the wallet only passes them on
  readonly effects: readonly Effect[];
  readonly uses: readonly SubjectRef[];
}

interface WalletPorts {
  readonly listCards: (tx: WiredRead) => Promise<readonly UsableCard[]>;

  // The day's rate from a shop's currency to the user's, or null when nobody has one. A worker keeps it.
  readonly findRate: (from: string, to: string) => number | null;

  // The user's currency, which every price in a rule is in.
  readonly currency: string;
  readonly submit: (page: string) => Promise<{ readonly status: 'paid' }>;
}

interface WalletTables {
  readonly wallet_pages: {
    page_id: string;
    host: string;
    total: string;
    currency: string;
    at_ms: number;
  };
}

interface WalletScope {
  name: 'wallet';
  tables: WalletTables;
  subjects: 'wallet.page';
}

const INSIDE = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

export const PAGE_STANDS_MS = 120_000;
const cardIDs = z.array(z.string());

const refusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('which-card'), cards: cardIDs }),
  z.object({ kind: z.literal('read-the-page-again') }),
  z.object({ kind: z.literal('total-differs'), pageTotal: z.string() }),
]);

// A feature that pays with a card from whatever holds cards, and names no holder.
export function buildWalletFeature(ports: WalletPorts) {
  const kit = defineFeature<WalletTables>()({
    name: 'wallet',
    subjects: { page: { shortIDPrefix: 'w' } },
    migrations: [
      {
        name: 'create-pages',
        up: (db) =>
          db.schema
            .createTable('wallet_pages')
            .addColumn('page_id', 'text', (column) => column.primaryKey())
            .addColumn('host', 'text', (column) => column.notNull())
            .addColumn('total', 'text', (column) => column.notNull())
            .addColumn('currency', 'text', (column) => column.notNull())
            .addColumn('at_ms', 'integer', (column) => column.notNull())
            .execute(),
      },
    ],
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
          at_ms: event.atMs,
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

  const readUsableCard = async (tx: ReadTx<WalletScope>, id: string | undefined) => {
    const cards = await ports.listCards(tx.wired);

    return {
      cards,
      card:
        id === undefined && cards.length === 1 ? cards[0] : cards.find((card) => card.id === id),
    };
  };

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
    description: 'Pays for what a saved checkout shows.',
    input: z.object({ page: z.string(), total: z.string(), card: z.string().optional() }),
    content: [],
    output: z.object({ status: z.literal('paid') }),
    refusal,
    describeRefusal: (refused) =>
      refused.kind === 'total-differs' ? `The page asks ${refused.pageTotal}.` : 'It can not pay.',
    effects: ['wallet.pay'],
    check: async (input, tx) => {
      const page = await readPage(tx, input.page);
      const held = await readUsableCard(tx, input.card);

      if (tx.nowMs - page.at_ms > PAGE_STANDS_MS) {
        return refuse({ kind: 'read-the-page-again' as const });
      }

      if (page.total !== input.total) {
        return refuse({ kind: 'total-differs' as const, pageTotal: page.total });
      }

      return held.card === undefined
        ? refuse({ kind: 'which-card' as const, cards: held.cards.map((card) => card.id) })
        : undefined;
    },
    impact: async (input, tx) => {
      const page = await readPage(tx, input.page);
      const held = await readUsableCard(tx, input.card);

      return {
        changesData: true,
        undoable: false,
        destinations: [{ kind: 'host', id: page.host }],
        widensAccess: false,
        effects: ['wallet.pay', ...(held.card?.effects ?? [])],
        uses: held.card?.uses ?? [],
        price: toPrice(page),
      };
    },
    describe: (input) => ({ sentence: `Pay ${input.total}`, fields: [] }),
    apply: (tx, input) => tx.send({ page: input.page }),
    send: {
      intent: z.object({ page: z.string() }),
      attempt: (intent) => ports.submit(intent.page),
      retry: { kind: 'never' },
      waitMs: 30_000,
      record: (_tx, _intent, outcome) => {
        const sent = outcome.kind === 'done' ? outcome.sent : null;
        const answer = sent === null ? undefined : done(sent);

        return Promise.resolve(answer);
      },
    },
  });

  return kit.feature({
    operations: { 'wallet.save-page': savePage, 'wallet.pay': pay },
    projections: [pages],
  });
}

function readPage(tx: ReadTx<WalletScope>, page: string) {
  return tx.db
    .selectFrom('wallet_pages')
    .selectAll()
    .where('page_id', '=', page)
    .executeTakeFirstOrThrow();
}
