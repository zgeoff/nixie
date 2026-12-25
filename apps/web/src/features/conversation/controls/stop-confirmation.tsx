import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { readThreadActions } from '../turns/read-thread-actions.ts';
import { collectQueuedSendIDs } from './collect-queued-send-ids.ts';
import { formatStopPreview } from './format-stop-preview.ts';
import { isConversationAction } from './is-conversation-action.ts';

export interface StopConfirmationProps {
  readonly isPending: boolean;

  // gets the queued sends that the question listed
  readonly onConfirm: (sendIDs: readonly string[]) => void;
  readonly onKeep: () => void;
}

const group = css({ display: 'flex', flexDirection: 'column', gap: '2' });
const buttons = css({ display: 'flex', gap: '2' });

// Asks before a stop, and lists what it cancels and what has begun.
export function StopConfirmation(props: StopConfirmationProps): ReactNode {
  const nixie = useNixieClient();

  const actions = useQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'open'],
    queryFn: () => readThreadActions(nixie, { state: 'open' }),
    gcTime: 0,
  });

  const records = actions.isError ? undefined : actions.data?.filter(isConversationAction);

  return (
    <div aria-label="Stop the conversation" className={group} role="group">
      {actions.isPending ? <p>Reading the actions the stop cancels…</p> : null}
      {actions.isError ? (
        <p>
          The actions the stop cancels did not load.{' '}
          <button
            onClick={() => {
              void actions.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {records === undefined
        ? null
        : formatStopPreview(records).map((line) => <p key={line}>{line}</p>)}
      <div className={buttons}>
        <button
          className={pageStyles.button}
          disabled={props.isPending || records === undefined}
          onClick={() => {
            props.onConfirm(collectQueuedSendIDs(records ?? []));
          }}
          type="button"
        >
          Stop the conversation
        </button>
        <button
          className={pageStyles.button}
          disabled={props.isPending}
          onClick={props.onKeep}
          type="button"
        >
          Keep it running
        </button>
      </div>
    </div>
  );
}
