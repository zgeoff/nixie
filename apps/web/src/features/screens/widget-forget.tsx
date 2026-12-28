import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ListedWidget } from './types.ts';

export interface WidgetForgetProps {
  readonly widget: ListedWidget;
}

// Erases a retired widget for good, once you saw which instances go with it.
export function WidgetForget(props: WidgetForgetProps): ReactNode {
  const widget = props.widget;
  const press = usePress('screens.forget-widget', widget);
  const [isAsking, setAsking] = useState(false);

  const forget = useMutation({
    mutationFn: () =>
      runOperation(press, {
        widgetID: widget.widgetID,
        name: widget.name,
        instanceIDs: widget.instances.map((instance) => instance.instanceID),
      }),
  });

  if (!isAsking) {
    return (
      <button
        className={pageStyles.button}
        onClick={() => {
          setAsking(true);
        }}
        type="button"
      >
        Forget
      </button>
    );
  }

  const names = widget.instances.map((instance) => instance.name);

  return (
    <div aria-label={`Forget ${widget.name}`} className={pageStyles.confirmation} role="group">
      <span>
        This erases every revision of {widget.name} and its files for good.{' '}
        {names.length === 0 ? null : `These instances go with it: ${names.join(', ')}. `}
        What its pages sent and past messages stay. {BACKUPS_KEEP_FORGOTTEN_TEXT}
      </span>
      <button
        disabled={forget.isPending}
        onClick={() => {
          forget.mutate();
        }}
        type="button"
      >
        Forget it for good
      </button>
      <button
        disabled={forget.isPending}
        onClick={() => {
          setAsking(false);
        }}
        type="button"
      >
        Keep it
      </button>
      <PressWait press={press} />
      {forget.isError ? (
        <p role="alert">{describePressError(`${widget.name} is still there.`, forget.error)}</p>
      ) : null}
    </div>
  );
}
