import { defineFeature, field } from '@heynixie/kernel';
import type { Scope } from '@heynixie/kernel';
import { messageType, messages, triggers } from '@heynixie/threads';
import { z } from 'zod';

export interface Letter {
  readonly sender: string;
  readonly subject: string;
}

interface LettersTables {
  letters_place: { place: number };
}

interface LettersScope extends Scope {
  readonly name: 'letters';
  readonly tables: LettersTables;
  readonly subjects: 'letters.letter' | 'letters.source';
}

const MATCH = z.object({
  sender: z.string().optional().describe('Who it is from. Leave it out for anyone.'),
});

const PLACE = z.object({ place: z.int() });

const arrived = messageType({
  value: z.object({ sender: field.outsideText(), subject: field.outsideText() }),
});

export interface LettersSourceOptions {
  readonly readLetters: () => readonly Letter[];

  readonly pollMs?: number;

  // Runs at a named moment, so a test can end the process there.
  readonly at?: (moment: string) => void;
}

// A source like mail: it polls, keeps each letter, and says that one arrived.
export function createLettersSource(options: LettersSourceOptions) {
  const kit = defineFeature<LettersTables>()({
    name: 'letters',
    subjects: { letter: { shortIDPrefix: 'l' }, source: {} },
    migrations: [
      {
        name: 'create-letters',
        up: async (db) => {
          await db.schema
            .createTable('letters_place')
            .addColumn('place', 'integer', (column) => column.notNull())
            .execute();
        },
      },
    ],
    uses: {
      threads: messages({ arrived }),
      triggers: triggers<LettersScope>({
        offers: {
          arrived: { description: 'A letter arrives.', match: MATCH, whileRunning: 'count' },
        },
        describeWait: (_tx, wait) => {
          const sender = MATCH.parse(wait.match).sender;

          return Promise.resolve(`each letter from ${sender ?? 'anyone'}`);
        },
      }),
    },
  });

  return kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'place',
        version: '1',
        kinds: ['letters.read', 'letters.kept'],
        reset: async (db) => {
          await db.deleteFrom('letters_place').execute();
        },
        apply: async (db, event) => {
          if (event.kind === 'letters.read') {
            await db.deleteFrom('letters_place').execute();
            await db.insertInto('letters_place').values(PLACE.parse(event.clear)).execute();
          }
        },
        forget: async () => {},
      }),
    ],
    workers: [
      kit.worker({
        name: 'poll',
        everyMs: options.pollMs ?? 30_000,
        work: async (context) => {
          const kept = await context.read((tx) =>
            tx.db.selectFrom('letters_place').select('place').executeTakeFirst(),
          );

          const all = options.readLetters();
          const letters = all.slice(kept?.place ?? 0);

          if (letters.length === 0) {
            return;
          }

          await context.write(async (tx) => {
            for (const letter of letters) {
              const subject = tx.newSubject('letters.letter');

              await tx.append({ kind: 'letters.kept', subject, payload: { ...letter } });

              const heard = await kit.uses.triggers.fire(tx.wired, 'arrived', {
                atMs: tx.nowMs,
                fits: (match) => {
                  const sender = MATCH.parse(match).sender;

                  return sender === undefined || sender === letter.sender;
                },
              });

              for (const hearing of heard) {
                await kit.uses.threads.deliver(tx.wired, hearing.threadID, 'arrived', {
                  key: subject.id,
                  value: { ...letter },
                  copies: [subject],
                  wake: hearing.wake,
                });
              }
            }

            await tx.append({
              kind: 'letters.read',
              subject: { type: 'letters.source', id: 'host' },
              clear: { place: all.length },
            });

            options.at?.('in-the-commit');
          });

          options.at?.('after-the-commit');
        },
      }),
    ],
  });
}
