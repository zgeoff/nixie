import type { OutputOf } from '@heynixie/contract';
import { Link, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { useCatchingUp } from '../../../system/live/use-catching-up.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { useNixieZone } from '../../../system/utils/use-nixie-zone.ts';
import { buildThreadPath } from '../threads/build-thread-path.ts';
import { useThreadAgents } from '../threads/use-thread-agents.ts';
import { ScheduledThreadsPage } from './scheduled-threads-page.tsx';
import type { SchedulePageProps } from './types.ts';

type ListedSchedule = OutputOf<'conversation.list-schedules'>['items'][number];

type Repeat = Extract<ListedSchedule['when'], { readonly schedule: unknown }>['schedule'];

export function ScheduledThreadsRoute(): ReactNode {
  const nixie = useNixieClient();
  const search: { readonly schedule?: string } = useSearch({ strict: false });
  const zone = useNixieZone();
  const agents = useThreadAgents().agents ?? [];

  const names = new Map(agents.map((agent) => [agent.agentID, agent.name]));

  return (
    <ScheduledThreadsPage<Repeat>
      {...(search.schedule === undefined ? {} : { focusScheduleID: search.schedule })}
      backLink={
        <Link className={pageStyles.link} to="/threads">
          Threads
        </Link>
      }
      formatAgent={(agentID) => names.get(agentID) ?? `Agent ${agentID}`}
      readPage={(cursor) => {
        const input = cursor === undefined ? {} : { cursor };

        return runRead(nixie, 'conversation.list-schedules', input);
      }}
      renderOrigin={(threadID) => (
        <Link className={pageStyles.link} to={buildThreadPath(threadID)}>
          Opening message source
        </Link>
      )}
      useActions={useScheduleActions}
      zone={zone}
    />
  );
}

function useScheduleActions(
  item: ListedSchedule,
): ReturnType<SchedulePageProps<Repeat>['useActions']> {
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
    wait: (
      <>
        <PressWait press={edit} />
        <PressWait press={cancel} />
      </>
    ),
  };
}
