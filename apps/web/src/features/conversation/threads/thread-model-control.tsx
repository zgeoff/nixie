import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { ThreadModelPicker } from '../../../system/modules/thread-model-picker.tsx';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import type { Participant } from './types.ts';

interface ThreadModelControlProps {
  readonly participant: Participant;
  readonly name: string;
  readonly defaultModel: string | null | undefined;
  readonly onChanged: () => Promise<void>;
}

export function ThreadModelControl(props: ThreadModelControlProps): ReactNode {
  const participant = props.participant;
  const press = usePress('conversation.change-model', participant.model);

  const change = useMutation({
    mutationFn: (model: string) =>
      runOperation(press, {
        threadID: participant.threadID,
        agentID: participant.agentID,
        model: model === '' ? null : model,
      }),
    onSuccess: props.onChanged,
  });

  const current = participant.model ?? '';

  return (
    <>
      <ThreadModelPicker
        inline
        label={`Model for ${props.name}`}
        emptyLabel={
          props.defaultModel === null ||
          props.defaultModel === undefined ||
          props.defaultModel === ''
            ? 'Agent’s default'
            : `${props.defaultModel} (default)`
        }
        fallback={
          <span className={pageStyles.muted}>
            {participant.model ?? props.defaultModel ?? 'Default model'}
          </span>
        }
        agentID={participant.agentID}
        model={change.isPending ? change.variables : current}
        disabled={change.isPending}
        onChange={(model) => {
          if (model !== current && !change.isPending) {
            change.mutate(model);
          }
        }}
      />
      {change.isError ? (
        <p role="alert">{describePressError('The model did not change.', change.error)}</p>
      ) : null}
      <PressWait press={press} />
    </>
  );
}
