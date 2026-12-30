import { agent } from '@heynixie/agent';
import type { ModelThreadsOptions, ModelTurnEnd } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, SubjectRef, WiredRead, WiredTx, WriteTx } from '@heynixie/kernel';
import { search } from '@heynixie/search';
import { text, threads } from '@heynixie/threads';
import type {
  RecordQuery,
  RecordedMessage,
  StoppedWait,
  TriggerTargets,
  Wait,
} from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import type { DueTime } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { CONVERSATION_THREAD_ID, LEGACY_THREADS_CONVERTED } from '../constants.ts';
import { createInboxMessageTypes } from '../ordinary/create-inbox-message-types.ts';
import { createOrdinaryThreads } from '../ordinary/create-ordinary-threads.ts';
import { HELD_LEGACY_STARTS_MIGRATION } from '../ordinary/held-legacy-starts-migration.ts';
import { HISTORY_IMPORT_MIGRATION } from '../ordinary/history-import-migration.ts';
import { ORDINARY_MIGRATION } from '../ordinary/ordinary-migration.ts';
import { ORDINARY_PROJECTION } from '../ordinary/ordinary-projection.ts';
import { ORDINARY_SEARCH } from '../ordinary/ordinary-search.ts';
import { ORDINARY_SHARES_MIGRATION } from '../ordinary/ordinary-shares-migration.ts';
import type { OrdinaryMessage, ThreadAudience } from '../ordinary/types.ts';
import { writeInboxDeliveries } from '../ordinary/write-inbox-deliveries.ts';
import { buildSchedulePorts } from '../schedule/build-schedule-ports.ts';
import {
  SCHEDULE_MIGRATION,
  SCHEDULE_PROJECTION,
  SCHEDULE_TIMER_PREFIX,
  buildCancelSchedule,
  buildEditSchedule,
  buildListSchedules,
  buildScheduleThread,
  writeDueSchedule,
  writeRetiredAgentSchedules,
} from '../schedule/index.ts';
import { readAgentSchedules } from '../schedule/read-agent-schedules.ts';
import { readScheduleContent } from '../schedule/read-schedule-content.ts';
import { writeImportedSchedule } from '../schedule/write-imported-schedule.ts';
import { buildWakeLimitOperations } from '../settings/build-wake-limit-operations.ts';
import { readWakeLimit } from '../settings/read-wake-limit.ts';
import type { WakeLimitSnapshot } from '../settings/types.ts';
import { wakeLimitSettings } from '../settings/wake-limit-settings.ts';
import { writeImportedWakeLimit } from '../settings/write-imported-wake-limit.ts';
import { CHAT_MESSAGE_TYPES } from './chat-message-types.ts';
import { QUIET_KINDS, WINDOW_SUBJECT_TYPE } from './constants.ts';
import { makeInterruptEveryone } from './make-interrupt-everyone.ts';
import { buildChatForget } from './operations/build-chat-forget.ts';
import { buildChatPost } from './operations/build-chat-post.ts';
import { buildChatRead } from './operations/build-chat-read.ts';
import { buildChatRetry } from './operations/build-chat-retry.ts';
import { buildChatStartFresh } from './operations/build-chat-start-fresh.ts';
import { buildChatStop } from './operations/build-chat-stop.ts';
import type { ChatThread } from './operations/types.ts';
import { CHAT_MIGRATIONS } from './quiet/chat-migrations.ts';
import { LOOK_EVERY_MS, OFFERS } from './quiet/constants.ts';
import { parseDuePayload } from './quiet/parse-due-payload.ts';
import { pickNextQuiet } from './quiet/pick-next-quiet.ts';
import { quietMatch } from './quiet/quiet-match.ts';
import type { QuietMatch } from './quiet/quiet-match.ts';
import { QUIET_PROJECTION } from './quiet/quiet-projection.ts';
import { readLastUserMessageAtMs } from './quiet/read-last-user-message-at-ms.ts';
import { readQuietRow } from './quiet/read-quiet-row.ts';
import { readTurnAudience } from './read-turn-audience.ts';
import { makePolicyGuard } from './stop/make-policy-guard.ts';
import { STOPPED_PROJECTION } from './stop/stopped-projection.ts';
import type { ChatScope, ChatTables, CreateConversationOptions } from './types.ts';

interface QuietWait {
  readonly waitID: string;
  readonly match: QuietMatch;

  // Nothing up to this counts, such as a window that had its firing.
  readonly afterMs: number;
  readonly subjects: readonly SubjectRef[];
}

type ReadAudience = NonNullable<ModelThreadsOptions<ChatScope>['readAudience']>;

interface HeldLegacyStart {
  readonly waitID: string;
  readonly reason: string;
}

export function createConversation(options: CreateConversationOptions) {
  const renderCompaction = options.renderCompaction;
  const readPersona = options.readPersona;
  const ordinaryOptions = options.ordinary;

  const inboxTypes = createInboxMessageTypes((wired, input): Promise<OrdinaryMessage | null> => {
    if (ordinary === undefined) {
      return Promise.resolve(null);
    }

    return ordinary.readMessage(wired, input);
  });

  const chat = agent.modelThreads.use<ChatScope>({
    slots: options.ordinary?.slots ?? 1,
    ...(options.ordinary?.userSlots === undefined ? {} : { userSlots: options.ordinary.userSlots }),
    renderSystem: (tx, inboxID) => options.renderSystem(tx.wired, inboxID),
    ...(options.readPrompt === undefined ? {} : { readPrompt: options.readPrompt }),
    ...(readPersona === undefined ? {} : { readPersona: (tx) => readPersona(tx.wired) }),
    ...(renderCompaction === undefined
      ? {}
      : {
          renderCompaction: (tx, threadID, summary) =>
            renderCompaction(tx.wired, threadID, summary),
        }),
    ...(options.idleWake === undefined
      ? {}
      : {
          idleWake: {
            ...options.idleWake,
            readIsFor: async (wired, inboxID) => {
              const inboxIDs = await readTurnInboxIDs(wired);

              return inboxIDs.includes(inboxID);
            },
          },
        }),
    ...(ordinaryOptions === undefined
      ? {}
      : {
          readAudience: async (wired, inboxID): ReturnType<ReadAudience> => {
            const audience: ThreadAudience | null | undefined = await ordinary?.readAudience(
              wired,
              inboxID,
            );

            return audience === undefined || audience === null
              ? null
              : readTurnAudience(wired, {
                  inboxID,
                  audience,
                  readAgentName: ordinaryOptions.readAgentName,
                });
          },
        }),
    onReplied: async (tx, reply) => {
      if (ordinary !== undefined) {
        await ordinary.writeReply(tx.wired, {
          inboxID: reply.threadID,
          key: reply.key,
          text: reply.text,
          model: reply.model,
          sourceMessageID: reply.messageID,
          audienceMembershipIDs: reply.audienceMembershipIDs ?? [],
        });
      }
    },
    onTurnEnded: (tx, end) => writeFailure(tx, end),
  });

  const readTurnInboxIDs = (wired: WiredRead): Promise<readonly string[]> =>
    ordinary?.readTurnInboxIDs(wired) ?? Promise.resolve([CONVERSATION_THREAD_ID]);

  const kit = defineFeature<ChatTables>()({
    name: 'conversation',
    subjects: {
      window: { shortIDPrefix: 'win', forget: 'never' },
      stop: { shortIDPrefix: 'cvs', forget: 'never' },
      'wake-limit': { shortIDPrefix: 'wkl', forget: 'plain' },
      thread: { shortIDPrefix: 'cth', forget: 'never' },
      membership: { shortIDPrefix: 'cmb', forget: 'never' },
      message: { shortIDPrefix: 'cvm', forget: 'plain' },
      schedule: { shortIDPrefix: 'sch', forget: 'never' },
    },
    migrations: [
      ...CHAT_MIGRATIONS,
      ...wakeLimitSettings.migrations,
      ORDINARY_MIGRATION,
      SCHEDULE_MIGRATION,
      ORDINARY_SHARES_MIGRATION,
      HISTORY_IMPORT_MIGRATION,
      HELD_LEGACY_STARTS_MIGRATION,
    ],
    uses: {
      chat,
      messages: threads.messages.use({ ...CHAT_MESSAGE_TYPES, ...inboxTypes }),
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
      due: timers.use<ChatScope>({
        onDue: (tx, due) =>
          due.key.startsWith(SCHEDULE_TIMER_PREFIX)
            ? writeScheduledDue(tx, due)
            : writeQuietDue(tx, due),
      }),
      ...(options.ordinary === undefined ? {} : { ordinarySearch: search.use(ORDINARY_SEARCH) }),
    },
  });

  const writeFailure = async (tx: WriteTx<ChatScope>, end: ModelTurnEnd): Promise<void> => {
    if (end.failure === null) {
      return;
    }

    if (ordinary !== undefined) {
      await ordinary.writeFailure(tx, end);

      return;
    }

    await kit.uses.messages.deliver(tx.wired, end.threadID, 'failed', {
      key: `failed/${end.turnID}`,
      value: { text: end.failure.text, turnID: end.turnID },

      wake: false,
    });
  };

  const readIsOpen = async (wired: WiredRead) => {
    const thread = await kit.uses.messages.readThread(wired, CONVERSATION_THREAD_ID);

    return thread !== null;
  };

  const ordinary =
    ordinaryOptions === undefined || kit.uses.ordinarySearch === undefined
      ? undefined
      : createOrdinaryThreads({
          kit,
          chat,
          options: ordinaryOptions,
          conversation: options,
          search: kit.uses.ordinarySearch,
          readIsOpen,
          deliver:
            ordinaryOptions.deliver ??
            ((wired, delivery) =>
              writeInboxDeliveries(
                wired,
                delivery,
                kit.uses.messages,
                ordinaryOptions.giveWithoutRecipients,
              )),
        });

  const schedules =
    ordinary === undefined || ordinaryOptions === undefined
      ? undefined
      : buildSchedulePorts(ordinary, ordinaryOptions, {
          timers: kit.uses.due,
          readZone: options.readZone,
        });

  const writeScheduledDue = (tx: WriteTx<ChatScope>, due: DueTime): Promise<void> => {
    invariant(schedules !== undefined, 'scheduled delivery requires ordinary conversation');

    return writeDueSchedule(tx, due, schedules);
  };

  // The conversation's thread is opened once, by whatever needs it first.
  const open = async (wired: WiredTx): Promise<void> => {
    if (ordinary !== undefined) {
      await ordinary.openOriginal(wired);

      return;
    }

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

  const readRecentChat = async (wired: WiredRead, limit: number, agentID: string | null) => {
    if (ordinary !== undefined) {
      return ordinary.readRecentChat(wired, limit, agentID);
    }

    const messages = await readMessages(wired, { isNewest: true, limit });

    return messages.flatMap<{ readonly who: 'user' | 'assistant'; readonly text: string }>(
      (message) => {
        if (message.state !== 'present') {
          return [];
        }

        if (
          message.from.kind === 'user' &&
          CHAT_MESSAGE_TYPES.posted.is(message) &&
          message.value !== null
        ) {
          return [{ who: 'user', text: message.value.text }];
        }

        if (
          message.from.kind === 'thread' &&
          message.from.threadID === CONVERSATION_THREAD_ID &&
          text.is(message) &&
          message.value !== null
        ) {
          return [{ who: 'assistant', text: message.value.text }];
        }

        return [];
      },
    );
  };

  // When the user last wrote to any agent of the conversation, one that left since included.
  const readLastMessageAtMs = async (tx: ReadTx<ChatScope>): Promise<number | null> => {
    const isOpen = await readIsOpen(tx.wired);

    return isOpen ? readLastUserMessageAtMs(tx, chat.readRecord) : null;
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
    wait: Pick<Wait | StoppedWait, 'waitID'>,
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
        // By what was asked for, so agents that wait for the same quiet bring one message.
        key: JSON.stringify([match, next.closesAtMs]),
        value: lastMessageAtMs === null ? {} : { lastMessageAtMs },
      },
    });
  };

  const parts: ChatThread = {
    open,
    readIsAgentGone: (wired) => ordinary?.readIsOriginalGone(wired) ?? Promise.resolve(false),
    readTurnInboxIDs,
    readMessages,
    deliver: kit.uses.messages.deliver,
    startFresh: chat.startFresh,
    interrupt: async (wired, interrupt) => {
      await chat.interrupt(wired, CONVERSATION_THREAD_ID, interrupt);
    },
    forgetMessage: (wired: WiredTx, messageID: string) =>
      chat.forgetMessage(wired, CONVERSATION_THREAD_ID, messageID),
  };

  const wakeLimitOperations = buildWakeLimitOperations(kit);

  const legacyFeature = kit.feature({
    about: 'start a fresh conversation or forget a message or tool call for good.',
    operations: {
      'conversation.post': buildChatPost(kit, parts, options),
      'conversation.read': buildChatRead(kit, parts, options),
      'conversation.forget': buildChatForget(kit, parts, options, ordinary),
      'conversation.retry': buildChatRetry(kit, parts, options),
      'conversation.start-fresh': buildChatStartFresh(kit, parts),
      'conversation.stop': buildChatStop(
        kit,
        { ...parts, interrupt: makeInterruptEveryone(chat.interrupt, ordinary) },
        ordinary !== undefined,
      ),
    },
    projections: [
      kit.projection(QUIET_PROJECTION),
      kit.projection(STOPPED_PROJECTION),
      kit.projection(wakeLimitSettings.projection),
      kit.projection(ORDINARY_PROJECTION),
      kit.projection(SCHEDULE_PROJECTION),
    ],
  });

  return {
    retireUpgradeQuietWait: kit.port((tx, waitID: string) => writeQuietCleared(tx, { waitID })),
    writeImportedTriggerBrief: kit.port(
      async (tx, input: Parameters<NonNullable<TriggerTargets['writeImportedBrief']>>[1]) => {
        const post = await ordinary?.readMessage(tx.wired, {
          messageID: input.briefID,
          inboxID: input.inboxID,
        });

        if (post?.words !== null && post?.words !== undefined) {
          await kit.uses.messages.deliver(tx.wired, input.inboxID, 'inbox-imported-brief', {
            key: `imported-trigger-brief/${input.waitID}`,
            value: post.words,
            reference: { type: 'conversation.message', id: post.messageID },
            wake: false,
          });
        }
      },
    ),
    importSchedule: kit.port((tx, input: Parameters<typeof writeImportedSchedule>[2]) =>
      writeImportedSchedule(tx, kit.uses.due, input),
    ),
    readHeldLegacyStarts: kit.readPort(async (tx): Promise<readonly HeldLegacyStart[]> => {
      const rows = await tx.db
        .selectFrom('conversation_held_legacy_starts')
        .select(['wait_id as waitID', 'reason'])
        .orderBy('wait_id')
        .execute();

      return rows;
    }),
    markLegacyThreadsConverted: kit.port(async (tx, held: readonly HeldLegacyStart[] = []) => {
      await tx.append({
        kind: LEGACY_THREADS_CONVERTED,
        subject: tx.newSubject('conversation.stop'),
        clear: { held: held.map((start) => ({ ...start })) },
      });
    }),
    feature: {
      ...legacyFeature,
      operations: {
        ...legacyFeature.operations,
        ...ordinary?.operations,
        ...(ordinary === undefined ? {} : wakeLimitOperations),
        ...(schedules === undefined
          ? {}
          : {
              'conversation.schedule': kit.operation(buildScheduleThread(schedules)),
              'conversation.list-schedules': kit.operation(buildListSchedules(schedules)),
              'conversation.edit-schedule': kit.operation(buildEditSchedule(schedules)),
              'conversation.cancel-schedule': kit.operation(buildCancelSchedule(schedules)),
            }),
      },
    },
    readRecentChat,
    legacyFeature,
    readWakeLimit: kit.readPort(async (tx) => {
      const limit = await readWakeLimit(tx);

      return limit.times;
    }),
    importWakeLimit: kit.port((tx, previous: WakeLimitSnapshot) =>
      writeImportedWakeLimit(tx, previous),
    ),

    // Goes around the distribution's policy, and refuses each send that the user stopped.
    guardPolicy: makePolicyGuard(kit),

    // Opens the conversation's thread when nothing has yet. An installation does it first, so a
    // feature can send to the conversation before the user writes.
    open: kit.port((tx) => open(tx.wired)),
    ordinary,
    cancelSchedulesForAgent: kit.port((tx, agentID: string) =>
      writeRetiredAgentSchedules(tx, kit.uses.due, agentID),
    ),
    readSchedulesForAgent: kit.readPort(async (tx, agentID: string) => {
      const rows = await readAgentSchedules(tx, agentID);

      return Promise.all(
        rows.map(async (row) => {
          const content = await readScheduleContent(tx, row);

          return { scheduleID: row.schedule_id, message: content?.message ?? row.schedule_id };
        }),
      );
    }),
  };
}
