import { agent } from '@heynixie/agent';
import type { ModelTurnEnd } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, SubjectRef, WiredRead, WiredTx, WriteTx } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { RecordQuery, RecordedMessage, StoppedWait, Wait } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import type { DueTime } from '@heynixie/timers';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { CHAT_MESSAGE_TYPES } from './chat-message-types.ts';
import { QUIET_KINDS, WINDOW_SUBJECT_TYPE } from './constants.ts';
import { buildChatForget } from './operations/build-chat-forget.ts';
import { buildChatPost } from './operations/build-chat-post.ts';
import { buildChatRead } from './operations/build-chat-read.ts';
import { buildChatRetry } from './operations/build-chat-retry.ts';
import { buildChatStartFresh } from './operations/build-chat-start-fresh.ts';
import { buildChatStop } from './operations/build-chat-stop.ts';
import { CHAT_MIGRATIONS } from './quiet/chat-migrations.ts';
import { formatQuiet } from './quiet/format-quiet.ts';
import { parseDuePayload } from './quiet/parse-due-payload.ts';
import { pickNextQuiet } from './quiet/pick-next-quiet.ts';
import { quietMatch } from './quiet/quiet-match.ts';
import type { QuietMatch } from './quiet/quiet-match.ts';
import { QUIET_PROJECTION } from './quiet/quiet-projection.ts';
import { readQuietRow } from './quiet/read-quiet-row.ts';
import { makeOutboxGuard } from './stop/make-outbox-guard.ts';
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
    formatMatch: formatQuiet,
  },
} as const;

// How often a wait for a quiet conversation looks at the zone again.
const LOOK_EVERY_MS = 60 * 60_000;

interface QuietWait {
  readonly waitID: string;
  readonly match: QuietMatch;

  // Nothing up to this counts, such as a window that had its firing.
  readonly afterMs: number;
  readonly copies: readonly SubjectRef[];
}

// The user's conversation with the assistant: one thread, which a model runs for as long as the
// installation lasts. The thread keeps the only copy of each message.
export function createConversation(options: CreateConversationOptions) {
  const renderCompaction = options.renderCompaction;

  const chat = agent.modelThreads.use<ChatScope>({
    slots: 1,

    // The user goes on talking through a pause. Every other message, and what the assistant sends,
    // waits for its end.
    runsWhileHeld: 'user',
    renderSystem: (tx) => options.renderSystem(tx.wired),
    ...(renderCompaction === undefined
      ? {}
      : {
          renderCompaction: (tx, _threadID, summary) => renderCompaction(tx.wired, summary),
        }),
    ...(options.idleWake === undefined ? {} : { idleWake: options.idleWake }),
    onTurnEnded: (tx, end) => writeFailure(tx, end),
  });

  const kit = defineFeature<ChatTables>()({
    name: 'conversation',
    subjects: {
      window: { shortIDPrefix: 'win' },
      stop: { shortIDPrefix: 'stp', neverForgotten: true },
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

          const firstMs = await readFirstMs(tx, match);

          await writeQuietArmed(tx, {
            waitID: wait.waitID,
            match,
            afterMs: firstMs,
            copies: wait.copies,
          });
        },
        readNextAtMs: (tx, wait) => readNextAtMs(tx, wait),
        onWaitStopped: (tx, wait) => writeQuietCleared(tx, wait),
      }),
      due: timers.use<ChatScope>({ onDue: (tx, due) => writeQuietDue(tx, due) }),
    },
  });

  const writeFailure = async (tx: WriteTx<ChatScope>, end: ModelTurnEnd): Promise<void> => {
    if (end.failure === null) {
      return;
    }

    await kit.uses.messages.deliver(tx.wired, end.threadID, 'failed', {
      key: `failed/${end.turnID}`,
      value: { text: end.failure.text, turnID: end.turnID },
      copies: [],
      wake: false,
    });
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

  // When a new wait may first fire. The window that an import's time lies in was handled already.
  const readFirstMs = async (tx: ReadTx<ChatScope>, match: QuietMatch): Promise<number> => {
    const carriedMs = options.readCarriedAfterMs?.() ?? null;

    if (carriedMs === null) {
      return tx.nowMs;
    }

    const window = pickNextQuiet(match, {
      afterMs: carriedMs,
      lastMessageAtMs: null,
      zone: await options.readZone(tx.wired),
    });

    return window?.atMs === carriedMs ? Math.max(tx.nowMs, window.closesAtMs) : tx.nowMs;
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
      copies: quiet.copies,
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

    const quiet = { waitID, match, copies: due.copies };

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
        copies: [],
      },
    });
  };

  const parts = {
    open,
    readMessages,
    deliver: kit.uses.messages.deliver,
    startFresh: (wired: WiredTx) => chat.startFresh(wired, CONVERSATION_THREAD_ID),
    interrupt: async (wired: WiredTx) => {
      await chat.interrupt(wired, CONVERSATION_THREAD_ID);
    },
    forgetMessage: (wired: WiredTx, messageID: string) =>
      chat.forgetMessage(wired, CONVERSATION_THREAD_ID, messageID),
  };

  const feature = kit.feature({
    about: 'forget for good a message of this conversation, or a tool call of yours.',
    operations: {
      'conversation.post': buildChatPost(kit, parts, options),
      'conversation.read': buildChatRead(kit, parts, options),
      'conversation.forget': buildChatForget(kit, parts, options),
      'conversation.retry': buildChatRetry(kit, parts, options),
      'conversation.start-fresh': buildChatStartFresh(kit, parts),
      'conversation.stop': buildChatStop(kit, parts, options),
    },
    projections: [kit.projection(QUIET_PROJECTION), kit.projection(STOPPED_PROJECTION)],
  });

  return {
    feature,

    // Goes around the distribution's policy, and refuses each send that the user stopped.
    guardPolicy: makePolicyGuard(kit),

    // Goes around the distribution's outbox, and drops the late news of a send that the user stopped.
    guardOutbox: makeOutboxGuard(kit),

    // Opens the conversation's thread when nothing has yet. An installation does it first, so a
    // feature can send to the conversation before the user writes.
    open: kit.port((tx) => open(tx.wired)),
  };
}
