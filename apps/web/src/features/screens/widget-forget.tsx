import type { InputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import type { OpenPress } from '../../system/act/open-presses.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from '../../system/forget/constants.ts';
import type { ListedWidget } from './types.ts';

export interface WidgetForgetProps {
  readonly widget: ListedWidget;
}

interface WidgetQuestion {
  readonly input: InputOf<'screens.forget-widget'>;
  readonly names: readonly string[];
}

// Erases a retired widget for good, once you saw which instances go with it.
export function WidgetForget(props: WidgetForgetProps): ReactNode {
  const widget = props.widget;
  const [presses] = useState(() => new Map<string, OpenPress>());
  const press = usePress('screens.forget-widget', widget.widgetID, presses);
  const [question, setQuestion] = useState<WidgetQuestion | null>(null);
  const client = useQueryClient();

  const forget = useMutation({
    gcTime: 0,
    mutationFn: (input: WidgetQuestion['input']) => runOperation(press, input),
    onSuccess: async (result, input) => {
      setQuestion(null);

      forget.reset();

      const list = { queryKey: buildOperationKey('screens.list-widgets') };

      if (result.kind === 'ran') {
        await client.cancelQueries(list);

        client.setQueriesData<readonly ListedWidget[]>(list, (items) =>
          items?.filter((item) => item.widgetID !== input.widgetID),
        );

        client.removeQueries({
          queryKey: [...buildOperationKey('screens.read-widget'), { widgetID: input.widgetID }],
        });
      }

      void client.invalidateQueries(list);
    },
  });

  const close = () => {
    setQuestion(null);

    forget.reset();
  };

  return (
    <>
      <ActionMenu
        label={`Actions for ${widget.name}`}
        items={[
          {
            label: 'Forget',
            onSelect: () => {
              setQuestion({
                input: {
                  widgetID: widget.widgetID,
                  name: widget.name,
                  instanceIDs: widget.instances.map((instance) => instance.instanceID),
                },
                names: widget.instances.map((instance) => instance.name),
              });
            },
          },
        ]}
      />
      {question === null ? null : (
        <ConfirmationDialog
          heading={`Forget ${question.input.name}?`}
          onDismiss={forget.isPending ? null : close}
        >
          <span>
            This erases every revision of {question.input.name} and its files for good.{' '}
            {question.names.length === 0
              ? null
              : `These instances go with it: ${question.names.join(', ')}. `}
            What its pages sent and past messages stay. {BACKUPS_KEEP_FORGOTTEN_TEXT}
          </span>
          <ConfirmButtons
            disabled={forget.isPending}
            pending={forget.isPending}
            onConfirm={() => {
              forget.mutate(question.input);
            }}
            onCancel={close}
            confirmLabel="Forget it for good"
            cancelLabel="Keep it"
          />
          <PressWait press={press} />
          {forget.isError ? (
            <p role="alert">{describePressError(`${widget.name} is still there.`, forget.error)}</p>
          ) : null}
        </ConfirmationDialog>
      )}
    </>
  );
}
