import type { ModelThreads, ModelTurnEnd } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx, WiredRead, WriteTx } from '@heynixie/kernel';
import type { SearchQueries } from '@heynixie/search';
import type { SendingAction } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { writeCutIn } from '../chat/operations/write-cut-in.ts';
import type { ChatKit, ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { buildModelOperations } from './build-model-operations.ts';
import { buildThreadOperations } from './build-thread-operations.ts';
import { pickPostWords } from './pick-post-words.ts';
import { readAuthor } from './read-author.ts';
import { readCanonical } from './read-canonical.ts';
import { readForgetTarget } from './read-forget-target.ts';
import { readHistory } from './read-history.ts';
import { readInboxMessageSeq } from './read-inbox-message-seq.ts';
import { readParticipants } from './read-participants.ts';
import { readParticipation } from './read-participation.ts';
import { readReceipt } from './read-receipt.ts';
import { readRecordPlaces } from './read-record-places.ts';
import { showHistoryMessage } from './show-history-message.ts';
import type { OrdinaryAuthor, OrdinaryOptions, OrdinaryWords, RecordPlaceQuery } from './types.ts';
import { writeMessage } from './write-message.ts';
import { writeThreadOpened } from './write-thread-opened.ts';

interface Opening {
  readonly key: string;
  readonly words: OrdinaryWords;
  readonly author: OrdinaryAuthor;
  readonly sourceInboxID?: string | undefined;
  readonly originThreadID: string | null;
  readonly agentID?: string | undefined;
  readonly model?: string | undefined;
  readonly action?: ActionOrigin & SendingAction;
  readonly scheduleID?: string;
}

interface Posting {
  readonly threadID: string;
  readonly message: string;
  readonly replyTo?: string | undefined;
  readonly files?: string[] | undefined;
  readonly membershipVersion?: number | undefined;
  readonly pasted?: OrdinaryWords['pasted'];
  readonly zone?: string | undefined;
  readonly writtenAtMs?: number | undefined;
}

interface Dependencies {
  readonly kit: ChatKit;
  readonly chat: ModelThreads;
  readonly options: OrdinaryOptions;
  readonly conversation: CreateConversationOptions;
  readonly search: SearchQueries;
  readonly readIsOpen: (wired: WiredRead) => Promise<boolean>;
  readonly deliver: NonNullable<OrdinaryOptions['deliver']>;
}

interface AgentDestination {
  readonly threadID: string;
  readonly agentID: string;
}

interface InboxMessageQuery {
  readonly messageID: string;
  readonly inboxID: string;
}

interface ThreadMessageQuery {
  readonly threadID: string;
  readonly messageID: string;
}

interface ScheduledOpening {
  readonly key: string;
  readonly author: OrdinaryAuthor;
  readonly originThreadID: string | null;
  readonly scheduleID: string;
  readonly agentID: string;
  readonly message: string;
}

interface DueNote extends AgentDestination {
  readonly key: string;
  readonly inboxID: string;
  readonly reminderID: string;
  readonly dueAtMs: number;
  readonly text: string;
}

interface Reply {
  readonly inboxID: string;
  readonly key: string;
  readonly text: string;
  readonly sourceMessageID: string;
  readonly model: string;
}

export function createOrdinaryThreads(deps: Dependencies) {
  const kit = deps.kit;
  const chat = deps.chat;
  const options = deps.options;
  const conversation = deps.conversation;
  const deliver = deps.deliver;

  const writeOpening = async (tx: WriteTx<ChatScope>, input: Opening) => {
    const repeat = await readReceipt(tx, input.key);

    if (repeat !== null) {
      return done(repeat);
    }

    const agentID =
      input.agentID ?? (input.author.kind === 'agent' ? input.author.agentID : undefined);

    const agent = await options.resolveAgent(
      tx.wired,
      {
        ...(agentID === undefined ? {} : { agentID }),
        ...(input.model === undefined ? {} : { model: input.model }),
      },
      input.action,
    );

    if (agent === null) {
      return refuse({ kind: 'unknown-agent' } as const);
    }

    const membership = await writeThreadOpened(
      tx,
      { agent, model: input.model ?? null },
      chat.open,
    );

    const written = await writeMessage(
      tx,
      {
        threadID: membership.threadID,
        key: input.key,
        author: input.author,
        words: input.words,
        recipients: [membership],
        ...(input.sourceInboxID === undefined ? {} : { sourceInboxID: input.sourceInboxID }),
        originThreadID: input.originThreadID,
        ...(input.action === undefined ? {} : { action: input.action }),
        ...(input.scheduleID === undefined ? {} : { scheduleID: input.scheduleID }),
        isOpening: true,
      },
      deliver,
    );

    if (written.kind !== 'accepted') {
      invariant(input.action !== undefined, 'a due opening cannot be refused after writing');

      return refuse(written);
    }

    return done(written.receipt);
  };

  const writePost = async (
    tx: WriteTx<ChatScope>,
    action: ActionOrigin & { readonly id: string },
    input: Posting,
    requiresUser = false,
  ) => {
    const key = `action/${action.id}`;

    const repeat = await readReceipt(tx, key);

    if (repeat !== null) {
      return done(repeat);
    }

    const source = await readAuthor(tx, action, options);

    if (source === null || (requiresUser && source.author.kind !== 'user')) {
      return refuse({ kind: 'unknown-author' } as const);
    }

    const thread = await tx.db
      .selectFrom('conversation_threads')
      .select('membership_version')
      .where('thread_id', '=', input.threadID)
      .executeTakeFirst();

    if (thread === undefined) {
      return refuse({ kind: 'unknown-thread' } as const);
    }

    if (
      input.membershipVersion !== undefined &&
      input.membershipVersion !== thread.membership_version
    ) {
      return refuse({
        kind: 'membership-changed',
        membershipVersion: thread.membership_version,
      } as const);
    }

    if (input.replyTo !== undefined) {
      const target = await readHistoryPage(tx, {
        threadID: input.threadID,
        messageID: input.replyTo,
      });

      if (target.length === 0) {
        return refuse({ kind: 'unknown-reply' } as const);
      }
    }

    const participants = await readParticipants(tx, input.threadID);

    const recipients = participants.filter(
      (recipient) => recipient.inboxID !== source.sourceInboxID,
    );

    const session =
      source.author.kind === 'user'
        ? await conversation.readDeviceName?.(tx.wired, action.cause)
        : null;

    const written = await writeMessage(
      tx,
      {
        key,
        threadID: input.threadID,
        author: source.author,
        action,
        words: pickPostWords(input, session),
        recipients,
        ...(source.sourceInboxID === undefined ? {} : { sourceInboxID: source.sourceInboxID }),
        originThreadID: source.originThreadID === input.threadID ? null : source.originThreadID,
        ...(input.replyTo === undefined ? {} : { replyTo: input.replyTo }),
      },
      deliver,
    );

    if (written.kind !== 'accepted') {
      return refuse(written);
    }

    for (const inboxID of written.wokenInboxIDs) {
      await writeCutIn(
        tx.wired,
        { interrupt: (wired) => chat.interrupt(wired, inboxID) },
        conversation,
        inboxID,
      );
    }

    return done(written.receipt);
  };

  const readHistoryPage = (
    tx: Parameters<typeof readHistory>[0],
    input: Parameters<typeof readHistory>[1],
  ) =>
    readHistory(tx, input, {
      readRecord: (id, query) => chat.readRecord(tx.wired, id, query),
      wordForUser: conversation.wordForUser,
    });

  return {
    recordLookup: {
      search: deps.search,
      threadType: 'conversation.thread',
      messageType: 'conversation.message',
      readThread: kit.readPort(async (tx: ReadTx<ChatScope>, inboxID: string) => {
        const participant = await readParticipation(tx, inboxID);

        return participant?.threadID ?? null;
      }),
      readPlaces: kit.readPort((tx: ReadTx<ChatScope>, input: RecordPlaceQuery) =>
        readRecordPlaces(tx, input, options.scrubText),
      ),
      readTexts: kit.readPort(async (tx: ReadTx<ChatScope>, messageIDs: readonly string[]) => {
        const rows =
          messageIDs.length === 0
            ? []
            : await tx.db
                .selectFrom('conversation_messages')
                .selectAll()
                .where('message_id', 'in', messageIDs)
                .where('is_user_only', '=', 0)
                .execute();

        const messages = await readCanonical(tx, rows);

        return new Map(
          messages.map((message) => {
            const shown = showHistoryMessage(message, options.scrubText);

            return [
              message.messageID,
              shown.text === null
                ? null
                : {
                    text: shown.text,
                    ...(shown.fileIDs === undefined ? {} : { fileIDs: shown.fileIDs }),
                    ...(shown.pasted === undefined ? {} : { pasted: shown.pasted }),
                  },
            ];
          }),
        );
      }),
    } as const,
    readInboxMessageSeq: kit.readPort((tx, inboxID: string, messageID: string) =>
      readInboxMessageSeq(tx, { inboxID, messageID }, chat.readRecord),
    ),
    operations: {
      ...buildThreadOperations(kit, {
        options,
        readDeviceName: conversation.readDeviceName,
        writeOpening,
        writePost,
        readHistory: readHistoryPage,
      }),
      ...buildModelOperations(kit, options),
    },
    openOriginal: kit.port(async (tx) => {
      const present = await readParticipation(tx, CONVERSATION_THREAD_ID);

      if (present !== null) {
        return;
      }

      const originalAgentID =
        typeof options.originalAgentID === 'string'
          ? options.originalAgentID
          : await options.originalAgentID(tx.wired);

      if (originalAgentID === null) {
        if (!(await deps.readIsOpen(tx.wired))) {
          await chat.open(tx.wired, { id: CONVERSATION_THREAD_ID, cause: [] });
        }

        return;
      }

      await writeThreadOpened(
        tx,
        {
          agent: { agentID: originalAgentID },
          model: null,
          originalID: CONVERSATION_THREAD_ID,
        },
        async (wired, next) => {
          // Installed conversations keep their runner inbox and all its earlier records.
          if (!(await deps.readIsOpen(wired))) {
            await chat.open(wired, next);
          }
        },
      );
    }),
    resolveParticipant: kit.readPort(async (tx: ReadTx<ChatScope>, input: AgentDestination) => {
      const participants = await readParticipants(tx, input.threadID);

      const participant = participants.find((one) => one.agentID === input.agentID);

      return participant !== undefined &&
        (await options.resolveAgent(tx.wired, { agentID: input.agentID })) !== null
        ? participant
        : null;
    }),
    readAuthor: kit.readPort((tx: ReadTx<ChatScope>, action: ActionOrigin) =>
      readAuthor(tx, action, options),
    ),
    readParticipation: kit.readPort(
      (tx: ReadTx<ChatScope>, inboxID: string, mode?: 'current' | 'historical') =>
        readParticipation(tx, inboxID, mode),
    ),
    readMessage: kit.readPort(async (tx: ReadTx<ChatScope>, input: InboxMessageQuery) => {
      const participant = await readParticipation(tx, input.inboxID);

      if (participant === null) {
        return null;
      }

      const row = await tx.db
        .selectFrom('conversation_messages')
        .selectAll()
        .where('message_id', '=', input.messageID)
        .executeTakeFirst();

      const rows = row === undefined ? [] : [row];

      const [message] = await readCanonical(tx, rows);

      return message?.recipientMembershipIDs.includes(participant.membershipID) === true
        ? message
        : null;
    }),
    readForgetTarget: kit.readPort((tx, messageID: string) =>
      readForgetTarget(tx, messageID, chat.readRecord, options.scrubText),
    ),
    forgetMessage: kit.port(async (tx, input: ThreadMessageQuery) => {
      const row = await tx.db
        .selectFrom('conversation_messages')
        .selectAll()
        .where('thread_id', '=', input.threadID)
        .where('message_id', '=', input.messageID)
        .executeTakeFirst();

      if (row === undefined) {
        return { kind: 'not-found' } as const;
      }

      const source = await tx.readPayload(row.event_id);

      if (source.kind === 'erased') {
        return { kind: 'already-forgotten' } as const;
      }

      if (row.source_message_id !== null) {
        const participants = await tx.db
          .selectFrom('conversation_participants')
          .select('inbox_id')
          .where('thread_id', '=', input.threadID)
          .execute();

        for (const participant of participants) {
          const forgotten = await chat.forgetMessage(
            tx.wired,
            participant.inbox_id,
            row.source_message_id,
          );

          if (forgotten.kind !== 'not-found') {
            break;
          }
        }
      }

      await tx.forget({ type: 'conversation.message', id: input.messageID });

      return { kind: 'forgotten' } as const;
    }),
    writeScheduledOpening: kit.port((tx, input: ScheduledOpening) =>
      writeOpening(tx, {
        ...input,
        key: `schedule/${input.key}`,
        words: { text: input.message },
      }),
    ),
    writeDueNote: kit.port(async (tx, input: DueNote) => {
      const key = `reminder/${input.key}`;

      const repeat = await readReceipt(tx, key);

      if (repeat !== null) {
        return repeat;
      }

      const recipient = await readParticipation(tx, input.inboxID);

      invariant(
        recipient?.threadID === input.threadID && recipient.agentID === input.agentID,
        'a due note requires its resolved membership in the same transaction',
      );

      const written = await writeMessage(
        tx,
        {
          key,
          threadID: input.threadID,
          author: { kind: 'reminder', reminderID: input.reminderID },
          words: { text: input.text },
          recipients: [recipient],
          dueAtMs: input.dueAtMs,
        },
        deliver,
      );

      invariant(written.kind === 'accepted', 'a reminder without files cannot be refused');

      return written.receipt;
    }),
    writeFailure: async (tx: WriteTx<ChatScope>, end: ModelTurnEnd) => {
      const source = await readParticipation(tx, end.threadID);

      if (source === null || end.failure === null) {
        return;
      }

      const key = `failure/${end.threadID}/${end.turnID}`;

      if ((await readReceipt(tx, key)) !== null) {
        return;
      }

      await writeMessage(
        tx,
        {
          threadID: source.threadID,
          key,
          author: { kind: 'agent', agentID: source.agentID },
          words: { text: end.failure.text },
          recipients: [],
          turnID: end.turnID,
        },
        deliver,
      );
    },
    writeReply: kit.port(async (tx, reply: Reply) => {
      const source = await readParticipation(tx, reply.inboxID);

      if (source === null) {
        return null;
      }

      const key = `reply/${reply.inboxID}/${reply.key}`;

      const repeat = await readReceipt(tx, key);

      if (repeat !== null) {
        return repeat;
      }

      const participants = await readParticipants(tx, source.threadID);

      const recipients = participants.filter((recipient) => recipient.inboxID !== source.inboxID);

      const written = await writeMessage(
        tx,
        {
          threadID: source.threadID,
          key,
          author: { kind: 'agent', agentID: source.agentID },
          words: { text: reply.text },
          recipients,
          sourceInboxID: source.inboxID,
          sourceMessageID: reply.sourceMessageID,
          replyAuthor: {
            name: await options.readAgentName(tx.wired, source.agentID),
            model: reply.model,
          },
        },
        deliver,
      );

      invariant(written.kind === 'accepted', 'a reply without files cannot be refused');

      for (const inboxID of written.wokenInboxIDs) {
        await writeCutIn(
          tx.wired,
          { interrupt: (wired) => chat.interrupt(wired, inboxID) },
          conversation,
          inboxID,
        );
      }

      return written.receipt;
    }),
    writePost,
    readRecentChat: kit.readPort(async (tx, limit: number) => {
      const messages = await readHistoryPage(tx, {
        threadID: CONVERSATION_THREAD_ID,
        isNewest: true,
        isChatOnly: true,
        limit,
      });

      return messages.flatMap<{ readonly who: 'user' | 'assistant'; readonly text: string }>(
        (message) =>
          message.words === null ||
          (message.author.kind !== 'user' && message.author.kind !== 'agent')
            ? []
            : [
                {
                  who: message.author.kind === 'user' ? 'user' : 'assistant',
                  text: message.words.text,
                },
              ],
      );
    }),
    readHistory: readHistoryPage,
  };
}
