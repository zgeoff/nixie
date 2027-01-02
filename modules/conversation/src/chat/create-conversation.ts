import { agent } from '@heynixie/agent';
import type { ModelThreadsOptions } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { ReadTx, SubjectRef, WriteTx } from '@heynixie/kernel';
import { search } from '@heynixie/search';
import { threads } from '@heynixie/threads';
import type { StoppedWait, Wait } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import type { DueTime } from '@heynixie/timers';
import { createInboxMessageTypes } from '../ordinary/create-inbox-message-types.ts';
import { createOrdinaryThreads } from '../ordinary/create-ordinary-threads.ts';
import { ORDINARY_PROJECTION } from '../ordinary/ordinary-projection.ts';
import { ORDINARY_SEARCH } from '../ordinary/ordinary-search.ts';
import { readLastUserPost } from '../ordinary/read-last-user-post.ts';
import { stopTurnsForAgent } from '../ordinary/stop-turns-for-agent.ts';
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
  createScheduleCheck,
  readHeldSchedules,
  writeDueSchedule,
  writeRetiredAgentSchedules,
} from '../schedule/index.ts';
import { readAgentSchedules } from '../schedule/read-agent-schedules.ts';
import { readScheduleContent } from '../schedule/read-schedule-content.ts';
import { buildWakeLimitOperations } from '../settings/build-wake-limit-operations.ts';
import { readWakeLimit } from '../settings/read-wake-limit.ts';
import { wakeLimitSettings } from '../settings/wake-limit-settings.ts';
import { CHAT_MESSAGE_TYPES } from './chat-message-types.ts';
import { QUIET_KINDS, WINDOW_SUBJECT_TYPE } from './constants.ts';
import { CONVERSATION_MIGRATION } from './conversation-migration.ts';
import { buildChatForget } from './operations/build-chat-forget.ts';
import { buildChatRetry } from './operations/build-chat-retry.ts';
import { buildChatStartFresh } from './operations/build-chat-start-fresh.ts';
import { buildChatStop } from './operations/build-chat-stop.ts';
import type { ChatThread } from './operations/types.ts';
import { LOOK_EVERY_MS, OFFERS } from './quiet/constants.ts';
import { parseDuePayload } from './quiet/parse-due-payload.ts';
import { pickNextQuiet } from './quiet/pick-next-quiet.ts';
import { quietMatch } from './quiet/quiet-match.ts';
import type { QuietMatch } from './quiet/quiet-match.ts';
import { QUIET_PROJECTION } from './quiet/quiet-projection.ts';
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

export function createConversation(options: CreateConversationOptions) {
  const renderCompaction = options.renderCompaction;
  const ordinaryOptions = options.ordinary;

  const inboxTypes = createInboxMessageTypes((wired, input): Promise<OrdinaryMessage | null> =>
    ordinary.readMessage(wired, input),
  );

  const chat = agent.modelThreads.use<ChatScope>({
    slots: ordinaryOptions.slots ?? 1,
    ...(ordinaryOptions.userSlots === undefined ? {} : { userSlots: ordinaryOptions.userSlots }),
    readPrompt: options.readPrompt,
    ...(renderCompaction === undefined
      ? {}
      : {
          renderCompaction: (tx, threadID, summary) =>
            renderCompaction(tx.wired, threadID, summary),
        }),
    readHeartbeatMs: (wired, inboxID): Promise<number | null> =>
      ordinary.readHeartbeatMs(wired, inboxID),
    readAudience: async (wired, inboxID): ReturnType<ReadAudience> => {
      const audience: ThreadAudience | null = await ordinary.readAudience(wired, inboxID);

      return audience === null
        ? null
        : readTurnAudience(wired, {
            inboxID,
            audience,
            readAgentName: ordinaryOptions.readAgentName,
          });
    },
    onReplied: async (tx, reply) => {
      await ordinary.writeReply(tx.wired, {
        inboxID: reply.threadID,
        key: reply.key,
        text: reply.text,
        model: reply.model,
        sourceMessageID: reply.messageID,
        audienceMembershipIDs: reply.audienceMembershipIDs ?? [],
      });
    },
    onTurnEnded: (tx, end): Promise<void> => ordinary.writeFailure(tx, end),
  });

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
    migrations: [CONVERSATION_MIGRATION, ...wakeLimitSettings.migrations, SCHEDULE_MIGRATION],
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
        onWaitStopped: (tx, wait) => writeQuietCleared(tx, wait),
      }),
      due: timers.use<ChatScope>({
        onDue: (tx, due) =>
          due.key.startsWith(SCHEDULE_TIMER_PREFIX)
            ? writeScheduledDue(tx, due)
            : writeQuietDue(tx, due),
      }),
      ordinarySearch: search.use(ORDINARY_SEARCH),
    },
  });

  const ordinary = createOrdinaryThreads({
    kit,
    chat,
    options: ordinaryOptions,
    conversation: options,
    search: kit.uses.ordinarySearch,
    deliver: (wired, delivery) =>
      writeInboxDeliveries(
        wired,
        delivery,
        kit.uses.messages,
        ordinaryOptions.giveWithoutRecipients,
      ),
  });

  const schedules = buildSchedulePorts(ordinary, ordinaryOptions, {
    timers: kit.uses.due,
    readZone: options.readZone,
  });

  const writeScheduledDue = (tx: WriteTx<ChatScope>, due: DueTime): Promise<void> =>
    writeDueSchedule(tx, due, schedules);

  // Sets one timer for the wait, for the next moment that the user may be quiet, or an hour from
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

  // Fires when the user is quiet in every thread now, and looks again later when the user wrote since.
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
    readHasThread: ordinary.readHasThread,
    readTurnInboxIDs: ordinary.readTurnInboxIDs,
    readParticipants: ordinary.readParticipants,
    deliver: kit.uses.messages.deliver,
    startFresh: chat.startFresh,
    interrupt: chat.interrupt,
    readRecord: chat.readRecord,
    forgetMessage: chat.forgetMessage,
  };

  return {
    // Tells health of each held schedule.
    scheduleChecks: [createScheduleCheck(kit.readPort(readHeldSchedules))],
    feature: kit.feature({
      about: 'start a fresh conversation or forget a message or tool call for good.',
      operations: {
        'conversation.forget': buildChatForget(kit, parts, options, ordinary),
        'conversation.retry': buildChatRetry(kit, parts, options),
        'conversation.start-fresh': buildChatStartFresh(kit, parts),
        'conversation.stop': buildChatStop(kit, parts),
        ...ordinary.operations,
        ...buildWakeLimitOperations(kit),
        'conversation.schedule': kit.operation(buildScheduleThread(schedules)),
        'conversation.list-schedules': kit.operation(buildListSchedules(schedules)),
        'conversation.edit-schedule': kit.operation(buildEditSchedule(schedules)),
        'conversation.cancel-schedule': kit.operation(buildCancelSchedule(schedules)),
      },
      projections: [
        kit.projection(QUIET_PROJECTION),
        kit.projection(STOPPED_PROJECTION),
        kit.projection(wakeLimitSettings.projection),
        kit.projection(ORDINARY_PROJECTION),
        kit.projection(SCHEDULE_PROJECTION),
      ],
    }),
    readRecentChat: ordinary.readRecentChat,
    readLastUserPost: kit.readPort(readLastUserPost),
    readWakeLimit: kit.readPort(async (tx) => {
      const limit = await readWakeLimit(tx);

      return limit.times;
    }),

    // Goes around the distribution's policy, and refuses each send that the user stopped.
    guardPolicy: makePolicyGuard(kit),

    ordinary,
    cancelSchedulesForAgent: kit.port((tx, agentID: string) =>
      writeRetiredAgentSchedules(tx, kit.uses.due, agentID),
    ),
    stopTurnsForAgent: kit.port((tx, agentID: string) => stopTurnsForAgent(tx, chat, agentID)),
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

// When the user last wrote in any thread, to an agent that left since included.
async function readLastMessageAtMs(tx: ReadTx<ChatScope>): Promise<number | null> {
  const posted = await readLastUserPost(tx);

  return posted?.atMs ?? null;
}
