import type { EventMigration } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';

export interface PlotTables {
  plot_entries: { event_id: string; words: string };
}

// A plot of garden beds with these event migrations. Its projection keeps the payload of each event,
// and refuses one that holds the word blight.
export function buildTestPlot(eventMigrations: readonly EventMigration[] = []) {
  const kit = defineFeature<PlotTables>()({
    name: 'plot',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'never' } },
    migrations: [
      {
        name: 'create-entries',
        up: (db) =>
          db.schema
            .createTable('plot_entries')
            .addColumn('event_id', 'text', (column) => column.primaryKey())
            .addColumn('words', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
    eventMigrations,
  });

  const entries = kit.projection({
    name: 'entries',
    version: 1,
    kinds: ['plot.planted', 'plot.watered'],
    reset: async (db) => {
      await db.deleteFrom('plot_entries').execute();
    },
    apply: async (db, event) => {
      const words = JSON.stringify(event.data);

      if (words.includes('blight')) {
        throw new Error(`the plot takes no ${words}`);
      }

      await db.insertInto('plot_entries').values({ event_id: event.eventID, words }).execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('plot_entries').where('event_id', '=', event.eventID).execute();
    },
  });

  return kit.feature({ operations: {}, projections: [entries] });
}
