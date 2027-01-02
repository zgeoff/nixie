import type { OutputOf } from '@heynixie/contract';
import { ConfirmDialog, Loading } from '@heynixie/design-system';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode, RefObject } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { PressError } from '../../../system/act/press-error.tsx';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { Participant } from './types.ts';

interface RemoveThreadAgentProps {
  readonly participant: Participant;
  readonly name: string;
  readonly membershipVersion: number;
  readonly onChanged: () => Promise<void>;
  readonly onClose: () => void;

  // takes the focus once the button that opened this is gone
  readonly returnFocusTo: RefObject<HTMLButtonElement | null>;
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
    <ConfirmDialog
      cancelLabel={`Keep ${props.name}`}
      confirmLabel={`Remove ${props.name}`}
      heading={`Remove ${props.name} from this thread?`}
      isDisabled={preview.isError || preview.data === undefined}
      isPending={isChecking || remove.isPending}
      onCancel={props.onClose}
      onConfirm={() => void confirm()}
      returnFocusTo={props.returnFocusTo}
      status={
        <>
          {hasChanged ? (
            <p role="status">Pending work changed. Read it again before you remove {props.name}.</p>
          ) : null}
          <PressError error={remove.error}>The agent was not removed.</PressError>
          <PressWait press={press} />
        </>
      }
    >
      <p>{props.name} stops work in this thread. Their messages stay.</p>
      {preview.isPending ? <Loading>Reading pending work…</Loading> : null}
      <ReadProblem read={preview}>Pending work did not load.</ReadProblem>
      {preview.data === undefined ? null : (
        <p>
          {preview.data.pendingActions} pending{' '}
          {preview.data.pendingActions === 1 ? 'action' : 'actions'}
        </p>
      )}
      {preview.data === undefined || preview.data.stoppedTriggers.length === 0 ? null : (
        <ul aria-label="Triggers to stop">
          {preview.data.stoppedTriggers.map((trigger) => (
            <li key={trigger.triggerID}>Trigger to stop: {trigger.note ?? 'no note'}</li>
          ))}
        </ul>
      )}
    </ConfirmDialog>
  );
}

function toTriggerKey(preview: OutputOf<'conversation.read-removal-preview'>): string {
  return preview.stoppedTriggers.map((trigger) => trigger.triggerID).join(',');
}
