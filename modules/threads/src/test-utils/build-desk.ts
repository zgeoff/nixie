import { defineFeature, done } from '@heynixie/kernel';
import type { ActionResult, LateNotice, Scope, WiredTx, WriteTx } from '@heynixie/kernel';
import { pick } from '@zgeoff/std';
import { sql } from 'kysely';
import { z } from 'zod';
import { lateResult, runStopped, text, wakeLimitReached } from '../messages/own-types.ts';
import { threads } from '../threads.ts';
import type { Message, OverLimit, Step } from '../types.ts';

interface DeskCall {
  readonly id: string;
  readonly operation: string;
  readonly input: unknown;
}

export interface DeskAnswer {
  readonly text: string;
  readonly calls?: readonly DeskCall[];
}

// The scripted model: gets the transcript so far, and answers with words and calls.
export type DeskModel = (transcript: readonly string[], signal: AbortSignal) => Promise<DeskAnswer>;

interface DeskTurnEnd {
  readonly threadID: string;
  readonly isInterrupted: boolean;
  readonly text: string;
}

export interface DeskTables {
  desk_records: {
    event_id: string;
    seq: number;
    thread_id: string;
    kind: 'input' | 'answer' | 'result' | 'interrupted';
    tool_use_id: string | null;
    body: string;
  };
}

export interface DeskScope extends Scope {
  readonly name: 'desk';
  readonly tables: DeskTables;
  readonly subjects: 'desk.run' | 'desk.record' | 'desk.session';
}

export interface DeskOptions {
  readonly model: DeskModel;

  // Runs at each named moment of a step, so a test can crash nixie there.
  readonly at?: (moment: string) => Promise<void>;

  // What the desk does in the transaction that ends a turn, as tasks report and finish there.
  readonly turnEnded?: (tx: WriteTx<DeskScope>, end: DeskTurnEnd) => Promise<void>;

  // Gets each message the desk takes, as it takes it.
  readonly onTaken?: (message: Message) => void;

  // What the desk does for a thread about to step between runs.
  readonly onWoken?: (tx: WriteTx<DeskScope>, threadID: string) => Promise<void>;
}

export type Desk = ReturnType<typeof buildDesk>;

const recordSchema = z.object({
  threadID: z.string(),
  kind: z.enum(['input', 'answer', 'result', 'interrupted']),
  toolUseID: z.string().nullable(),
  body: z.string(),
});

const callsSchema = z.array(
  z.object({ id: z.string(), operation: z.string(), input: z.unknown() }),
);

const PASTED = z.object({
  start: z.int(),
  end: z.int(),
  source: z.enum(['pasted', 'dropped']),
});

const POST = z.object({
  threadID: z.string(),
  words: z.string(),
  pasted: z.array(PASTED).exactOptional(),
});

// A note one feature leaves another, read by its words.
export const note = threads.messages.type({
  value: z.object({ words: z.string(), dueAtMs: z.int() }),
  formatWords: (shown) => `${shown.words}, due ${String(shown.dueAtMs)}`,
  pickShownAs: () => 'note',
});

// A note only the user sees, such as a file the assistant sent them.
const shown = threads.messages.type({
  value: z.object({ words: z.string() }),
  isForUser: true,
});

// A runner like the assistant: each turn is many requests and calls, with a commit after each, and
// its transcript says where a cut step goes on.
export function buildDesk(options: DeskOptions) {
  const kit = defineFeature<DeskTables>()({
    name: 'desk',
    subjects: {
      run: { shortIDPrefix: 'drn', forget: 'plain' },
      record: { shortIDPrefix: 'rec', forget: 'plain' },
      session: { shortIDPrefix: 'ses', forget: 'plain' },
    },
    migrations: [
      {
        name: 'create-records',
        up: async (db) => {
          await sql`CREATE TABLE desk_records (
            event_id TEXT PRIMARY KEY, seq INTEGER NOT NULL, thread_id TEXT NOT NULL,
            kind TEXT NOT NULL, tool_use_id TEXT, body TEXT NOT NULL
          ) STRICT`.execute(db);
        },
      },
    ],
    uses: {
      threads: threads.messages.use({ note, shown }),
      work: threads.runners.use<DeskScope>({
        slots: 1,
        runStep: (step) => runDeskStep(step),
        onWoken: (tx, threadID) => options.onWoken?.(tx, threadID) ?? Promise.resolve(),
      }),
    },
  });

  const messages = kit.uses.threads;
  const work = kit.uses.work;
  const at = options.at ?? (() => Promise.resolve());

  const runDeskStep = async (step: Step<DeskScope>): Promise<void> => {
    while (true) {
      const isTurnOver = await runDeskRound(step);

      if (isTurnOver) {
        return;
      }
    }
  };

  // Hears what is new, then finishes the last answer's calls, then asks the model again.
  const runDeskRound = async (step: Step<DeskScope>): Promise<boolean> => {
    const threadID = step.thread.id;

    const unread = await step.unread();

    await step.commit(async (tx) => {
      await tx.take(unread);

      for (const message of unread) {
        options.onTaken?.(message);

        await writeRecord(tx, {
          threadID,
          kind: 'input',
          toolUseID: null,
          body: describe(message),
        });
      }
    });

    const records = await step.commit((tx) => readRecords(tx, threadID));

    const answer = records.findLast((record) => record.kind === 'answer');
    const later = answer === undefined ? records : records.slice(records.indexOf(answer) + 1);

    const open = (
      typeof answer?.tool_use_id === 'string'
        ? callsSchema.parse(JSON.parse(answer.tool_use_id))
        : []
    ).filter((call) => !later.some((record) => record.tool_use_id === call.id));

    for (const call of open) {
      await at('before-act');

      const result = await step.act(call.id, call.operation, call.input);

      await at('after-act');

      await step.commit((tx) =>
        writeRecord(tx, {
          threadID,
          kind: 'result',
          toolUseID: call.id,
          body: `${call.operation}: ${JSON.stringify(pickShown(result, undefined))}`,
        }),
      );

      await at('after-commit');
    }

    // The next round hears what came meanwhile before it asks the model.
    if (open.length > 0) {
      return false;
    }

    if (later.length === 0 || later.at(-1)?.kind === 'interrupted') {
      return true;
    }

    if (step.interrupted.aborted) {
      return writeTurnEnd(step, { isInterrupted: true, text: '' });
    }

    let next: DeskAnswer;

    try {
      next = await options.model(
        records.map((record) => record.body),
        AbortSignal.any([step.stopped, step.interrupted]),
      );
    } catch (error) {
      if (step.interrupted.aborted && !step.stopped.aborted) {
        return writeTurnEnd(step, { isInterrupted: true, text: '' });
      }

      throw error;
    }

    const calls = next.calls ?? [];

    await step.commit(async (tx) => {
      await writeRecord(tx, {
        threadID,
        kind: 'answer',
        toolUseID: calls.length === 0 ? null : JSON.stringify(calls),
        body: next.text,
      });

      if (next.text !== '') {
        await tx.say({ text: next.text });
      }
    });

    if (calls.length > 0) {
      return false;
    }

    const left = await step.unread();

    return left.length === 0
      ? writeTurnEnd(step, { isInterrupted: false, text: next.text })
      : false;
  };

  // Ends the turn, and keeps that the user cut it short.
  const writeTurnEnd = async (
    step: Step<DeskScope>,
    end: Omit<DeskTurnEnd, 'threadID'>,
  ): Promise<true> => {
    const threadID = step.thread.id;

    await step.commit(async (tx) => {
      if (end.isInterrupted) {
        await writeRecord(tx, {
          threadID,
          kind: 'interrupted',
          toolUseID: null,
          body: 'interrupted',
        });
      }

      await options.turnEnded?.(tx, { threadID, ...end });
    });

    return true;
  };

  const feature = kit.feature({
    operations: {
      // The user's client and a screen both post here, each as its own actor, from a session that
      // the action's cause names. The device's name comes from that session, never from the input.
      'desk.post': kit.operation({
        description: 'Says something to a thread.',
        input: POST,
        output: z.null(),
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Say something', fields: [] }),
        apply: async (tx, input) => {
          const session = tx.action.cause.find((subject) => subject.type === 'desk.session');

          await messages.deliver(tx.wired, input.threadID, 'text', {
            key: tx.action.id,
            value: {
              text: input.words,
              ...pick(input, ['pasted']),
              ...(session === undefined ? {} : { session: session.id }),
            },
            copies: [],
            wake: true,
            from: { action: tx.action },
          });

          return done(null);
        },
      }),
    },
    projections: [
      kit.projection({
        name: 'records',
        version: 2,
        kinds: ['desk.recorded'],
        reset: async (db) => {
          await db.deleteFrom('desk_records').execute();
        },
        apply: async (db, event) => {
          const record = recordSchema.parse(event.clear);

          await db
            .insertInto('desk_records')
            .values({
              event_id: event.eventID,
              seq: event.seq,
              thread_id: record.threadID,
              kind: record.kind,
              tool_use_id: record.toolUseID,
              body: record.body,
            })
            .execute();
        },
        forget: async () => {},
      }),
    ],
  });

  return {
    feature,
    messages,
    work,

    // Begins a run that the desk's own subject names.
    begin: (wired: WiredTx, threadID: string, runID: string) =>
      work.begin(wired, threadID, { run: { type: 'desk.run', id: runID } }),
    readTranscript: (tx: Pick<WriteTx<DeskScope>, 'db'>, threadID: string) =>
      readTranscript(tx, threadID),
  };
}

function writeRecord(tx: WriteTx<DeskScope>, record: z.infer<typeof recordSchema>) {
  return tx.append({
    kind: 'desk.recorded',
    subject: tx.newSubject('desk.record'),
    clear: record,
  });
}

function describe(message: Message): string {
  if (message.value === null) {
    return 'forgotten';
  }

  if (text.is(message)) {
    return `${describeSender(message)}: ${message.value?.text ?? ''}`;
  }

  if (lateResult.is(message) && message.value !== null) {
    return `late ${message.value.key ?? 'of another thread'}: ${JSON.stringify(pickShown(message.value.result, message.value.later))}`;
  }

  if (runStopped.is(message)) {
    return 'run stopped';
  }

  if (wakeLimitReached.is(message)) {
    return 'the wake limit';
  }

  return note.is(message) && message.value !== null
    ? `note: ${message.value.words}`
    : `${message.type}: ${JSON.stringify(message.value)}`;
}

function describeSender(message: Message): string {
  const from = message.from;

  if (from.kind === 'user') {
    return 'the user';
  }

  return from.kind === 'actor' ? `the actor ${from.actorID}` : 'heard';
}

// The parts of a result that stay the same on every run of a test.
function pickShown(result: ActionResult | OverLimit, later: LateNotice['later']): object {
  return {
    kind: result.kind,
    ...(later === undefined ? {} : { isBack: later.isBack }),
    ...('value' in result ? { value: result.value } : {}),
    ...('reason' in result && typeof result.reason === 'string' ? { reason: result.reason } : {}),
  };
}

function readRecords(tx: Pick<WriteTx<DeskScope>, 'db'>, threadID: string) {
  return tx.db
    .selectFrom('desk_records')
    .selectAll()
    .where('thread_id', '=', threadID)
    .orderBy('seq')
    .execute();
}

async function readTranscript(tx: Pick<WriteTx<DeskScope>, 'db'>, threadID: string) {
  const records = await readRecords(tx, threadID);

  return records.map((record) => record.body);
}
