import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { Participant } from './types.ts';

interface RemoveThreadAgentProps {
  readonly participant: Participant;
  readonly name: string;
  readonly membershipVersion: number;
  readonly onChanged: () => Promise<void>;
  readonly onClose: () => void;
}

export function RemoveThreadAgent(props: RemoveThreadAgentProps): ReactNode {
  const input = {
    threadID: props.participant.threadID,
    membershipID: props.participant.membershipID,
  };

  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [isChecking, setChecking] = useState(false);
  const [hasChanged, setChanged] = useState(false);
  const readOptions = buildOperationQuery(nixie, 'conversation.read-removal-preview', input);

  const preview = useQuery({
    ...readOptions,
    gcTime: 0,
  });

  const press = usePress('conversation.remove-agent', props.membershipVersion);

  const remove = useMutation({
    mutationFn: () => runOperation(press, input),
    onSuccess: async () => {
      await props.onChanged();

      props.onClose();
    },
    onError: props.onChanged,
  });

  const confirm = async (): Promise<void> => {
    const shown = preview.data;

    if (shown === undefined || isChecking || remove.isPending) {
      return;
    }

    setChecking(true);

    const before = queryClient.getQueryState(readOptions.queryKey)?.dataUpdateCount ?? 0;

    const latest = await preview.refetch();

    const after = queryClient.getQueryState(readOptions.queryKey)?.dataUpdateCount ?? 0;

    setChecking(false);

    if (!latest.isSuccess || after <= before) {
      return;
    }

    if (
      shown.pendingActions !== latest.data.pendingActions ||
      toTriggerKey(shown) !== toTriggerKey(latest.data)
    ) {
      setChanged(true);

      return;
    }

    remove.mutate();
  };

  return (
    <div
      aria-label={`Remove ${props.name} from this thread`}
      className={pageStyles.stack}
      role="group"
    >
      <p>
        Removing {props.name} stops their work in this thread. You can still read their messages.
      </p>
      {preview.isPending ? <p role="status">Reading pending work…</p> : null}
      {preview.isError ? (
        <p role="alert">
          {describePressError('Pending work did not load.', preview.error)}{' '}
          <button className={pageStyles.link} onClick={() => void preview.refetch()} type="button">
            Load it again
          </button>
        </p>
      ) : null}
      {preview.data === undefined ? null : (
        <p>
          {preview.data.pendingActions} pending{' '}
          {preview.data.pendingActions === 1 ? 'action' : 'actions'}
        </p>
      )}
      {preview.data === undefined || preview.data.stoppedTriggers.length === 0 ? null : (
        <ul aria-label="Triggers to stop" className={pageStyles.list}>
          {preview.data.stoppedTriggers.map((trigger) => (
            <li key={trigger.triggerID}>Trigger to stop: {trigger.note ?? 'no note'}</li>
          ))}
        </ul>
      )}
      {hasChanged ? (
        <p role="status">Pending work changed. Review it before removing {props.name}.</p>
      ) : null}
      <div className={pageStyles.actions}>
        <Pressable
          kind="pink"
          size="medium"
          label={`Remove ${props.name}`}
          disabled={preview.isError || preview.data === undefined || isChecking || remove.isPending}
          onClick={() => void confirm()}
        />
        <Pressable
          kind="plain"
          size="medium"
          label={`Keep ${props.name}`}
          disabled={isChecking || remove.isPending}
          onClick={props.onClose}
        />
      </div>
      {remove.isError ? (
        <p role="alert">{describePressError('The agent was not removed.', remove.error)}</p>
      ) : null}
      <PressWait press={press} />
    </div>
  );
}

function toTriggerKey(preview: OutputOf<'conversation.read-removal-preview'>): string {
  return preview.stoppedTriggers.map((trigger) => trigger.triggerID).join(',');
}
