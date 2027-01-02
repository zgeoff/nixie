import { Loading } from '@heynixie/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  buildOperationKey,
  buildOperationQuery,
} from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { useCatchingUp } from '../../../system/live/use-catching-up.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { WakeLimitSetting } from './wake-limit-setting.tsx';

export function ThreadSettings(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const read = useQuery(buildOperationQuery(nixie, 'conversation.read-wake-limit', {}));
  const press = usePress('conversation.set-wake-limit', read.data);
  const isCatchingUp = useCatchingUp('conversation.read-wake-limit');

  if (read.isPending) {
    return <Loading>Loading thread settings…</Loading>;
  }

  const failure = read.isError ? (
    <ReadProblem read={read}>The thread settings did not load.</ReadProblem>
  ) : null;

  if (read.data === undefined) {
    return failure;
  }

  return (
    <WakeLimitSetting
      isCatchingUp={isCatchingUp}
      limit={read.data}
      readFailure={failure}
      waitingForPress={<PressWait press={press} />}
      writeLimit={async (times) => {
        try {
          await runOperation(press, { times });
        } finally {
          await queryClient.invalidateQueries({
            queryKey: buildOperationKey('conversation.read-wake-limit'),
          });
        }
      }}
    />
  );
}
