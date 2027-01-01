import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { readAgain } from '../../../system/act/read-again.ts';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { useCatchingUp } from '../../../system/live/use-catching-up.ts';
import { HeartbeatSetting } from '../settings/heartbeat-setting.tsx';

interface ThreadHeartbeatProps {
  readonly thread: { readonly threadID: string; readonly heartbeatMinutes: number | null };
}

export function ThreadHeartbeat(props: ThreadHeartbeatProps): ReactNode {
  const thread = props.thread;
  const queryClient = useQueryClient();
  const press = usePress('conversation.set-heartbeat', thread);
  const isCatchingUp = useCatchingUp('conversation.read-thread');

  return (
    <HeartbeatSetting
      isCatchingUp={isCatchingUp}
      minutes={thread.heartbeatMinutes}
      waitingForPress={<PressWait press={press} />}
      writeHeartbeat={async (minutes) => {
        try {
          await runOperation(press, { threadID: thread.threadID, minutes });
        } finally {
          await readAgain(queryClient, [
            ...buildOperationKey('conversation.read-thread'),
            thread.threadID,
          ]);
        }
      }}
    />
  );
}
