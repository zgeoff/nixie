import { agent } from '@heynixie/agent';
import type { ModelThreads, ModelTurnEnd } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, SubjectRef, WiredRead, WiredTx, WriteTx } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { RecordQuery, RecordedMessage, StoppedWait, Wait } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import type { DueTime } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { BLIND_OWNER_NAME, INBOX_PREFIX } from '../thread/constants.ts';
import { makeCompactionReader } from '../thread/make-compaction-reader.ts';
import { makeSystemReader } from '../thread/make-system-reader.ts';
import { buildChangeModel } from '../thread/operations/build-change-model.ts';
import { buildThreadCreate } from '../thread/operations/build-thread-create.ts';
import { buildThreadFind } from '../thread/operations/build-thread-find.ts';
import { buildThreadHistory } from '../thread/operations/build-thread-history.ts';
import { buildThreadSend } from '../thread/operations/build-thread-send.ts';
import { buildThreadStopCheck } from '../thread/operations/build-thread-stop-check.ts';
import { readConversationInbox } from '../thread/read-conversation-inbox.ts';
import { readIsRecordReadable } from '../thread/read-is-record-readable.ts';
import { readInboxRow } from '../thread/state/read-inbox-row.ts';
import { THREAD_PROJECTION } from '../thread/thread-projection.ts';
import type { ConversationCaller, ThreadParts } from '../thread/types.ts';
import { writeOriginalMember } from '../thread/write-original-member.ts';
import { writeRepliesPublished } from '../thread/write-replies-published.ts';
import { writeReplyNoted } from '../thread/write-reply-noted.ts';
import { writeTurnEnded } from '../thread/write-turn-ended.ts';
import { CHAT_MESSAGE_TYPES } from './chat-message-types.ts';
import { QUIET_KINDS, WINDOW_SUBJECT_TYPE } from './constants.ts';
import { buildChatForget } from './operations/build-chat-forget.ts';
import { buildChatPost } from './operations/build-chat-post.ts';
import { buildChatRead } from './operations/build-chat-read.ts';
import { buildChatRetry } from './operations/build-chat-retry.ts';
import { buildChatStartFresh } from './operations/build-chat-start-fresh.ts';
import { buildChatStop } from './operations/build-chat-stop.ts';
import type { ChatThread } from './operations/types.ts';
import { CHAT_MIGRATIONS } from './quiet/chat-migrations.ts';
import { parseDuePayload } from './quiet/parse-due-payload.ts';
import { pickNextQuiet } from './quiet/pick-next-quiet.ts';
import { quietMatch } from './quiet/quiet-match.ts';
import type { QuietMatch } from './quiet/quiet-match.ts';
import { QUIET_PROJECTION } from './quiet/quiet-projection.ts';
import { readQuietRow } from './quiet/read-quiet-row.ts';
import { makePolicyGuard } from './stop/make-policy-guard.ts';
import { STOPPED_PROJECTION } from './stop/stopped-projection.ts';
import type { ChatScope, ChatTables, CreateConversationOptions } from './types.ts';

const OFFERS = {
  quiet: {
    description:
      'The conversation has been quiet for a while inside part of the day, such as at night. It comes at most once each time the window opens, and passes over a window that never goes quiet.',
    match: quietMatch,
    whileRunning: 'skip',
    message: CHAT_MESSAGE_TYPES.wentQuiet,
  },
} as const;

// How often a wait for a quiet conversation looks at the zone again.
const LOOK_EVERY_MS = 60 * 60_000;

interface QuietWait {
  readonly waitID: string;
  readonly match: QuietMatch;

  // Nothing up to this counts, such as a window that had its firing.
  readonly afterMs: number;
  readonly subjects: readonly SubjectRef[];
}

// How many of the conversation's threads run at once, unless the distribution says.
const DEFAULT_SLOTS = 4;

// One more, for a thread the user writes in, so checks that fill the others never keep them waiting.
const USER_SLOTS = 1;

// The user's conversation with the assistant and the threads it works in. One runner runs them all,
// with a runner thread for the main chat and one for each participant's work in another thread. Each
// keeps the only copy of its messages.
export function createConversation(options: CreateConversationOptions) {
  const renderCompaction = options.renderCompaction;
  const readPersona = options.readPersona;

  const chat = agent.modelThreads.use<ChatScope>({
    slots: options.slots ?? DEFAULT_SLOTS,
    userSlots: USER_SLOTS,
    renderSystem: makeSystemReader(options, (): Pick<ModelThreads, 'readRecord'> => chat),
    ...(readPersona === undefined
      ? {}
      : {
          readPersona: async (tx, threadID) => {
            const inbox = await readOwnInbox(tx, threadID);

            return inbox.isBlind ? '' : readPersona(tx.wired, inbox);
          },
        }),

    // An inbox that can't be read is taken for a blind one.
    readStandInName: async (tx, threadID) => {
      const inbox = await readConversationInbox(tx, options, threadID);

      return inbox === null || inbox.isBlind ? BLIND_OWNER_NAME : null;
    },
    ...(renderCompaction === undefined
      ? {}
      : {
          renderCompaction: makeCompactionReader(options, renderCompaction),
        }),
    ...(options.idleWake === undefined ? {} : { idleWake: options.idleWake }),

    // Work in another thread hears from what it waits for, and a finished check has nothing to do.
    probeIdleWake: (_tx, threadID) => Promise.resolve(threadID === CONVERSATION_THREAD_ID),
    onReplied: async (tx, reply) => {
      await writeReplyNoted(tx, reply);
    },
    onRequestEnded: async (tx, end) => {
      const inbox = await readInboxRow(tx, end.threadID);

      if (inbox !== undefined) {
        await writeRepliesPublished(tx, threadParts, inbox, end.turnID);
      }

      return 'go-on';
    },
    onTurnEnded: async (tx, end) => {
      const failureID = await writeFailure(tx, end);

      await writeTurnEnded(tx, threadParts, end, failureID);
    },
  });

  const kit = defineFeature<ChatTables>()({
    name: 'conversation',
    subjects: {
      window: { shortIDPrefix: 'win', forget: 'plain' },
      stop: { shortIDPrefix: 'cvs', forget: 'never' },
      thread: { shortIDPrefix: 'cvt', forget: 'plain' },
      membership: { shortIDPrefix: 'cvm', forget: 'plain' },
      assignment: { shortIDPrefix: 'cva', forget: 'plain', identifiesWork: true },
    },
    migrations: CHAT_MIGRATIONS,
    uses: {
      chat,
      messages: threads.messages.use(CHAT_MESSAGE_TYPES),
      triggers: threads.triggers.offer<ChatScope, typeof OFFERS>({
        offers: OFFERS,
        onWaitSet: async (tx, wait) => {
          await writeQuietCleared(tx, wait);

          const match = quietMatch.parse(wait.match);

          await writeQuietArmed(tx, {
            waitID: wait.waitID,
            match,
            afterMs: tx.nowMs,
            subjects: wait.subjects,
          });
        },
        readNextAtMs: (tx, wait) => readNextAtMs(tx, wait),
        onWaitStopped: (tx, wait) => writeQuietCleared(tx, wait),
      }),
      due: timers.use<ChatScope>({ onDue: (tx, due) => writeQuietDue(tx, due) }),
    },
  });

  const writeFailure = async (
    tx: WriteTx<ChatScope>,
    end: ModelTurnEnd,
  ): Promise<string | null> => {
    if (end.failure === null) {
      return null;
    }

    const delivered = await kit.uses.messages.deliver(tx.wired, end.threadID, 'failed', {
      key: `failed/${end.turnID}`,
      value: { text: end.failure.text, turnID: end.turnID },

      wake: false,
    });

    return delivered.kind === 'accepted' ? delivered.messageID : null;
  };

  const readOwnInbox = async (tx: ReadTx<ChatScope>, threadID: string) => {
    const inbox = await readConversationInbox(tx, options, threadID);

    invariant(inbox !== null, 'the runner steps only a bound inbox of this feature');

    return inbox;
  };

  const readIsOpen = async (wired: WiredRead) => {
    const thread = await kit.uses.messages.readThread(wired, CONVERSATION_THREAD_ID);

    return thread !== null;
  };

  // The conversation's thread is opened once, by whatever needs it first.
  const open = async (wired: WiredTx): Promise<void> => {
    const isOpen = await readIsOpen(wired);

    if (!isOpen) {
      await chat.open(wired, {
        id: CONVERSATION_THREAD_ID,
        cause: [],
      });
    }
  };

  const readMessages = async (
    wired: WiredRead,
    query: RecordQuery,
  ): Promise<readonly RecordedMessage[]> => {
    const isOpen = await readIsOpen(wired);

    return isOpen ? chat.readRecord(wired, CONVERSATION_THREAD_ID, query) : [];
  };

  const readLastMessageAtMs = async (tx: ReadTx<ChatScope>): Promise<number | null> => {
    const [last] = await readMessages(tx.wired, { isNewest: true, isFromUser: true, limit: 1 });

    return last?.atMs ?? null;
  };

  // Sets one timer for the wait, for the next moment that the conversation may be quiet, or an hour from
  // now when that comes first. The hourly look follows the user into another zone, where the window
  // opens at another time.
  const writeQuietArmed = async (tx: WriteTx<ChatScope>, quiet: QuietWait): Promise<void> => {
    const next = pickNextQuiet(quiet.match, {
      afterMs: Math.max(quiet.afterMs, tx.nowMs),
      lastMessageAtMs: await readLastMessageAtMs(tx),
      zone: await options.readZone(tx.wired),
    });

    const lookAtMs = tx.nowMs + LOOK_EVERY_MS;

    // A timer's key never comes back once it fired.
    const timerKey = `${quiet.waitID}/${tx.newID()}`;

    await kit.uses.due.at(tx.wired, {
      key: timerKey,
      dueAtMs: next === null ? lookAtMs : Math.min(next.atMs, lookAtMs),
      payload: { waitID: quiet.waitID, match: { ...quiet.match } },
      subjects: quiet.subjects,
    });

    await tx.append({
      kind: QUIET_KINDS.armed,
      subject: { type: WINDOW_SUBJECT_TYPE, id: quiet.waitID },
      clear: { timerKey, afterMs: quiet.afterMs },
    });
  };

  // The timer may only look, and the user may have written since it was set, so this counts again.
  const readNextAtMs = async (tx: ReadTx<ChatScope>, wait: Wait): Promise<number | null> => {
    const row = await readQuietRow(tx, wait.waitID);

    if (row === undefined) {
      return null;
    }

    const next = pickNextQuiet(quietMatch.parse(wait.match), {
      afterMs: Math.max(row.after_ms, tx.nowMs),
      lastMessageAtMs: await readLastMessageAtMs(tx),
      zone: await options.readZone(tx.wired),
    });

    return next?.atMs ?? null;
  };

  const writeQuietCleared = async (
    tx: WriteTx<ChatScope>,
    wait: Wait | StoppedWait,
  ): Promise<void> => {
    const row = await readQuietRow(tx, wait.waitID);

    if (row === undefined) {
      return;
    }

    await kit.uses.due.cancel(tx.wired, row.timer_key);

    await tx.append({
      kind: QUIET_KINDS.cleared,
      subject: { type: WINDOW_SUBJECT_TYPE, id: wait.waitID },
    });
  };

  // Fires when the conversation is quiet now, and looks again later when the user wrote since.
  const writeQuietDue = async (tx: WriteTx<ChatScope>, due: DueTime): Promise<void> => {
    const asked = parseDuePayload(due.payload);
    const waitID = asked.waitID;
    const match = asked.match;

    const row = await readQuietRow(tx, waitID);

    if (row === undefined) {
      return;
    }

    const lastMessageAtMs = await readLastMessageAtMs(tx);

    const next = pickNextQuiet(match, {
      afterMs: Math.max(row.after_ms, tx.nowMs),
      lastMessageAtMs,
      zone: await options.readZone(tx.wired),
    });

    const quiet = { waitID, match, subjects: due.subjects };

    if (next === null || next.atMs > tx.nowMs) {
      await writeQuietArmed(tx, { ...quiet, afterMs: row.after_ms });

      return;
    }

    // Set before the firing, whose waiter may stop the wait.
    await writeQuietArmed(tx, { ...quiet, afterMs: next.closesAtMs });

    await kit.uses.triggers.fire(tx.wired, 'quiet', {
      atMs: tx.nowMs,
      isMatch: (_match, candidateID) => candidateID === waitID,
      message: {
        key: `${waitID}/${String(next.closesAtMs)}`,
        value: lastMessageAtMs === null ? {} : { lastMessageAtMs },
      },
    });
  };

  const parts: ChatThread = {
    threadID: CONVERSATION_THREAD_ID,
    open,
    readMessages,
    deliver: kit.uses.messages.deliver,
    startFresh: (wired: WiredTx) => chat.startFresh(wired, CONVERSATION_THREAD_ID),
    interrupt: async (wired, interrupt) => {
      await chat.interrupt(wired, CONVERSATION_THREAD_ID, interrupt);
    },
    forgetMessage: (wired: WiredTx, messageID: string) =>
      chat.forgetMessage(wired, CONVERSATION_THREAD_ID, messageID),
  };

  const threadParts: ThreadParts = {
    options,
    chat,
    messages: kit.uses.messages,
    main: parts,
  };

  const feature = kit.feature({
    about: 'forget for good a message of this conversation, or a tool call of yours.',
    operations: {
      'conversation.post': buildChatPost(kit, parts, options),
      'conversation.read': buildChatRead(kit, threadParts),
      'conversation.forget': buildChatForget(kit, parts, options, threadParts),
      'conversation.retry': buildChatRetry(kit, parts, options),
      'conversation.start-fresh': buildChatStartFresh(kit, parts),
      'conversation.stop': buildChatStop(kit, parts),
      'conversation.create': buildThreadCreate(kit, threadParts),
      'conversation.send': buildThreadSend(kit, threadParts),
      'conversation.history': buildThreadHistory(kit, threadParts),
      'conversation.find': buildThreadFind(kit, threadParts),
      'conversation.stop-check': buildThreadStopCheck(kit, threadParts),
      'conversation.change-model': buildChangeModel(kit, threadParts),
    },
    projections: [
      kit.projection(QUIET_PROJECTION),
      kit.projection(STOPPED_PROJECTION),
      kit.projection(THREAD_PROJECTION),
    ],
  });

  return {
    feature,

    // Goes around the distribution's policy, and refuses each send that the user stopped.
    guardPolicy: makePolicyGuard(kit),

    // Opens the conversation's thread when nothing has yet. An installation does it first, so a
    // feature can send to the conversation before the user writes.
    open: kit.port(async (tx) => {
      await open(tx.wired);
      await writeOriginalMember(tx, options);
    }),

    // Whether a runner thread is one of the conversation's.
    isInboxID: (threadID: string) =>
      threadID === CONVERSATION_THREAD_ID || threadID.startsWith(INBOX_PREFIX),

    // What one of its runner threads is for, for the distribution's actor, model and context wiring.
    readInbox: kit.readPort((tx, inboxID: string) => readConversationInbox(tx, options, inboxID)),

    // Whether a caller may read the runner record of one of its threads.
    canReadRecord: kit.readPort((tx, caller: ConversationCaller, inboxID: string) =>
      readIsRecordReadable(tx, options, caller, inboxID),
    ),
  };
}
