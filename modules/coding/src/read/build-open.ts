import { done, field, parseStored, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_CODING, CODING_KINDS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { readSessionName } from '../input/read-session-name.ts';
import { startPayload } from '../record/start-payload.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { codingIDField } from '../sessions/coding-id-field.ts';
import { readHappenedText } from '../state/read-happened-text.ts';
import { readSessionWords } from '../state/read-session-words.ts';
import { readSession } from '../state/read-session.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingScope, SessionRow } from '../types.ts';

const openInput = z.strictObject({
  codingID: codingIDField,
  before: z.int().exactOptional().describe('next of the page before. Leave it out for the newest.'),
});

const repo = z.object({ url: z.string(), ref: z.string() });

const happened = z.object({
  eventID: z.string(),
  what: z.enum([
    'running',
    'waiting',
    'idle',
    'ended',
    'gone',
    'progress',
    'blocked',
    'decision',
    'answered',
    'unanswered',
    'lost',
  ]),
  atMs: field.time(),
  text: field.outsideText().nullable(),
});

const openOutput = z.object({
  codingID: field.id(SESSION_SUBJECT_TYPE),
  name: field.outsideText(),
  brief: z.string().nullable(),
  how: z.enum(['found', 'started', 'joined']),
  state: z.enum(['starting', 'running', 'waiting', 'idle', 'ended', 'gone', 'failed', 'lost']),
  question: field.outsideText().nullable(),
  repo: repo.nullable(),
  target: z.string().nullable(),
  isFollowed: z.boolean(),
  isClosed: z.boolean(),
  isPaused: z.boolean(),
  isStopWanted: z.boolean(),
  sinceMs: field.time(),
  lastEventAtMs: field.time().nullable(),
  history: z.array(happened),
  next: z.int().nullable(),
});

// The session page's own read: the brief and the saved history, newest first, with no call to the
// service.
export function buildOpen(): Operation<
  CodingScope,
  z.output<typeof openInput>,
  z.output<typeof openOutput>,
  CodingRefusal
> {
  return {
    description: 'Reads what nixie keeps of one coding session: its brief and its history.',
    input: openInput,
    output: openOutput,
    refusal: codingRefusal,
    describeRefusal: describeCodingRefusal,
    impact: () => ({ ...CHANGES_CODING, changesData: false }),
    describe: async (input, tx) => {
      const name = await readSessionName(tx, input.codingID);

      return { sentence: `Open the coding session ${name}`, fields: [] };
    },
    apply: async (tx, input) => {
      const session = await readSession(tx, input.codingID);

      if (session === null) {
        return refuse({ kind: 'unknown-session' } as const);
      }

      const history = await readHistory(tx, input.codingID, input.before);
      const words = await readSessionWords(tx, [session]);

      const questions =
        session.question_event_id === null
          ? null
          : await readHappenedText(tx, [session.question_event_id]);

      const cause = await tx.readCauseState([
        { type: SESSION_SUBJECT_TYPE, id: session.session_id },
      ]);

      return done({
        codingID: toCodingID(session.session_id),
        name: words.get(session.session_id)?.name ?? '',
        brief: words.get(session.session_id)?.brief ?? null,
        how: session.how,
        state: session.state,
        question: questions?.get(session.question_event_id ?? '') ?? null,
        repo: await readRepo(tx, session),
        target: session.target,
        isFollowed: session.is_followed === 1,
        isClosed: session.is_closed === 1,
        isPaused: cause.held?.scope === 'cause',
        isStopWanted: session.is_stop_wanted === 1,
        sinceMs: session.since_ms,
        lastEventAtMs: session.last_event_at_ms,
        history: history.rows,
        next: history.next,
      });
    },
  };
}

const PAGE_EVENTS = 50;

async function readHistory(tx: ReadTx<CodingScope>, sessionID: string, before: number | undefined) {
  const rows = await tx.db
    .selectFrom('coding_history')
    .select(['event_id', 'seq', 'kind', 'at_ms'])
    .where('session_id', '=', sessionID)
    .where('seq', '<', before ?? Number.MAX_SAFE_INTEGER)
    .orderBy('seq', 'desc')
    .limit(PAGE_EVENTS + 1)
    .execute();

  const page = rows.slice(0, PAGE_EVENTS);

  const texts = await readHappenedText(
    tx,
    page.filter((row) => row.kind !== 'lost').map((row) => row.event_id),
  );

  return {
    rows: page.map((row) => ({
      eventID: row.event_id,
      what: row.kind,
      atMs: row.at_ms,
      text: texts.get(row.event_id) ?? null,
    })),
    next: rows.length > PAGE_EVENTS ? (page.at(-1)?.seq ?? null) : null,
  };
}

async function readRepo(tx: ReadTx<CodingScope>, session: SessionRow) {
  if (session.start_event_id === null) {
    return null;
  }

  const read = await tx.readPayload(session.start_event_id);

  return read.kind === 'present'
    ? parseStored(CODING_KINDS.startBegan, startPayload, read.payload).repo
    : null;
}
