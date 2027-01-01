import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ApplyTx, NoIntent, ReadTx, WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { postInput } from '../chat/schema/post-input.ts';
import type { ChatKit, ChatScope } from '../chat/types.ts';
import { ORDINARY_KINDS } from './ordinary-projection.ts';
import { pickPostWords } from './pick-post-words.ts';
import { readActiveParticipants } from './read-active-participants.ts';
import { readAuthor } from './read-author.ts';
import type { HistoryQuery } from './read-history.ts';
import { HISTORY_LIMIT } from './read-history.ts';
import { readParticipants } from './read-participants.ts';
import { readParticipation } from './read-participation.ts';
import { readReceipt } from './read-receipt.ts';
import { readThreadList } from './read-thread-list.ts';
import { readThreadSummary } from './read-thread-summary.ts';
import { schemas } from './schemas.ts';
import { showHistoryMessage } from './show-history-message.ts';
import type {
  OrdinaryAuthor,
  OrdinaryMessage,
  OrdinaryOptions,
  OrdinaryReceipt,
  OrdinaryWords,
} from './types.ts';

const createFields = schemas.messageInput.extend({
  agentID: z
    .string()
    .min(1)
    .optional()
    .describe('The agent to take part. Leave it out to use your agent or the default.'),
  model: z.string().min(1).optional().describe('The model for that agent in this thread.'),
});

const createInput = createFields.refine(hasMessage, {
  path: ['message'],
  error: 'write a message or attach a file',
});

const composedMetadata = {
  pasted: postInput.shape.pasted,
  zone: postInput.shape.zone,
  writtenAtMs: postInput.shape.writtenAtMs,
};

const clientCreate = createFields
  .extend(composedMetadata)
  .refine(hasMessage, { path: ['message'], error: 'write a message or attach a file' });

const sendFields = schemas.messageInput.extend({
  threadID: schemas.threadIDInput,
  replyTo: z
    .union([field.id('conversation.message'), field.id('threads.message')])
    .optional()
    .describe('The ID of a message in this thread to reply to.'),
});

const sendInput = sendFields.refine(hasMessage, {
  path: ['message'],
  error: 'write a message or attach a file',
});

const clientSend = sendFields
  .extend({
    membershipVersion: z.int().positive(),
    ...composedMetadata,
  })
  .refine(hasMessage, { path: ['message'], error: 'write a message or attach a file' });

const pageCursor = schemas.cursorInput.refine(
  (value) =>
    value === undefined || (/^[1-9][0-9]*$/u.test(value) && Number.isSafeInteger(Number(value))),
  { error: 'use the cursor returned with the previous page' },
);

const historyInput = z
  .object({
    threadID: schemas.threadIDInput,
    messageID: z
      .union([field.id('conversation.message'), field.id('threads.message')])
      .optional()
      .describe('Read just this message.'),
    cursor: pageCursor,
  })
  .refine((input) => input.messageID === undefined || input.cursor === undefined, {
    error: 'use a message ID or a page cursor',
  });

const clientRead = z.object({
  threadID: schemas.threadIDInput,
  beforeMessageID: z.string().min(1).optional(),
});

const listingSummary = schemas.summarySchema.extend({ messageID: z.string().nullable() });

const listingOutput = z.object({
  items: z.array(listingSummary),
  next: z.string().nullable(),
});

const historyOutput = z.object({
  thread: schemas.summarySchema,
  messages: z.array(schemas.historyMessage),
  next: z.string().nullable(),
});

const clientHistoryOutput = historyOutput.extend({
  departedParticipants: z.array(schemas.participantSchema).optional(),
});

const unknownThread = z.object({ kind: z.literal('unknown-thread') });

const heartbeatInput = z.object({
  threadID: schemas.threadIDInput,
  minutes: z
    .int()
    .positive()
    .nullable()
    .describe(
      'How many minutes an agent sits idle before its heartbeat, such as 15. Give null to turn the heartbeat off.',
    ),
});

type Refusal = z.infer<typeof schemas.writeRefusal>;

type Writing = Promise<
  | { readonly kind: 'done'; readonly value: OrdinaryReceipt }
  | { readonly kind: 'refused'; readonly refusal: Refusal }
>;

interface OpeningInput {
  readonly key: string;
  readonly words: OrdinaryWords;
  readonly author: OrdinaryAuthor;
  readonly sourceInboxID?: string | undefined;
  readonly originThreadID: string | null;
  readonly agentID?: string | undefined;
  readonly model?: string | undefined;
  readonly action: ActionOrigin & { readonly id: string };
}

interface Dependencies {
  readonly options: OrdinaryOptions;
  readonly readDeviceName?:
    | ((wired: ReadTx<ChatScope>['wired'], cause: ActionOrigin['cause']) => Promise<string | null>)
    | undefined;
  readonly writeOpening: (tx: WriteTx<ChatScope>, input: OpeningInput) => Writing;
  readonly writePost: (
    tx: WriteTx<ChatScope>,
    action: ActionOrigin & { readonly id: string },
    input: z.input<typeof sendInput> | z.input<typeof clientSend>,
    requiresUser?: boolean,
  ) => Writing;
  readonly readHistory: (tx: ReadTx<ChatScope>, query: HistoryQuery) => Promise<OrdinaryMessage[]>;
  readonly reschedule: (wired: WriteTx<ChatScope>['wired'], inboxID: string) => Promise<void>;
}

export function buildThreadOperations(kit: ChatKit, deps: Dependencies) {
  const agentType = deps.options.agentSubjectType;

  const chooseAgent =
    agentType === undefined
      ? createFields.shape.agentID
      : field
          .id(agentType)
          .optional()
          .describe('The agent to take part. Leave it out to use your agent or the default.');

  return {
    'conversation.create': kit.operation({
      toolName: 'threads_create',
      description:
        'Opens a thread with a first message. The receipt shows whether anyone was woken.',
      input: createInput.safeExtend({ agentID: chooseAgent }),
      output: schemas.receiptSchema,
      refusal: schemas.writeRefusal,
      describeRefusal,
      impact: writeImpact,
      describe: (input) => describePost('Open a thread', input),
      apply: (tx, input) => writeCreation(tx, input, deps, false),
    }),
    'conversation.create-thread': kit.operation({
      description: 'Opens a thread with a message from the composer.',
      input: clientCreate,
      output: schemas.receiptSchema,
      refusal: schemas.writeRefusal,
      describeRefusal,
      impact: writeImpact,
      describe: (input) => describePost('Open a thread', input),
      apply: (tx, input) => writeCreation(tx, input, deps, true),
    }),
    'conversation.rename-thread': kit.operation({
      description: 'Sets a thread title or restores its automatic title.',
      input: z.strictObject({
        threadID: schemas.threadIDInput,
        title: schemas.threadTitle
          .nullable()
          .describe('One line up to 120 characters, or null to restore the automatic title.'),
      }),
      output: z.null(),
      refusal: unknownThread,
      describeRefusal: () => 'Choose an existing thread.',
      impact: (input) => ({ ...postImpact(input), undoable: true }),
      describe: (input) => ({
        sentence: input.title === null ? 'Restore a thread’s automatic title' : 'Rename a thread',
        fields: [],
      }),
      apply: async (tx, input) => {
        if (tx.action.actor.id !== deps.options.userID) {
          return refuse({ kind: 'unknown-thread' } as const);
        }

        const row = await tx.db
          .selectFrom('conversation_threads')
          .select('title_event_id')
          .where('thread_id', '=', input.threadID)
          .executeTakeFirst();

        if (row === undefined) {
          return refuse({ kind: 'unknown-thread' } as const);
        }

        if (input.title !== null || row.title_event_id !== null) {
          await tx.append({
            kind: ORDINARY_KINDS.renamed,
            subject: { type: 'conversation.thread', id: input.threadID },
            clear: { reset: input.title === null },
            payload: { title: input.title },
          });
        }

        return done(null);
      },
    }),
    'conversation.post-thread': kit.operation({
      toolName: 'threads_send',
      description: 'Posts a message to a thread. The receipt shows whether anyone was woken.',
      input: sendInput,
      output: schemas.receiptSchema,
      refusal: schemas.writeRefusal,
      describeRefusal,
      impact: postImpact,
      describe: (input) => describePost('Post to a thread', input),
      apply: (tx, input) => deps.writePost(tx, tx.action, input),
    }),
    'conversation.send': kit.operation({
      description: 'Posts a message to a thread at the membership version shown in the composer.',
      input: clientSend,
      output: schemas.receiptSchema,
      refusal: schemas.writeRefusal,
      describeRefusal,
      impact: postImpact,
      describe: (input) => describePost('Post to a thread', input),
      apply: (tx, input) => deps.writePost(tx, tx.action, input, true),
    }),
    'conversation.set-heartbeat': kit.operation({
      toolName: 'threads_set_heartbeat',
      description: [
        'Sets or turns off the heartbeat of a thread: a turn of its own that each agent there gets once it has been idle for that long, and again after each further wait.',
        'Use it when {{ owner.name }} wants a thread looked at or worked on from time to time, or wants that to stop.',
        'To act at a set time or on a schedule, set a trigger instead.',
        'threads_list shows the heartbeat each thread has. An agent that has had no turn in the thread gets none until it has one.',
      ].join(' '),
      input: heartbeatInput,
      output: z.null(),
      refusal: unknownThread,
      describeRefusal: () => 'Choose an existing thread.',
      impact: (input) => ({ ...postImpact(input), undoable: true }),
      describe: (input) => ({
        sentence: 'Set the heartbeat of a thread',
        fields: [
          {
            label: 'Minutes',
            value: input.minutes === null ? 'Off' : String(input.minutes),
          },
        ],
      }),
      apply: async (tx, input) => {
        const thread = await tx.db
          .selectFrom('conversation_threads')
          .select('heartbeat_minutes')
          .where('thread_id', '=', input.threadID)
          .executeTakeFirst();

        if (thread === undefined) {
          return refuse({ kind: 'unknown-thread' } as const);
        }

        if (thread.heartbeat_minutes === input.minutes) {
          return done(null);
        }

        await tx.append({
          kind: ORDINARY_KINDS.heartbeatChanged,
          subject: { type: 'conversation.thread', id: input.threadID },
          clear: { minutes: input.minutes },
        });

        const participants = await readActiveParticipants(
          tx,
          input.threadID,
          deps.options.readAgentName,
        );

        for (const participant of participants) {
          await deps.reschedule(tx.wired, participant.inboxID);
        }

        return done(null);
      },
    }),
    'conversation.list': kit.operation({
      toolName: 'threads_list',
      description: 'Lists threads by their latest change with the agents in each.',
      input: z.object({ cursor: pageCursor }),
      output: listingOutput,
      impact: readImpact,
      describe: () => ({ sentence: 'List threads', fields: [] }),
      apply: async (tx, input) => {
        const page = await readThreadList(tx, input, deps.options, deps.readHistory);

        return done(page);
      },
    }),
    'conversation.find': kit.operation({
      toolName: 'threads_find',
      description: 'Finds threads by subject with the agents in each.',
      input: z.object({
        cursor: pageCursor,
        query: z.string().optional().describe('Words in the subject.'),
      }),
      output: listingOutput,
      impact: readImpact,
      describe: () => ({ sentence: 'Find threads', fields: [] }),
      apply: async (tx, input) => {
        const page = await readThreadList(tx, input, deps.options, deps.readHistory);

        return done(page);
      },
    }),
    'conversation.history': kit.operation({
      toolName: 'threads_read',
      description:
        'Reads what was said in a thread in order, with authors, files and failed turns.',
      input: historyInput,
      output: schemas.modelHistoryPage,
      refusal: unknownThread,
      impact: readImpact,
      describe: () => ({ sentence: 'Read a thread', fields: [] }),
      apply: async (tx, input) => {
        const thread = await tx.db
          .selectFrom('conversation_threads')
          .select('thread_id')
          .where('thread_id', '=', input.threadID)
          .executeTakeFirst();

        if (thread === undefined) {
          return refuse({ kind: 'unknown-thread' } as const);
        }

        const page = await deps.readHistory(tx, {
          threadID: input.threadID,
          messageID: input.messageID,
          afterSeq: input.cursor === undefined ? undefined : Number(input.cursor),
        });

        const shown = page.slice(0, HISTORY_LIMIT);
        const items = shown.map((message) => showHistoryMessage(message, deps.options.scrubText));
        const next = page.length > HISTORY_LIMIT ? String(shown.at(-1)?.seq) : null;

        return done(schemas.modelHistoryPage.parse({ items, next }));
      },
    }),
    'conversation.read-thread': kit.operation({
      description: 'Reads the latest messages or the page before a message, oldest first.',
      input: clientRead,
      output: clientHistoryOutput,
      refusal: unknownThread,
      impact: readImpact,
      describe: () => ({ sentence: 'Read a thread', fields: [] }),
      apply: async (tx, input) => {
        if (tx.action.actor.id !== deps.options.userID) {
          return refuse({ kind: 'unknown-thread' } as const);
        }

        const inbox = await readParticipation(tx, input.threadID, 'historical');

        const threadID = inbox?.threadID ?? input.threadID;

        const thread = await readSummary(tx, threadID, deps.options);

        if (thread === null) {
          return refuse({ kind: 'unknown-thread' } as const);
        }

        const earlier =
          input.beforeMessageID === undefined
            ? []
            : await deps.readHistory(tx, {
                threadID,
                messageID: input.beforeMessageID,
                includesUserOnly: true,
              });

        const before = earlier[0]?.seq;

        const page =
          before === undefined && input.beforeMessageID !== undefined
            ? []
            : await deps.readHistory(tx, {
                threadID,
                beforeSeq: before,
                isNewest: true,
                includesUserOnly: true,
              });

        const shown = page.slice(-HISTORY_LIMIT);

        const departedParticipants = await readParticipants(tx, threadID, 'departed');

        return done({
          thread,
          messages: shown.map((message) => showHistoryMessage(message, deps.options.scrubText)),
          next: page.length > HISTORY_LIMIT ? (shown[0]?.messageID ?? null) : null,
          ...(departedParticipants.length === 0 ? {} : { departedParticipants }),
        });
      },
    }),
  };
}

function hasMessage(input: z.infer<typeof schemas.messageInput>): boolean {
  return input.message.trim() !== '' || (input.files?.length ?? 0) > 0;
}

function describeRefusal(refusal: Refusal): string {
  return match(refusal)
    .with({ kind: 'unknown-agent' }, () => 'Choose an available agent and a model it can use.')
    .with({ kind: 'unknown-author' }, () => 'Post from an active agent or a signed-in session.')
    .with({ kind: 'unknown-thread' }, () => 'Choose an existing thread.')
    .with({ kind: 'unknown-reply' }, () => 'Choose a message in this thread to reply to.')
    .with(
      { kind: 'membership-changed' },
      () => 'Reload the participants and send the same draft again.',
    )
    .with({ kind: 'no-file' }, () => 'Attach a file you can open or send the message without it.')
    .with({ kind: 'too-many-files' }, () => 'Remove some attachments and send the message again.')
    .exhaustive();
}

function writeImpact() {
  return {
    changesData: true,
    undoable: false,
    destinations: [],
    widensAccess: false,
  };
}

function describePost(sentence: string, input: z.infer<typeof schemas.messageInput>) {
  return {
    sentence,
    fields: [
      { label: 'Message', value: input.message },
      ...(input.files ?? []).map((id) => ({
        label: 'File',
        file: { type: FILE_SUBJECT_TYPE, id },
      })),
    ],
    approveLabel: 'Post',
  };
}

async function writeCreation(
  tx: ApplyTx<ChatScope, NoIntent>,
  input: z.infer<typeof clientCreate>,
  deps: Dependencies,
  requiresUser: boolean,
): Writing {
  const action = tx.action;
  const key = `action/${action.id}`;

  const repeat = await readReceipt(tx, key);

  if (repeat !== null) {
    return done(repeat);
  }

  const source = await readAuthor(tx, action, deps.options);

  if (source === null || (requiresUser && source.author.kind !== 'user')) {
    return refuse({ kind: 'unknown-author' } as const);
  }

  const session =
    source.author.kind === 'user' ? await deps.readDeviceName?.(tx.wired, action.cause) : null;

  return deps.writeOpening(tx, {
    key,
    ...source,
    words: pickPostWords(input, session),
    agentID: input.agentID,
    model: input.model,
    action,
  });
}

interface ThreadTarget {
  readonly threadID: string;
}

function postImpact(input: ThreadTarget) {
  return {
    ...writeImpact(),
    uses: [{ type: 'conversation.thread', id: input.threadID } as const],
  };
}

function readImpact() {
  return {
    changesData: false,
    undoable: true,
    destinations: [],
    widensAccess: false,
  };
}

async function readSummary(tx: ReadTx<ChatScope>, threadID: string, options: OrdinaryOptions) {
  const row = await tx.db
    .selectFrom('conversation_threads')
    .selectAll()
    .where('thread_id', '=', threadID)
    .executeTakeFirst();

  return row === undefined ? null : readThreadSummary(tx, row, options);
}
