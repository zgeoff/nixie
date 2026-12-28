import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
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
// The sending action keeps its own history even if the destination no longer exists.
export function SentMessageLine(props: SentMessageLineProps): ReactNode {
  const nixie = useNixieClient();
  const message = props.message;
  const listed = useQuery(buildOperationQuery(nixie, 'tasks.list', { include: 'all' }));
  const task = listed.data?.tasks.find((one) => one.taskID === message.taskID);
  const name = task?.name ?? message.taskName;
  const canLookUp = message.threadID === null && task !== undefined && task.name !== null;

  const whole = useQuery({
    ...buildOperationQuery(nixie, 'tasks.read', { taskID: message.taskID }),
    enabled: canLookUp && task?.isOngoing === true,
  });

  // The page opens at the newest thread. Each start of a one-off has a thread of its own. An ongoing
  // task keeps its first one until you undo a stop of it, and most never have another to look for.
  const latest = whole.data?.threadID ?? null;
  const isReopened = latest !== null && latest !== `tasks/${message.taskID}`;

  // A run that opens or ends reads again which thread the message went to.
  const thread = useQuery({
    queryKey: [
      ...buildOperationKey('threads.read'),
      'sent-message-thread',
      message.actionID,
      task?.run?.runID ?? null,
      latest,
    ],
    queryFn: () =>
      task === undefined ? Promise.resolve(null) : readPastThread(nixie, message, task),
    enabled: canLookUp && (task?.isOngoing === false || isReopened),
    gcTime: 0,
    refetchOnWindowFocus: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  const words = `Sent a message to ${formatTaskSubject(name)}`;

  if (task === undefined || task.name === null) {
    return <li className={quiet}>{words}</li>;
  }

  const threadID = message.threadID ?? thread.data?.threadID ?? null;
  const isOriginal = task.isOngoing && latest === `tasks/${message.taskID}`;

  const placeAtMs =
    message.threadID !== null || (isOriginal && message.messageID !== null)
      ? message.sentAtMs
      : (thread.data?.atMs ?? null);

  return (
    <li className={quiet}>
      <Link
        className={pageStyles.link}
        params={{ taskID: message.taskID }}
        to="/tasks/$taskID"
        {...(threadID === null ? {} : { search: { thread: threadID } })}
        {...(placeAtMs === null ? {} : { hash: toPlaceHash(placeAtMs) })}
      >
        {words}
      </Link>
    </li>
  );
}
