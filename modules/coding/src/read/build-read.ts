import { SendRefusedError, done, field, invalid, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { pickTries } from '../call/pick-tries.ts';
import { runServiceCall } from '../call/run-service-call.ts';
import { toContacts } from '../connection/to-contacts.ts';
import { READS_CODING, SEND_WAIT_MS } from '../constants.ts';
import { readSessionName } from '../input/read-session-name.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { pickFollowedRefusal } from '../refusals/pick-followed-refusal.ts';
import { codingIDField } from '../sessions/coding-id-field.ts';
import { readService } from '../state/read-service.ts';
import { readSessionWords } from '../state/read-session-words.ts';
import { readSession } from '../state/read-session.ts';
import type { CodingParts, CodingScope, SessionRow } from '../types.ts';
import { collectTurns } from './collect-turns.ts';
import { cutText, toCutText } from './cut-text.ts';
import { readNotes } from './read-notes.ts';

const readInput = z.strictObject({
  codingID: codingIDField,
  prompt: z
    .boolean()
    .exactOptional()
    .describe(
      'true to add the last 2,000 characters of its first prompt. Leave it out to skip it.',
    ),
  turns: z
    .int()
    .min(1)
    .max(5)
    .exactOptional()
    .describe(
      'How many of its newest turns to add, from 1 to 5, up to 8,000 characters in all, such as 2. Leave it out for none.',
    ),
  notes: z
    .strictObject({
      before: z
        .string()
        .max(100)
        .exactOptional()
        .describe('next of the page before. Leave it out for the newest notes.'),
    })
    .exactOptional()
    .describe(
      'Give {} to read only the notes nixie saved, also once the session has ended or while its service is silent. You get up to 20 notes and 8,000 characters, newest first, and a longer note in numbered parts. Leave out prompt and turns.',
    ),
});

const turn = z.object({
  user: field.outsideText(),
  assistant: field.outsideText(),
  tools: z.array(field.outsideText()),
});

const note = z.object({
  atMs: field.time(),
  label: z.enum(['progress', 'blocked', 'decision']),
  text: field.outsideText(),
  part: z.int().exactOptional(),
});

const states = z.enum(['running', 'waiting', 'idle', 'ended', 'gone']);
const readTurns = z.object({ turns: z.array(turn).nullable(), isCut: z.boolean() });
const question = field.outsideText().nullable();

const readOutput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('session'),
    state: states,
    question,
    lastReply: cutText.nullable(),
    prompt: cutText.nullable().exactOptional(),

    // turns is null for a session that keeps none to read.
    turns: readTurns.exactOptional(),
  }),
  z.object({ kind: z.literal('not-begun'), state: z.enum(['starting', 'unknown']) }),
  z.object({ kind: z.literal('notes'), notes: z.array(note), next: z.string().nullable() }),
]);

type ReadInput = z.output<typeof readInput>;

type ReadOutput = z.output<typeof readOutput>;

const readIntent = z.object({
  externalID: z.string(),
  prompt: z.boolean(),
  turns: z.int(),
});

type ReadIntent = z.infer<typeof readIntent>;

const REPLY_CHARS = 2000;
const PROMPT_CHARS = 2000;

const DESCRIPTION = [
  'Reads a coding session: its state, what it waits for, and the last 2,000 characters of its last reply.',
  'Use it when the session wakes you, or before you steer it.',
  'A session that has not begun reads as starting, or as unknown when nixie cannot tell whether it started.',
  'Pass notes to catch up on what it noted.',
].join(' ');

export function buildRead(
  parts: CodingParts,
): Operation<CodingScope, ReadInput, ReadOutput, CodingRefusal, undefined, ReadIntent, ReadOutput> {
  return {
    description: DESCRIPTION,
    input: readInput,
    output: readOutput,
    refusal: codingRefusal,
    describeRefusal: describeCodingRefusal,
    check: async (input, tx) => {
      if (input.notes !== undefined && (input.prompt !== undefined || input.turns !== undefined)) {
        return invalid(['notes'], 'to read notes, leave out prompt and turns');
      }

      const session = await readSession(tx, input.codingID);

      if (session === null) {
        return refuse({ kind: 'unknown-session' } as const);
      }

      if (input.notes !== undefined) {
        const page = await readNotes(tx, input.codingID, input.notes.before);

        return page === null
          ? invalid(['notes', 'before'], 'pass next of a page of notes, or leave before out')
          : undefined;
      }

      const refusal = pickReadRefusal(session);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: async (input, tx) => {
      const service = await readService(tx);

      return {
        ...READS_CODING,
        contacts: input.notes === undefined ? toContacts(service) : [],
      };
    },
    describe: async (input, tx) => {
      const name = await readSessionName(tx, input.codingID);

      return { sentence: `Read the coding session ${name}`, fields: [] };
    },
    apply: async (tx, input) => {
      if (input.notes !== undefined) {
        const page = await readNotes(tx, input.codingID, input.notes.before);

        return page === null
          ? refuse({ kind: 'unknown-session' } as const)
          : done({ kind: 'notes' as const, notes: [...page.notes], next: page.next });
      }

      const session = await readSession(tx, input.codingID);

      const refusal = pickReadRefusal(session);

      if (refusal !== null || session === null) {
        return refuse(refusal ?? ({ kind: 'unknown-session' } as const));
      }

      if (session.external_id === null) {
        return done({ kind: 'not-begun' as const, state: await readStartState(tx, session) });
      }

      // What this reads repeats the session's words, so a forget of the session erases the result too.
      // nixie knows that a result holds them once the call opens them.
      await readSessionWords(tx, [session]);

      return tx.send({
        externalID: session.external_id,
        prompt: input.prompt === true,
        turns: input.turns ?? 0,
      });
    },
    send: {
      intent: readIntent,
      retry: { kind: 'repeatable' },
      whenUnknown: 'fail',
      waitMs: SEND_WAIT_MS,
      tries: pickTries,
      attempt: async (intent, context) => {
        const read = await runServiceCall(context, parts, (called) =>
          called.service.read(called.line, intent.externalID, {
            prompt: intent.prompt,
            turns: intent.turns,
          }),
        );

        if (read.kind === 'missing') {
          throw new SendRefusedError('The coding session has ended.', { changed: 'nothing' });
        }

        const session = read.value;

        return {
          kind: 'session' as const,
          state: session.state,
          question: session.question,
          lastReply: session.lastReply === null ? null : toCutText(session.lastReply, REPLY_CHARS),
          ...(intent.prompt
            ? { prompt: session.prompt === null ? null : toCutText(session.prompt, PROMPT_CHARS) }
            : {}),
          ...(intent.turns === 0 ? {} : { turns: pickTurns(session.turns, intent.turns) }),
        };
      },
      record: (_tx, _intent, outcome) => {
        const read =
          outcome.kind === 'done' && outcome.sent !== null ? done(outcome.sent) : undefined;

        return Promise.resolve(read);
      },
    },
  };
}

// A start that is still out can be read, so the caller hears that it hasn't begun.
function pickReadRefusal(session: SessionRow | null): CodingRefusal | null {
  return session?.state === 'starting' ? null : pickFollowedRefusal(session);
}

// The most of its own starts that nixie looks through for the one that is out.
const RECENT_STARTS = 200;

async function readStartState(
  tx: ReadTx<CodingScope>,
  session: SessionRow,
): Promise<'starting' | 'unknown'> {
  const starts = await tx.readOwnActions('coding.start', { limit: RECENT_STARTS });

  const start = starts.find((action) => action.id === session.action_id);

  return start?.state === 'sent' ? 'unknown' : 'starting';
}

const TURNS_CHARS = 8000;

function pickTurns(turns: Parameters<typeof collectTurns>[0] | null, count: number) {
  if (turns === null) {
    return { turns: null, isCut: false };
  }

  const collected = collectTurns(turns, count, TURNS_CHARS);

  return {
    turns: collected.turns.map((read) => ({ ...read, tools: [...read.tools] })),
    isCut: collected.isCut,
  };
}
