import { useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { InlineLink } from '../../../system/links/inline-link.ts';
import { useCatchingUp } from '../../../system/live/use-catching-up.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { useNixieZone } from '../../../system/utils/use-nixie-zone.ts';
import { buildThreadPath } from '../threads/build-thread-path.ts';
import { ThreadsLink } from '../threads/threads-link.tsx';
import { useThreadAgents } from '../threads/use-thread-agents.ts';
import { ScheduledThreadsPage } from './scheduled-threads-page.tsx';
import type { ScheduleItem, SchedulePageProps } from './types.ts';

export function ScheduledThreadsRoute(): ReactNode {
  const nixie = useNixieClient();
  const search: { readonly schedule?: string } = useSearch({ strict: false });
  const zone = useNixieZone();
  const agents = useThreadAgents().agents;

  const names = new Map(
    agents?.map((agent) => [agent.agentID, agent.name ?? 'an agent with no name']),
  );

  return (
    <ScheduledThreadsPage
      {...(search.schedule === undefined ? {} : { focusScheduleID: search.schedule })}
      backLink={<ThreadsLink />}
      formatAgent={(agentID) =>
        names.get(agentID) ?? (agents === undefined ? 'an agent' : 'an agent that no longer exists')
      }
      readPage={(cursor) => {
        const input = cursor === undefined ? {} : { cursor };

        return runRead(nixie, 'conversation.list-schedules', input);
      }}
      renderOrigin={(threadID) => <InlineLink to={buildThreadPath(threadID)}>Source</InlineLink>}
      useActions={useScheduleActions}
      zone={zone}
    />
  );
}

function useScheduleActions(item: ScheduleItem): ReturnType<SchedulePageProps['useActions']> {
  const edit = usePress('conversation.edit-schedule', item);
  const cancel = usePress('conversation.cancel-schedule', item);
  const isCatchingUp = useCatchingUp('conversation.list-schedules');

  return {
    edit: async (input) => {
      await runOperation(edit, { ...input, scheduleID: item.scheduleID });
    },
    cancel: async () => {
      await runOperation(cancel, { scheduleID: item.scheduleID });
    },
    isDisabled: isCatchingUp,
    canLeave: edit.openSheet !== null || cancel.openSheet !== null,
    wait: (
      <>
        <PressWait press={edit} />
        <PressWait press={cancel} />
      </>
    ),
  };
}
