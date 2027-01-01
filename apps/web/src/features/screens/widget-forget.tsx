import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from '../../system/forget/constants.ts';
import type { ListedWidget } from './types.ts';

export interface WidgetForgetProps {
  readonly widget: ListedWidget;
}

// Erases a retired widget for good, once you saw which instances go with it.
export function WidgetForget(props: WidgetForgetProps): ReactNode {
  const widget = props.widget;
  const press = usePress('screens.forget-widget', widget);
  const [question, setQuestion] = useState<'closed' | 'asking' | 'kept'>('closed');

  const forget = useMutation({
    mutationFn: () =>
      runOperation(press, {
        widgetID: widget.widgetID,
        name: widget.name,
        instanceIDs: widget.instances.map((instance) => instance.instanceID),
      }),
  });

  if (question !== 'asking') {
    return (
      <div>
        <Pressable
          kind="plain"
          size="small"
          autoFocus={question === 'kept'}
          label="Forget"
          onClick={() => {
            setQuestion('asking');
          }}
        />
      </div>
    );
  }

  const names = widget.instances.map((instance) => instance.name);

  return (
    <div
      aria-label={`Forget ${widget.name}`}
      className={css({
        display: 'grid',
        gap: '3',
        padding: '4',
        borderRadius: 'panel',
        backgroundColor: 'bg.needsYou',
      })}
      role="group"
    >
      <span>
        This erases every revision of {widget.name} and its files for good.{' '}
        {names.length === 0 ? null : `These instances go with it: ${names.join(', ')}. `}
        What its pages sent and past messages stay. {BACKUPS_KEEP_FORGOTTEN_TEXT}
      </span>
      <ConfirmButtons
        disabled={forget.isPending}
        pending={forget.isPending}
        onConfirm={() => {
          forget.mutate();
        }}
        onCancel={() => {
          setQuestion('kept');
        }}
        confirmLabel="Forget it for good"
        cancelLabel="Keep it"
      />
      <PressWait press={press} />
      {forget.isError ? (
        <p role="alert">{describePressError(`${widget.name} is still there.`, forget.error)}</p>
      ) : null}
    </div>
  );
}
