import { defineFeature, done, field } from '@heynixie/kernel';
import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { z } from 'zod';
import { messages } from '../messages.ts';
import { messageType } from '../messages/message-type.ts';
import { wakeRules } from '../wake-rules.ts';

export interface HostLetter {
  readonly hostID: string;
  readonly atMs: number;
  readonly sender: string;
  readonly subject: string;

  // The exchange of letters it belongs to, as the host names it.
  readonly exchange: string;
}

export interface LetterHost {
  // The letters after a place in the host's list, and the place after them.
  readonly readAfter: (
    place: number,
  ) => Promise<{ readonly place: number; readonly letters: readonly HostLetter[] }>;
  readonly post: (words: string) => Promise<{ readonly exchange: string }>;
}

interface LettersTables {
  letters_letters: { letter_id: string; host_id: string };
  letters_place: { place: number };
}

interface LettersScope {
  readonly name: 'letters';
  readonly tables: LettersTables;
  readonly subjects: 'letters.letter' | 'letters.source';
}

const ruleID = field.id('threads.rule');

const arrivedLetter = z.object({
  letter: field.id('letters.letter'),
  ruleIDs: z.array(ruleID),
  sender: field.outsideText(),
  subject: field.outsideText(),
});

export const letterArrived = messageType({ value: arrivedLetter });

const letterMatch = z.object({
  sender: z.string().optional(),
  exchange: z.string().optional(),
});

interface LettersOptions {
  readonly host: LetterHost;
  readonly pickThreadID: (cause: readonly SubjectRef[]) => string;

  // Runs inside the transaction that keeps and delivers, so a test can cut it there.
  readonly beforeDeliver: () => void;
}

const POLL_MS = 30_000;
const LETTER_ID = z.object({ letterID: z.string() });
const REPLY = z.object({ words: z.string() });
const REPLY_INTENT = REPLY.extend({ threadID: z.string(), sentAtMs: z.int() });
const SENT = z.object({ exchange: z.string() });
const PLACE = z.object({ place: z.int() });

// A source like mail: it polls a host, keeps each letter, and wakes whom the user's rules name.
export function createLettersFeature(options: LettersOptions) {
  const kit = defineFeature<LettersTables>()({
    name: 'letters',
    subjects: { letter: { shortIDPrefix: 'l' }, source: { shortIDPrefix: 's' } },
    migrations: [
      {
        name: 'create-letters',
        up: async (db) => {
          await sql`CREATE TABLE letters_letters (
            letter_id TEXT PRIMARY KEY, host_id TEXT NOT NULL UNIQUE
          ) STRICT`.execute(db);

          await sql`CREATE TABLE letters_place (place INTEGER NOT NULL) STRICT`.execute(db);
        },
      },
    ],
    uses: {
      threads: messages({ arrived: letterArrived }),
      rules: wakeRules({ match: letterMatch }),
    },
  });

  const threads = kit.uses.threads;
  const rules = kit.uses.rules;

  const writeArrival = async (tx: WriteTx<LettersScope>, letter: HostLetter): Promise<void> => {
    const known = await tx.db
      .selectFrom('letters_letters')
      .select('letter_id')
      .where('host_id', '=', letter.hostID)
      .executeTakeFirst();

    if (known !== undefined) {
      return;
    }

    const subject = tx.newSubject('letters.letter');

    await tx.append({
      kind: 'letters.kept',
      subject,
      clear: { hostID: letter.hostID },
      payload: { sender: letter.sender, subject: letter.subject },
    });

    const wakes = await rules.resolveWakes(tx.wired, {
      atMs: letter.atMs,
      fits: (match) =>
        (match.sender === undefined || match.sender === letter.sender) &&
        (match.exchange === undefined || match.exchange === letter.exchange),
    });

    options.beforeDeliver();

    for (const wake of wakes) {
      await threads.deliver(tx.wired, wake.threadID, 'arrived', {
        key: subject.id,
        value: {
          letter: subject.id,
          ruleIDs: [...wake.ruleIDs],
          sender: letter.sender,
          subject: letter.subject,
        },
        copies: [subject],
        wake: wake.wake,
      });
    }
  };

  const feature = kit.feature({
    operations: {
      'letters.reply': kit.operation({
        description: 'Answers a letter, and wakes this thread when someone writes back.',
        input: REPLY,
        output: SENT,
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [{ kind: 'host', id: 'letters.test' }],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Answer a letter', fields: [] }),
        apply: (tx, input) =>
          tx.send({
            words: input.words,
            threadID: options.pickThreadID(tx.action.cause),
            sentAtMs: tx.nowMs,
          }),
        send: {
          intent: REPLY_INTENT,
          retry: { kind: 'never' },
          waitMs: 1000,
          attempt: (intent) => options.host.post(intent.words),
          record: async (tx, intent, outcome) => {
            if (outcome.kind !== 'done' || outcome.sent === null) {
              return;
            }

            await rules.set(tx.wired, {
              match: { exchange: outcome.sent.exchange },
              threadID: intent.threadID,
              sinceMs: intent.sentAtMs,
              untilMs: intent.sentAtMs + 7 * 86_400_000,
              windowMs: 60_000,
            });

            return done({ exchange: outcome.sent.exchange });
          },
        },
      }),
      'letters.forget': kit.operation({
        description: 'Forgets a letter.',
        input: LETTER_ID,
        output: z.null(),
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Forget a letter', fields: [] }),
        apply: async (tx, input) => {
          await tx.forget({ type: 'letters.letter', id: input.letterID });

          return done(null);
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'letters',
        version: '1',
        kinds: ['letters.kept', 'letters.read'],
        reset: async (db) => {
          await db.deleteFrom('letters_letters').execute();
          await db.deleteFrom('letters_place').execute();
        },
        apply: async (db, event) => {
          if (event.kind === 'letters.read') {
            await db.deleteFrom('letters_place').execute();
            await db.insertInto('letters_place').values(PLACE.parse(event.clear)).execute();

            return;
          }

          const kept = z.object({ hostID: z.string() }).parse(event.clear);

          await db
            .insertInto('letters_letters')
            .values({ letter_id: event.subject.id, host_id: kept.hostID })
            .execute();
        },
        forget: async () => {},
      }),
    ],
    workers: [
      kit.worker({
        name: 'poll',
        everyMs: POLL_MS,
        work: async (context) => {
          const from = await context.read((tx) =>
            tx.db.selectFrom('letters_place').select('place').executeTakeFirst(),
          );

          const page = await options.host.readAfter(from?.place ?? 0);

          if (page.place === from?.place) {
            return;
          }

          // Keeping the news, finding whom it is for, delivering it and moving on all commit at once.
          await context.write(async (tx) => {
            for (const letter of page.letters) {
              await writeArrival(tx, letter);
            }

            await tx.append({
              kind: 'letters.read',
              subject: { type: 'letters.source', id: 'host' },
              clear: { place: page.place },
            });
          });
        },
      }),
    ],
  });

  return {
    feature,
    rules,
    readLetterIDs: (tx: Pick<WriteTx<LettersScope>, 'db'>) =>
      tx.db.selectFrom('letters_letters').select('letter_id').execute(),
  };
}
