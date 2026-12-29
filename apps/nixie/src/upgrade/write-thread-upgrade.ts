import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { createConversation } from '@heynixie/conversation';
import type { SubjectRef, WiredTx } from '@heynixie/kernel';
import type { createModels } from '@heynixie/models';
import type { createReminders } from '@heynixie/reminders';
import type { createRules } from '@heynixie/rules';
import { pickConvertedStart } from '@heynixie/tasks';
import type { createLegacyTasks } from '@heynixie/tasks';
import type { ThreadsService } from '@heynixie/threads';
import { TIME_OPERATIONS } from '@heynixie/time';
import type { createTime } from '@heynixie/time';
import invariant from 'tiny-invariant';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import type { Actors } from '../start/types.ts';

interface UpgradePorts {
  readonly actors: Pick<Actors, 'assistant' | 'owner' | 'host'>;
  readonly registry: Pick<ReturnType<typeof buildNixieAgents>, 'registerOriginal'>;
  readonly models: Pick<ReturnType<typeof createModels>, 'listAgentModels'>;
  readonly conversation: Pick<
    ReturnType<typeof createConversation>,
    | 'ordinary'
    | 'importWakeLimit'
    | 'open'
    | 'markLegacyThreadsConverted'
    | 'importSchedule'
    | 'retireUpgradeQuietWait'
  >;
  readonly legacy: Pick<
    ReturnType<typeof createLegacyTasks>,
    'readUpgradeSource' | 'eraseUpgradeTranscripts' | 'importUpgradeHistory'
  >;
  readonly threading: Pick<
    ThreadsService,
    'importInbox' | 'readUpgradeDeliveries' | 'importWait' | 'readUpgradeWaits'
  >;
  readonly telling: Pick<ReturnType<typeof createTime>, 'readUpgradeTiming' | 'retireUpgradeTimer'>;
  readonly reminding: Pick<
    ReturnType<typeof createReminders>,
    'importReminder' | 'bindLegacyReminders'
  >;
  readonly ruling: Pick<ReturnType<typeof createRules>, 'archiveScopedRules'>;
}

interface ScheduledReplacement {
  readonly cause: readonly SubjectRef[];
  readonly schedule: Parameters<UpgradePorts['conversation']['importSchedule']>[1];
}

export async function writeThreadUpgrade(wired: WiredTx, ports: UpgradePorts): Promise<void> {
  const ordinary = ports.conversation.ordinary;

  invariant(ordinary !== undefined, 'the threads upgrade needs ordinary conversation');

  const original = await ports.registry.registerOriginal(wired);

  invariant(original.kind !== 'mismatched', 'the threads upgrade needs the installed assistant');

  const identity = {
    agentID: original.agentID,
    actorID: ports.actors.assistant.id,
    userID: ports.actors.owner.id,
  };

  const source = await ports.legacy.readUpgradeSource(wired);

  const models = await ports.models.listAgentModels(wired, {
    actor: ports.actors.owner,
    agentID: identity.agentID,
  });

  const modelNames = new Set(models?.map((model) => model.name));

  const subjectTypes = wired.readInstalled().subjectTypes;
  const hasReminders = subjectTypes.has('reminders.reminder');
  const hasTime = subjectTypes.has('time.timer');

  await ports.legacy.eraseUpgradeTranscripts(
    wired,
    new Set([...source.recoveredErasure, ...source.pendingErasure.map((entry) => entry.thread_id)]),
  );

  await ports.conversation.open(wired);
  await ports.conversation.importWakeLimit(wired, source.wakeLimit);

  if (hasReminders) {
    await ports.reminding.bindLegacyReminders(wired, {
      threadID: CONVERSATION_THREAD_ID,
    });
  }

  const waits = await ports.threading.readUpgradeWaits(
    wired,
    source.records.flatMap((task) => task.waitIDs),
  );

  const standing = Map.groupBy(
    waits.filter((wait) => wait.owner === 'waiter' && wait.feature === 'tasks'),
    (wait) => wait.key,
  );

  const scheduled: ScheduledReplacement[] = [];
  const held: { readonly waitID: string; readonly reason: string }[] = [];

  for (const task of source.records) {
    const candidates = standing.get(task.id);
    const wait = candidates?.findLast((candidate) => candidate.isStanding) ?? candidates?.at(-1);
    const mode = wait === undefined ? null : pickTimingMode(wait.on);

    const saved =
      wait === undefined || mode === 'event' || !hasTime
        ? null
        : await ports.telling.readUpgradeTiming(wired, wait.id);

    const start = pickConvertedStart(
      {
        task: {
          ...task,
          setByActorID:
            task.setByActorID === ports.actors.host.id ? identity.userID : task.setByActorID,
          authorActorID:
            task.authorActorID === ports.actors.host.id ? identity.userID : task.authorActorID,
        },
        wait: wait?.isStanding !== true || mode === null ? null : { ...wait, mode },
        originalAgentID: identity.agentID,
        originalAgentActorID: identity.actorID,
        userActorID: identity.userID,
      },
      saved?.timing ?? null,
    );

    const history = await ports.legacy.importUpgradeHistory(
      wired,
      {
        task,
        identity,
        opensEventDestination: start.kind === 'trigger' && start.inboxID === null,
        sources: { ...source, readDeliveries: ports.threading.readUpgradeDeliveries },
      },
      (transaction, input) => {
        const model = modelNames.has(input.model ?? '') ? input.model : null;

        return ordinary.importHistory(
          transaction,
          { ...input, model },
          async (adopting, opening) => {
            const [membership] = opening.cause;

            invariant(
              membership !== undefined,
              'an adopted inbox belongs to its ordinary membership',
            );

            await ports.threading.importInbox(adopting, {
              inboxID: opening.id,
              sourceFeature: 'tasks',
              membership,
            });
          },
        );
      },
    );

    if (start.kind === 'trigger') {
      const target =
        start.inboxID === null ? history.created : history.originals.get(start.inboxID);

      await ports.threading.importWait(wired, {
        waitID: start.waitID,
        inboxID: target?.inboxID ?? null,
        ...(start.inboxID === null ? { briefID: task.definitionEventID } : {}),
      });

      if (target === null || target === undefined) {
        held.push({ waitID: start.waitID, reason: 'missing-original-inbox' });
      }

      continue;
    }

    if (start.kind === 'held') {
      held.push({ waitID: start.waitID, reason: start.reason });
    }

    if (start.kind === 'schedule' && saved !== null && wait !== undefined) {
      scheduled.push({
        cause: wait.cause,
        schedule: {
          agentID: start.agentID,
          message: start.message,
          author: start.author,
          setBy: start.setBy,
          originThreadID: null,
          previousKey: saved.previousKey,
          timing: start.timing,
        },
      });
    }

    if (start.kind === 'reminder' && saved !== null) {
      const target = history.originals.get(start.inboxID);

      if (!hasReminders) {
        held.push({ waitID: start.waitID, reason: 'reminders-unavailable' });
      } else if (target === undefined) {
        held.push({ waitID: start.waitID, reason: 'missing-original-inbox' });
      } else {
        await ports.reminding.importReminder(wired, {
          name: start.name,
          note: start.note,
          destination: { threadID: target.threadID },
          previousKey: saved.previousKey,
          timing: start.timing,
        });
      }
    }

    if (wait !== undefined) {
      if (hasTime && (mode === 'at' || mode === 'repeat')) {
        await ports.telling.retireUpgradeTimer(wired, wait.id);
      }

      if (wait.on === 'conversation.quiet') {
        await ports.conversation.retireUpgradeQuietWait(wired, wait.id);
      }

      await ports.threading.importWait(wired, { waitID: wait.id, inboxID: null });
    }
  }

  for (const entry of scheduled) {
    const sourceInbox = entry.cause.find((subject) => subject.type === 'threads.thread');

    const participant =
      sourceInbox === undefined
        ? null
        : await ordinary.readParticipation(wired, sourceInbox.id, 'historical');

    await ports.conversation.importSchedule(wired, {
      ...entry.schedule,
      originThreadID: participant?.threadID ?? null,
    });
  }

  await ports.ruling.archiveScopedRules(wired, 'tasks');
  await ports.conversation.markLegacyThreadsConverted(wired, held);
}

function pickTimingMode(trigger: string): 'at' | 'repeat' | 'event' {
  const [at, repeats] = TIME_OPERATIONS.triggers;

  if (trigger === at) {
    return 'at';
  }

  return trigger === repeats ? 'repeat' : 'event';
}
