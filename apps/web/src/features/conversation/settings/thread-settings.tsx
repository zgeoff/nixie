import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  buildOperationKey,
  buildOperationQuery,
} from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { useCatchingUp } from '../../../system/live/use-catching-up.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { WakeLimitSetting } from './wake-limit-setting.tsx';

export function ThreadSettings(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const read = useQuery(buildOperationQuery(nixie, 'conversation.read-wake-limit', {}));
  const press = usePress('conversation.set-wake-limit', read.data);
  const isCatchingUp = useCatchingUp('conversation.read-wake-limit');

  if (read.isPending) {
    return <p role="status">Loading thread settings…</p>;
  }

  const failure = read.isError ? (
    <div className={pageStyles.stack} role="alert">
      <p>The thread settings did not load. {describeRequestError(read.error)}</p>
      <div className={pageStyles.actions}>
        <Pressable
          kind="plain"
          size="medium"
          disabled={read.isFetching}
          label={read.isFetching ? 'Loading…' : 'Load them again'}
          onClick={() => {
            void read.refetch();
          }}
        />
      </div>
    </div>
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
