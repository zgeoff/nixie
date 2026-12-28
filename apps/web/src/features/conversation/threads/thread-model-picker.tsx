import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { readAgain } from '../../../system/act/read-again.ts';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { useModelChoices } from '../../../system/modules/use-model-choices.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import type { ThreadHistoryPage } from './types.ts';

export interface ThreadModelPickerProps {
  readonly threadID: string;
  readonly agentID: string;

  // null for the agent's own choice
  readonly model: ThreadHistoryPage['model'];
}

// Changes the model of this thread's agent here, from its next turn. It shows nothing while no module
// offers a model.
export function ThreadModelPicker(props: ThreadModelPickerProps): ReactNode {
  const queryClient = useQueryClient();
  const choices = useModelChoices();
  const change = usePress('conversation.change-model', props.model);

  const sent = useMutation({
    mutationFn: (model: NonNullable<ThreadHistoryPage['model']>) =>
      runOperation(change, { threadID: props.threadID, agentID: props.agentID, model }),
    onSettled: () => readAgain(queryClient, buildOperationKey('conversation.history')),
  });

  if (choices.length === 0) {
    return null;
  }

  const chosen = choices.findIndex(
    (choice) => choice.provider === props.model?.provider && choice.model === props.model.model,
  );

  return (
    <div className={pageStyles.actions}>
      <label className={pageStyles.check}>
        Model
        <select
          disabled={sent.isPending}
          onChange={(event) => {
            const picked = choices[Number(event.target.value)];

            if (picked !== undefined) {
              sent.mutate({ provider: picked.provider, model: picked.model });
            }
          }}
          value={String(chosen)}
        >
          {chosen === -1 ? (
            <option disabled value="-1">
              {props.model === null ? 'The usual model' : props.model.model}
            </option>
          ) : null}
          {choices.map((choice, index) => (
            <option key={`${choice.provider}/${choice.model}`} value={String(index)}>
              {choice.name}
            </option>
          ))}
        </select>
      </label>
      {sent.isSuccess ? (
        <span className={pageStyles.muted} role="status">
          Applies from the next turn.
        </span>
      ) : null}
      <PressWait press={change} />
      {sent.isError ? (
        <p role="alert">{describePressError('The model did not change.', sent.error)}</p>
      ) : null}
    </div>
  );
}
