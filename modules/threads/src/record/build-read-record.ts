import { done, field, invalid, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import type { QueryVector, SearchQueries } from '@heynixie/search';
import { z } from 'zod';
import { MESSAGE_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { findAskingThread } from '../find-asking-thread.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { buildRecordSelect } from './build-record-select.ts';
import type { RecordFilter } from './build-record-select.ts';
import { pickRecordCursor } from './pick-record-cursor.ts';
import type { RecordCursor } from './pick-record-cursor.ts';
import { readFoundPage } from './read-found-page.ts';
import { readOrdinaryRecord } from './read-ordinary-record.ts';
import { readRecordPage } from './read-record-page.ts';
import { readWholeMessage } from './read-whole-message.ts';
import type { OrdinaryRecordLookup, RecordPage } from './types.ts';

const speaker = z.enum(['user', 'assistant', 'others']);

const input = z.strictObject({
  threadID: field
    .id(THREAD_SUBJECT_TYPE)
    .exactOptional()
    .describe(
      'The thread to read or search, as a thread lookup shows it. Leave it out to search every thread, or to read your own when you pass no query or about.',
    ),
  from: field.time().exactOptional().describe('Reads only what was said from this time on.'),
  to: field.time().exactOptional().describe('Reads only what was said before this time.'),
  query: z
    .string()
    .max(200)
    .regex(/\S/u, 'a query needs at least one word')
    .exactOptional()
    .describe(
      'Words every message must hold, in any case, such as "birthday cake". Small words count too, so leave out ones such as "before". The newest match comes first. Pass query or about, not both.',
    ),
  about: z
    .string()
    .max(500)
    .regex(/\S/u, 'about needs at least one word')
    .exactOptional()
    .describe(
      'What you are looking for, in your own words, such as "when we talked about moving to a new flat". Use it when you don\'t know the exact words. The best match comes first. Pass query or about, not both.',
    ),
  include: z
    .array(speaker)
    .min(1)
    .exactOptional()
    .describe(
      "Whose messages to read: user for {{ owner.name }}'s, assistant for replies, and others for messages from another thread or a feature. Leave it out for user and assistant.",
    ),
  newestFirst: z
    .literal(true)
    .exactOptional()
    .describe(
      'true starts with the latest messages. Leave it out for the oldest first, and for a search, which has its own order.',
    ),
  after: z
    .string()
    .regex(/^(?:\d{1,15}|\d{1,15}_\d{1,15}|m\d{1,15})$/u)
    .exactOptional()
    .describe(
      'The next value of the page before, with the same other fields. Leave it out for the first page.',
    ),
  limit: z
    .int()
    .min(1)
    .max(50)
    .exactOptional()
    .describe(
      'The most messages a page holds, from 1 to 50. Leave it out for 20. A page that would pass the size limit holds fewer, with a next value.',
    ),
  messageID: field
    .id(MESSAGE_SUBJECT_TYPE)
    .exactOptional()
    .describe(
      'One message to read whole, from any thread, such as an entry whose isCut is true. Pass it alone, or with after to read its next page.',
    ),
});

const pasted = z.strictObject({
  start: z.int(),
  end: z.int(),
  source: z.enum(['pasted', 'dropped']),
});

const fromThread = z.strictObject({ thread: field.id(THREAD_SUBJECT_TYPE) });
const fromFeature = z.strictObject({ feature: z.string() });

const rest = {
  pasted: z.array(pasted).exactOptional(),
  fileIDs: z.array(field.file()).exactOptional(),
  isCut: z.boolean(),
};

const said = z.strictObject({
  messageID: field.id(MESSAGE_SUBJECT_TYPE),
  who: z.enum(['user', 'assistant']),
  atMs: field.time(),
  text: z.string().nullable(),
  ...rest,
});

// Words that neither the user nor the reader said, which alone read as text from outside.
const passedOn = z.strictObject({
  messageID: field.id(MESSAGE_SUBJECT_TYPE),
  who: z.enum(['assistant', 'others']),
  sentBy: z.union([fromThread, fromFeature]),
  atMs: field.time(),
  text: field.outsideText().nullable(),
  ...rest,
});

const entry = z.union([said, passedOn]);
const output = z.strictObject({ entries: z.array(entry), next: z.string().nullable() });

const refusal = z.strictObject({
  kind: z.enum([
    'unknown-thread',
    'unknown-message',
    'meaning-not-ready',
    'inside-character',
    'past-end',
  ]),
});

interface WordTypeQuery {
  readonly omitsReferenceTypes: true;
}

// The types of message that hold words, known once the host starts. A reference type keeps its words
// on another message, so a read whose lookup gives that message a place leaves the type out.
export type ListWordTypes = (query?: WordTypeQuery) => readonly string[];

type ReadRecordInput = z.input<typeof input> & Readonly<Record<string, unknown>>;

export type ReadRecordOperation = Operation<
  ThreadsScope,
  ReadRecordInput,
  RecordPage,
  z.infer<typeof refusal>,
  QueryVector
>;

const DESCRIPTION = [
  'Returns past messages with who wrote them, their IDs and times, and their thread IDs when you search every thread.',
  'Use it to find what was said earlier, such as a date {{ owner.name }} gave or a reply you sent.',
  "In {{ owner.name }}'s messages, pasted lists the spans that were pasted or dropped in, not typed. fileIDs lists the files that came with a message.",
  'A forgotten message keeps its place with a null text, and no search finds it.',
].join(' ');

const REFUSALS = {
  'unknown-thread': 'There is no such thread.',
  'unknown-message': 'There is no message with words under that ID.',
  'meaning-not-ready': 'The search by meaning is not ready yet. Search by words.',

  'inside-character': 'after is inside a character; pass a next value as given.',
  'past-end': 'after is past the end of the message; pass a next value as given.',
} as const;

const DEFAULT_LIMIT = 20;

// The least likeness that a search by meaning counts as a match.
const MIN_SIMILARITY = 0.3;

// Reads what was said on a thread: the words it was sent and the words it said. Every thread whose
// run holds the operation may read every other.
export function buildReadRecord(
  search: SearchQueries,
  listWordTypes: ListWordTypes,
  scrubText: (text: string) => string,
  lookup?: OrdinaryRecordLookup,
): ReadRecordOperation {
  const schemas = lookup === undefined ? { input, output } : buildOrdinarySchemas(lookup);

  return {
    description: DESCRIPTION,
    toolName: 'log_read',
    ...schemas,
    refusal,
    content: ['query', 'about'],
    describeRefusal: (refused) => REFUSALS[refused.kind],
    check: (request) => findInputIssue(request, lookup?.participant.field),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read what was said on a thread', fields: [] }),
    prepare: (request) =>
      request.about === undefined
        ? Promise.resolve({ kind: 'none', reason: 'no-text' })
        : search.encodeQuery(request.about),
    apply: async (tx, request, vector) => {
      const cursor = pickRecordCursor(request.after);
      const readerID = findAskingThread(tx.action.cause);

      if (lookup !== undefined) {
        const participantID = request[lookup.participant.field];

        const read = await readOrdinaryRecord(
          tx,
          { ...request, ...(typeof participantID === 'string' ? { participantID } : {}) },
          {
            lookup,
            inboxSearch: search,
            types:
              request.messageID === undefined
                ? listWordTypes({ omitsReferenceTypes: true })
                : listWordTypes(),
            readerID,
            cursor,
            vector,
            scrubText,
          },
        );

        if (read.kind === 'page') {
          return done(read.page);
        }

        const canBeInboxOnly = read.kind === 'unknown-thread' || read.kind === 'unknown-message';

        if (!canBeInboxOnly || participantID !== undefined) {
          return refuse({ kind: read.kind });
        }
      }

      if (request.messageID !== undefined) {
        const start = cursor.kind === 'message' ? cursor.start : 0;

        const read = await readWholeMessage(
          tx,
          { messageID: request.messageID, start, readerID, types: listWordTypes() },
          scrubText,
        );

        return read.kind === 'page' ? done(read.page) : refuse({ kind: read.kind });
      }

      const threadID = request.threadID ?? readerID;

      if (threadID === null || (await readThreadRow(tx, threadID)) === null) {
        return refuse({ kind: 'unknown-thread' as const });
      }

      if (request.about !== undefined && vector.kind === 'none') {
        return refuse({ kind: 'meaning-not-ready' as const });
      }

      const filter: RecordFilter = {
        threadID,
        types: listWordTypes(),
        include: request.include ?? ['user', 'assistant'],
        ...(request.from === undefined ? {} : { fromMs: request.from }),
        ...(request.to === undefined ? {} : { toMs: request.to }),
      };

      const limit = request.limit ?? DEFAULT_LIMIT;

      if (request.about === undefined && request.query === undefined) {
        const page = await readRecordPage(
          tx,
          filter,
          {
            order: request.newestFirst === true ? 'newest' : 'oldest',
            afterSeq: cursor.kind === 'page' ? cursor.seq : null,
            limit,
            readerID,
          },
          scrubText,
        );

        return done(page);
      }

      // A search by meaning sees only the messages the read covers, so a message of another thread
      // that waits for its vector never holds this one up.
      const covered = request.about === undefined ? null : await readCoveredIDs(tx, filter);

      const found = search.readHits({
        text: request.query ?? '',
        query: vector,
        isEveryWord: true,
        limit: Number.MAX_SAFE_INTEGER,
        minSimilarity: MIN_SIMILARITY,
        ...(covered === null ? {} : { isVisible: (subject) => covered.has(subject.id) }),
      });

      // Until every message the read covers has its vector, a search by meaning misses some, which
      // reads as nothing more to find.
      const isMeaningReady = found.mode === 'hybrid' && found.fallback === undefined;

      if (request.about !== undefined && !isMeaningReady) {
        return refuse({ kind: 'meaning-not-ready' as const });
      }

      const page = await readFoundPage(
        tx,
        filter,
        {
          hits: found.hits,
          order: request.about === undefined ? 'newest' : 'best',
          after: cursor.kind === 'found' ? cursor.place : null,
          limit,
          readerID,
        },
        scrubText,
      );

      return done(page);
    },
  };
}

function buildOrdinarySchemas(lookup: OrdinaryRecordLookup) {
  const threadID = z.union([field.id(lookup.threadType), field.id(THREAD_SUBJECT_TYPE)]);
  const messageID = z.union([field.id(lookup.messageType), field.id(MESSAGE_SUBJECT_TYPE)]);
  const participantID = field.id(lookup.participant.subjectType);
  const participantFields = { [lookup.participant.field]: participantID };
  const shared = { ...rest, messageID, threadID: threadID.exactOptional() };

  const participantWords = passedOn.extend({
    ...shared,
    sentBy: z.strictObject({ ...participantFields, thread: threadID.exactOptional() }),
    text: field.modelText().nullable(),
  });

  const threadWords = passedOn.extend({
    ...shared,
    sentBy: z.strictObject({ thread: threadID }),
    text: field.modelText().nullable(),
  });

  const outsideWords = passedOn.extend({
    ...shared,
    sentBy: fromFeature,
  });

  const failedTurn = z.strictObject({
    kind: z.literal('failed-turn'),
    threadID,
    turnID: z.string(),
    ...participantFields,
    atMs: field.time(),
    failure: field.outsideText(),
    isCut: z.boolean(),
  });

  const ordinaryEntry = z.union([
    said.extend(shared),
    participantWords,
    threadWords,
    outsideWords,
    failedTurn,
  ]);

  const { threadID: originalThreadID, ...fields } = input.shape;

  return {
    input: z.strictObject({
      threadID: threadID.exactOptional().describe(originalThreadID.description ?? ''),
      [lookup.participant.field]: participantID
        .exactOptional()
        .describe(lookup.participant.filterDescription),
      ...fields,
      messageID: messageID.exactOptional().describe(input.shape.messageID.description ?? ''),
    }),
    output: output
      .extend({
        entries: z.array(ordinaryEntry),
      })
      .meta({ showsModelText: true }),
  };
}

// A cursor from another kind of read would start the page at a place that means nothing here.
function findInputIssue(request: ReadRecordInput, participantField: string | undefined) {
  if (request.query !== undefined && request.about !== undefined) {
    return invalid(['about'], 'pass query or about, not both');
  }

  const isSearch = request.query !== undefined || request.about !== undefined;

  if (request.newestFirst !== undefined && isSearch) {
    return invalid(
      ['newestFirst'],
      'a search by query reads newest first, and one by about best first',
    );
  }

  const others = Object.keys(request).filter((key) => key !== 'messageID' && key !== 'after');

  if (request.messageID !== undefined && others.length > 0) {
    return invalid(['messageID'], 'pass messageID alone, or with after to read its next page');
  }

  if (
    participantField !== undefined &&
    request[participantField] !== undefined &&
    request.threadID === undefined &&
    !isSearch
  ) {
    return invalid([participantField], `pass query, about or threadID with ${participantField}`);
  }

  const cursor = pickRecordCursor(request.after);

  return cursor.kind === 'none' || cursor.kind === pickCursorKind(request, isSearch)
    ? undefined
    : invalid(
        ['after'],
        'after comes from another kind of read, so start this read again without it',
      );
}

function pickCursorKind(request: ReadRecordInput, isSearch: boolean): RecordCursor['kind'] {
  if (request.messageID !== undefined) {
    return 'message';
  }

  return isSearch ? 'found' : 'page';
}

async function readCoveredIDs(
  tx: ReadTx<ThreadsScope>,
  filter: RecordFilter,
): Promise<ReadonlySet<string>> {
  const rows = await buildRecordSelect(tx, filter).select('message_id').execute();

  return new Set(rows.map((row) => row.message_id));
}
