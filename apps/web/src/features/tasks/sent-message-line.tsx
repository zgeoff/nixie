import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatTaskSubject } from './format-task-subject.ts';
import { readPastThread } from './read-past-thread.ts';
import { toPlaceHash } from './to-place-hash.ts';
import type { SentMessage } from './types.ts';

export interface SentMessageLineProps {
  readonly message: SentMessage;
}

const quiet = css({ color: 'textMuted', fontSize: 'sm' });

// A message that the assistant sent to a task, as one line that opens the task's page at that message.
// It shows nothing once the task is forgotten.
export function SentMessageLine(props: SentMessageLineProps): ReactNode {
  const nixie = useNixieClient();
  const message = props.message;
  const placeAtMs = message.placeAtMs;
  const listed = useQuery(buildOperationQuery(nixie, 'tasks.list', { include: 'all' }));
  const task = listed.data?.tasks.find((one) => one.taskID === message.taskID);
  const name = listed.data === undefined ? message.taskName : (task?.name ?? null);

  const whole = useQuery({
    ...buildOperationQuery(nixie, 'tasks.read', { taskID: message.taskID }),
    enabled: placeAtMs !== null && task?.isOngoing === true,
  });

  // The page opens at the newest thread. Each start of a one-off has a thread of its own. An ongoing
  // task keeps its first one until you undo a stop of it, and most never have another to look for.
  const latest = whole.data?.threadID ?? null;
  const isReopened = latest !== null && latest !== `tasks/${message.taskID}`;

  // A run that opens or ends reads again which thread the message went to.
  const thread = useQuery({
    queryKey: ['sent-message-thread', message.taskID, placeAtMs, task?.run?.runID ?? null, latest],
    queryFn: () =>
      placeAtMs === null ? Promise.resolve(null) : readPastThread(nixie, message.taskID, placeAtMs),
    enabled: placeAtMs !== null && (task?.isOngoing === false || isReopened),
    refetchOnWindowFocus: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  const threadID = thread.data ?? null;

  return name === null ? null : (
    <li className={quiet}>
      <Link
        className={pageStyles.link}
        params={{ taskID: message.taskID }}
        to="/tasks/$taskID"
        {...(threadID === null ? {} : { search: { thread: threadID } })}
        {...(placeAtMs === null ? {} : { hash: toPlaceHash(placeAtMs) })}
      >
        Sent a message to {formatTaskSubject(name)}
      </Link>
    </li>
  );
}
