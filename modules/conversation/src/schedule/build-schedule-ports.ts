import type { createOrdinaryThreads } from '../ordinary/create-ordinary-threads.ts';
import type { OrdinaryOptions } from '../ordinary/types.ts';
import type { SchedulePorts } from './types.ts';

export function buildSchedulePorts(
  ordinary: ReturnType<typeof createOrdinaryThreads>,
  options: OrdinaryOptions,
  timing: Pick<SchedulePorts, 'timers' | 'readZone'>,
): SchedulePorts {
  return {
    ...timing,
    ...(options.agentSubjectType === undefined
      ? {}
      : { agentSubjectType: options.agentSubjectType }),
    readAuthor: async (wired, action) => {
      const identity = await ordinary.readAuthor(wired, action);

      return identity === null
        ? null
        : {
            author: identity.author,
            originThreadID: identity.originThreadID,
          };
    },
    resolveAgent: async (wired, author, named, action) => {
      const agentID = named ?? (author.kind === 'agent' ? author.agentID : undefined);
      const choice = agentID === undefined ? {} : { agentID };

      const chosen = await options.resolveAgent(wired, choice, action);

      return chosen?.agentID ?? null;
    },
    open: async (wired, opening) => {
      const result = await ordinary.writeScheduledOpening(wired, opening);

      return result.kind === 'done'
        ? { kind: 'opened' }
        : { kind: 'unavailable', reason: 'The agent chosen for this schedule is unavailable.' };
    },
    writeHeldNotice: (wired, notice) =>
      ordinary.writeTimedNotice(wired, {
        key: `schedule-held/${notice.key}`,
        scheduleID: notice.scheduleID,
        text: `The scheduled thread is held. ${notice.reason}`,
      }),
  };
}
