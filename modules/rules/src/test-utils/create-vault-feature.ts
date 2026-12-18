import { defineFeature, done, meaning } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';

interface VaultTables {
  readonly vault_cards: { card_id: string; group_id: string; is_locked: number };
}

const INSIDE = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

// A feature that holds cards, the only code that knows about locks and groups.
export function createVaultFeature() {
  const kit = defineFeature<VaultTables>()({
    name: 'vault',
    subjects: { card: { shortIDPrefix: 'c' }, group: { shortIDPrefix: 'g' } },
    migrations: [
      {
        name: 'create-cards',
        up: (db) =>
          db.schema
            .createTable('vault_cards')
            .addColumn('card_id', 'text', (column) => column.primaryKey())
            .addColumn('group_id', 'text', (column) => column.notNull())
            .addColumn('is_locked', 'integer', (column) => column.notNull())
            .execute(),
      },
    ],
  });

  const cards = kit.projection({
    name: 'cards',
    version: '1',
    kinds: ['vault.card-added'],
    reset: async (db) => {
      await db.deleteFrom('vault_cards').execute();
    },
    apply: async (db, event) => {
      await db
        .insertInto('vault_cards')
        .values({
          card_id: event.subject.id,
          group_id: String(event.clear['group']),
          is_locked: event.clear['locked'] === true ? 1 : 0,
        })
        .execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('vault_cards').where('card_id', '=', event.subject.id).execute();
    },
  });

  const add = kit.operation({
    description: 'Adds a card.',
    input: z.object({ group: z.string(), locked: z.boolean() }),
    output: z.object({ card: meaning.id('vault.card') }),
    impact: () => INSIDE,
    describe: () => ({ sentence: 'Add a card', fields: [] }),
    apply: async (tx, input) => {
      const card = tx.newSubject('vault.card');

      await tx.append({
        kind: 'vault.card-added',
        subject: card,
        clear: { group: input.group, locked: input.locked },
      });

      return done({ card: card.id });
    },
  });

  const reveal = kit.operation({
    description: 'Shows a card number.',
    input: z.object({ card: z.string() }),
    output: z.object({ ok: z.boolean() }),
    effects: ['vault.reveal', 'vault.open-locked'],
    impact: async (input, tx) => {
      const card = await readCard(tx, input.card);

      return { ...INSIDE, effects: ['vault.reveal', ...(card?.effects ?? [])] };
    },
    describe: () => ({ sentence: 'Show a card number', fields: [] }),
    apply: () => done({ ok: true }),
  });

  return {
    feature: kit.feature({
      operations: { 'vault.add-card': add, 'vault.reveal': reveal },
      projections: [cards],
    }),
    listCards: kit.readPort(async (tx) => {
      const rows = await tx.db.selectFrom('vault_cards').selectAll().orderBy('card_id').execute();

      return rows.map((row) => toCard(row));
    }),
  };
}

interface VaultScope {
  readonly name: 'vault';
  readonly tables: VaultTables;
  readonly subjects: 'vault.card' | 'vault.group';
}

async function readCard(tx: ReadTx<VaultScope>, id: string) {
  const row = await tx.db
    .selectFrom('vault_cards')
    .selectAll()
    .where('card_id', '=', id)
    .executeTakeFirst();

  return row === undefined ? null : toCard(row);
}

// What using a card does and touches, for whoever uses it to pass on.
function toCard(row: VaultTables['vault_cards']) {
  return {
    id: row.card_id,
    effects: row.is_locked === 1 ? (['vault.open-locked'] as const) : [],
    uses: [
      { type: 'vault.card', id: row.card_id },
      { type: 'vault.group', id: row.group_id },
    ],
  };
}
