import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  buildOperationKey,
  buildOperationQuery,
} from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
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

  if (read.data === undefined) {
    return (
      <p role="alert">
        The thread settings did not load. {describeRequestError(read.error)}{' '}
        <button
          className={pageStyles.button}
          onClick={() => {
            void read.refetch();
          }}
          type="button"
        >
          Load them again
        </button>
      </p>
    );
  }

  return (
    <WakeLimitSetting
      isCatchingUp={isCatchingUp}
      limit={read.data}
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
