import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { readAgain } from '../../../system/act/read-again.ts';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { Disclosure } from '../../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { ThreadModelPicker } from '../../../system/modules/thread-model-picker.tsx';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import type { Participant } from './types.ts';

interface ThreadModelControlProps {
  readonly participant: Participant;
  readonly name?: string | undefined;
}

export function ThreadModelControl(props: ThreadModelControlProps): ReactNode {
  const participant = props.participant;
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const model = selected ?? participant.model ?? '';
  const override = model === '' ? null : model;
  const canSave = override !== participant.model;
  const press = usePress('conversation.change-model', participant.model);

  const change = useMutation({
    mutationFn: () =>
      runOperation(press, {
        threadID: participant.threadID,
        agentID: participant.agentID,
        model: override,
      }),
    onSuccess: async () => {
      await readAgain(queryClient, [
        ...buildOperationKey('conversation.read-thread'),
        participant.threadID,
      ]);

      await readAgain(queryClient, buildOperationKey('conversation.list'));
      await readAgain(queryClient, buildOperationKey('conversation.find'));

      setSelected(null);
    },
  });

  return (
    <Disclosure
      label={props.name === undefined ? 'Change model' : `Change model for ${props.name}`}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      <form
        className={pageStyles.form}
        onSubmit={(event) => {
          event.preventDefault();

          if (canSave && !change.isPending) {
            change.mutate();
          }
        }}
      >
        {isOpen ? (
          <ThreadModelPicker agentID={participant.agentID} model={model} onChange={setSelected} />
        ) : null}
        <Pressable
          kind="sky"
          size="small"
          label="Use this model"
          disabled={!canSave || change.isPending}
          type="submit"
        />
        {change.isError ? (
          <p role="alert">{describePressError('The model did not change.', change.error)}</p>
        ) : null}
        <PressWait press={press} />
      </form>
    </Disclosure>
  );
}
