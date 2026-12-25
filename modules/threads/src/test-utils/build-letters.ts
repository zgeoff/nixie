import { defineFeature, done } from '@heynixie/kernel';
import type { Scope } from '@heynixie/kernel';
import { sql } from 'kysely';
import { z } from 'zod';
import { threads } from '../threads.ts';

export interface Letter {
  readonly sender: string;
  readonly subject: string;
}

interface LettersTables {
  letters_place: { place: number };
  letters_kept: { letter_id: string };
}

interface LettersScope extends Scope {
  readonly name: 'letters';
  readonly tables: LettersTables;
  readonly subjects: 'letters.letter' | 'letters.box';
}

export interface LettersOptions {
  readonly readLetters: () => readonly Letter[];

  // Runs inside the poll's transaction once every letter has fired, before it commits, so a test
  // can cut the commit there.
  readonly beforeCommit?: () => void;
}

const MATCH = z.object({
  sender: z.string().optional().describe('Who it is from. Leave it out for anyone.'),
});

const PLACE = z.object({ place: z.int() });
const NOTHING = z.object({});
const FORGOTTEN = z.object({ forgotten: z.int() });
const FORGET_IMPACT = { changesData: true, undoable: false, destinations: [], widensAccess: false };

const arrived = threads.messages.type({
  value: z.object({ sender: z.string(), subject: z.string() }),
});

const OFFERS = {
  arrived: {
    description: 'A letter arrives.',
    match: MATCH,
    whileRunning: 'count',
    message: arrived,
  },
} as const;

export type LettersOffers = typeof OFFERS;

// A source like mail: it polls, keeps each letter, and fires as it keeps it, in one commit with the
// place it read up to.
export function buildLetters(options: LettersOptions) {
  const kit = defineFeature<LettersTables>()({
    name: 'letters',
    subjects: {
      letter: { shortIDPrefix: 'let', forget: 'plain' },
      box: { shortIDPrefix: 'box', forget: 'plain' },
    },
    migrations: [
      {
        name: 'create-letters',
        up: async (db) => {
          await sql`CREATE TABLE letters_place (place INTEGER NOT NULL) STRICT`.execute(db);
          await sql`CREATE TABLE letters_kept (letter_id TEXT PRIMARY KEY) STRICT`.execute(db);
        },
      },
    ],
    uses: {
      threads: threads.messages.use({ arrived }),
      triggers: threads.triggers.offer<LettersScope, typeof OFFERS>({ offers: OFFERS }),
    },
  });

  return kit.feature({
    operations: {
      'letters.forget': kit.operation({
        description: 'Forgets every letter kept so far.',
        input: NOTHING,
        output: FORGOTTEN,
        impact: () => FORGET_IMPACT,
        describe: () => ({ sentence: 'Forget the letters', fields: [] }),
        apply: async (tx) => {
          const kept = await tx.db.selectFrom('letters_kept').select('letter_id').execute();

          for (const row of kept) {
            await tx.forget({ type: 'letters.letter', id: row.letter_id });
          }

          return done({ forgotten: kept.length });
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'place',
        version: 1,
        kinds: ['letters.kept', 'letters.read'],
        reset: async (db) => {
          await db.deleteFrom('letters_place').execute();
          await db.deleteFrom('letters_kept').execute();
        },
        apply: async (db, event) => {
          if (event.kind === 'letters.kept') {
            await db.insertInto('letters_kept').values({ letter_id: event.subject.id }).execute();

            return;
          }

          await db.deleteFrom('letters_place').execute();
          await db.insertInto('letters_place').values(PLACE.parse(event.clear)).execute();
        },
        forget: async () => {},
      }),
    ],
    workers: [
      kit.worker({
        name: 'poll',
        everyMs: 60_000,
        work: async (ctx) => {
          const kept = await ctx.read((tx) =>
            tx.db.selectFrom('letters_place').select('place').executeTakeFirst(),
          );

          const all = options.readLetters();
          const letters = all.slice(kept?.place ?? 0);

          if (letters.length === 0) {
            return;
          }

          await ctx.write(async (tx) => {
            for (const letter of letters) {
              const subject = tx.newSubject('letters.letter');

              await tx.append({
                kind: 'letters.kept',
                subject,
                copies: [],
                payload: { ...letter },
              });

              await kit.uses.triggers.fire(tx.wired, 'arrived', {
                atMs: tx.nowMs,
                isMatch: (match) => match.sender === undefined || match.sender === letter.sender,
                message: { key: subject.id, value: { ...letter }, copies: [subject] },
              });
            }

            await tx.append({
              kind: 'letters.read',
              subject: { type: 'letters.box', id: 'box' },
              clear: { place: all.length },
            });

            options.beforeCommit?.();
          });
        },
      }),
    ],
  });
}
