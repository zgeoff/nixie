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

  // Each start of a one-off has a thread of its own, and the page opens at the newest. A run that opens
  // or ends reads again which one the message went to.
  const thread = useQuery({
    queryKey: ['sent-message-thread', message.taskID, placeAtMs, task?.run?.runID ?? null],
    queryFn: () =>
      placeAtMs === null ? Promise.resolve(null) : readPastThread(nixie, message.taskID, placeAtMs),
    enabled: placeAtMs !== null && task?.isOngoing === false,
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
