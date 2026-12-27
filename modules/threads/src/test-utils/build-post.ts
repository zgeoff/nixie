import { defineFeature, done, field, isUseAllowed } from '@heynixie/kernel';
import type { ReadTx, Scope, SubjectRef, WiredTx, WriteTx } from '@heynixie/kernel';
import { timers } from '@heynixie/timers';
import { sql } from 'kysely';
import { z } from 'zod';
import { threads } from '../threads.ts';
import type { FireResult } from '../types.ts';

// A letter in one of the post's boxes, with when the post office took it in.
export interface PostedLetter {
  readonly box: string;
  readonly sender: string;
  readonly subject: string;
  readonly takenAtMs: number;

  // The earliest it can have been taken in, for a post office that keeps no exact time.
  readonly takenFromMs?: number;
}

interface PostTables {
  post_letters: { letter_id: string; event_id: string; box: string; taken_at_ms: number };
}

export interface PostScope extends Scope {
  readonly name: 'post';
  readonly tables: PostTables;
  readonly subjects: 'post.letter' | 'post.box';
}

const MATCH = z.object({ box: z.string().optional(), sender: z.string().optional() });
const LETTER = z.object({ sender: z.string(), subject: z.string() });
const KEPT = z.object({ box: z.string(), takenAtMs: z.int() });
const KEY = z.object({ key: z.string() });
const SEND = z.object({ box: z.string(), to: z.string(), key: z.string() });
const SENT = z.object({ asker: z.enum(['set', 'refused', 'no-asker']) });
const DELIVERED = KEY.extend({ untilMs: field.time() });
const IMPACT = { changesData: true, undoable: false, destinations: [], widensAccess: false };

const arrived = threads.messages.type({
  value: LETTER,
  formatWords: (letter) => `Letter from ${letter.sender}: ${letter.subject}`,
});

const rang = threads.messages.type({ value: z.object({ times: z.int() }) });

const OFFERS = {
  arrived: {
    description: 'A letter arrives.',
    match: MATCH,
    whileRunning: 'count',
    message: arrived,
  },
  rang: {
    description: 'The bell rings.',
    match: z.object({}),
    whileRunning: 'wait',
    message: rang,
  },
} as const;

// A source with accounts, as mail has: each letter lies in a box, a poll may find it long after it
// was taken in, and each wait keeps a timer until its source hears that it is over.
export function buildPost() {
  const kit = defineFeature<PostTables>()({
    name: 'post',
    subjects: {
      letter: { shortIDPrefix: 'pst', forget: 'plain' },
      box: { shortIDPrefix: 'pbx', forget: 'plain' },
    },
    migrations: [
      {
        name: 'create-letters',
        up: async (db) => {
          await sql`CREATE TABLE post_letters (
            letter_id TEXT PRIMARY KEY, event_id TEXT NOT NULL, box TEXT NOT NULL,
            taken_at_ms INTEGER NOT NULL
          ) STRICT`.execute(db);
        },
      },
    ],
    uses: {
      threads: threads.messages.use({ arrived, rang }),
      due: timers.use<PostScope>({ onDue: () => Promise.resolve() }),
      triggers: threads.triggers.offer<PostScope, typeof OFFERS>({
        offers: OFFERS,
        readCopies: (_tx, asked) => {
          const box = asked.name === 'arrived' ? asked.match.box : undefined;
          const copies = box === undefined ? [] : [toBox(box)];

          return Promise.resolve(copies);
        },
        readRecent: async (tx, asked) => {
          if (asked.name !== 'arrived') {
            return [];
          }

          const match = asked.match;

          const letters = await readLetters(tx, asked.sinceMs);

          return letters
            .filter(
              (letter) =>
                isLetterMatch(match, letter) && isUseAllowed(asked.onlyUses, toBox(letter.box)),
            )
            .slice(0, asked.limit)
            .map((letter) => ({
              atMs: letter.takenAtMs,
              name: 'arrived',
              value: { sender: letter.sender, subject: letter.subject },
              copies: [letter.ref],
            }));
        },
        onWaitSet: async (tx, wait) => {
          await kit.uses.due.repeat(tx.wired, {
            key: wait.waitID,
            schedule: {
              repeat: { frequency: 'daily', at: ['09:00'] },
              zone: 'UTC',
              catchUp: 'once',
            },
            payload: {},
          });
        },
        onWaitStopped: async (tx, wait) => {
          await kit.uses.due.cancel(tx.wired, wait.waitID);
        },
      }),
    },
  });

  // Keeps the letter and fires for it in one commit, as a poll does with each it finds.
  const takeIn = async (tx: WriteTx<PostScope>, letter: PostedLetter): Promise<void> => {
    const subject = tx.newSubject('post.letter');

    await tx.append({
      kind: 'post.kept',
      subject,
      references: [toBox(letter.box)].map((target) => ({ role: 'copies', target })),
      clear: { box: letter.box, takenAtMs: letter.takenAtMs },
      payload: { sender: letter.sender, subject: letter.subject },
    });

    await kit.uses.triggers.fire(tx.wired, 'arrived', {
      atMs: letter.takenAtMs,
      ...(letter.takenFromMs === undefined ? {} : { fromMs: letter.takenFromMs }),
      uses: [toBox(letter.box)],
      isMatch: (match) => isLetterMatch(match, letter),
      message: {
        key: subject.id,
        value: { sender: letter.sender, subject: letter.subject },
        copies: [subject, toBox(letter.box)],
      },
    });
  };

  const feature = kit.feature({
    operations: {
      'post.send': kit.operation({
        description: 'Posts a letter, and waits for the reply.',
        input: SEND,
        output: SENT,
        impact: () => IMPACT,
        describe: () => ({ sentence: 'Post a letter', fields: [] }),
        apply: async (tx, input) => {
          const set = await kit.uses.triggers.setWaitForAsker(tx.wired, tx.action, {
            key: input.key,
            name: 'arrived',
            match: { box: input.box, sender: input.to },
          });

          return done({ asker: set.kind });
        },
      }),
      'post.lost': kit.operation({
        description: 'Says that a letter never went, so nobody waits for its reply.',
        input: KEY,
        output: z.null(),
        impact: () => IMPACT,
        describe: () => ({ sentence: 'Give a letter up', fields: [] }),
        apply: async (tx, input) => {
          await kit.uses.triggers.stopWaitForAsker(tx.wired, input.key);

          return done(null);
        },
      }),
      'post.delivered': kit.operation({
        description: 'Says that a letter went, and until when its reply is waited for.',
        input: DELIVERED,
        output: z.null(),
        impact: () => IMPACT,
        describe: () => ({ sentence: 'Mark a letter as delivered', fields: [] }),
        apply: async (tx, input) => {
          await kit.uses.triggers.limitWaitForAsker(tx.wired, input.key, input.untilMs);

          return done(null);
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'letters',
        version: 1,
        kinds: ['post.kept'],
        reset: async (db) => {
          await db.deleteFrom('post_letters').execute();
        },
        apply: async (db, event) => {
          const kept = KEPT.parse(event.clear);

          await db
            .insertInto('post_letters')
            .values({
              letter_id: event.subject.id,
              event_id: event.eventID,
              box: kept.box,
              taken_at_ms: kept.takenAtMs,
            })
            .execute();
        },
        forget: async () => {},
      }),
    ],
  });

  return {
    feature,
    takeIn,
    ring: (wired: WiredTx, times: number, atMs: number): Promise<FireResult> =>
      kit.uses.triggers.fire(wired, 'rang', {
        atMs,
        isMatch: () => true,
        message: { key: `rang/${String(times)}`, value: { times }, copies: [] },
      }),
    mayStop: kit.uses.triggers.mayStop,
    forgetBox: (tx: WriteTx<PostScope>, box: string) => tx.forget(toBox(box)),
    forgetLetters: async (tx: WriteTx<PostScope>) => {
      const kept = await tx.db.selectFrom('post_letters').select('letter_id').execute();

      for (const row of kept) {
        await tx.forget({ type: 'post.letter', id: row.letter_id });
      }
    },
  };
}

function toBox(box: string) {
  return { type: 'post.box', id: box } as const satisfies SubjectRef;
}

interface KeptLetter extends PostedLetter {
  readonly ref: SubjectRef;
}

// The letters taken in since then that nobody forgot, newest first.
async function readLetters(tx: ReadTx<PostScope>, sinceMs: number): Promise<KeptLetter[]> {
  const rows = await tx.db
    .selectFrom('post_letters')
    .selectAll()
    .where('taken_at_ms', '>=', sinceMs)
    .orderBy('taken_at_ms', 'desc')
    .execute();

  const letters: KeptLetter[] = [];

  for (const row of rows) {
    const read = await tx.readPayload(row.event_id);

    if (read.kind === 'present') {
      letters.push({
        ...LETTER.parse(read.payload),
        box: row.box,
        takenAtMs: row.taken_at_ms,
        ref: { type: 'post.letter', id: row.letter_id },
      });
    }
  }

  return letters;
}

function isLetterMatch(match: z.infer<typeof MATCH>, letter: PostedLetter): boolean {
  return (
    (match.box === undefined || match.box === letter.box) &&
    (match.sender === undefined || match.sender === letter.sender)
  );
}
