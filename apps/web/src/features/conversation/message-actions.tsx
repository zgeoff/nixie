import type { ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { css } from '../../styled-system/css';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';

export interface MessageActionsProps {
  readonly atMs: number;
  readonly disabled: boolean;
  readonly onForget: () => void;
  readonly original?:
    | { readonly isShown: boolean; readonly onChange: (show: boolean) => void }
    | undefined;
}

const footer = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  textStyle: 'replySummary',
  scrollMarginBottom: '3rem',
  color: 'text.muted',
});

export function MessageActions(props: MessageActionsProps): ReactNode {
  const at = new Date(props.atMs);

  const original = props.original;
  const anchor = useRef<HTMLDivElement>(null);
  const showingOriginal = original?.isShown;
  const previous = useRef(showingOriginal);

  useLayoutEffect(() => {
    if (previous.current !== showingOriginal) {
      previous.current = showingOriginal;
      anchor.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [showingOriginal]);

  const forget = { label: 'Forget', onSelect: props.onForget, disabled: props.disabled };

  const items =
    original === undefined
      ? [forget]
      : [
          {
            label: original.isShown ? 'Show formatted' : 'Show original',
            onSelect: () => {
              original.onChange(!original.isShown);
            },
          },
          forget,
        ];

  return (
    <div className={footer} ref={anchor}>
      <time dateTime={at.toISOString()} title={at.toLocaleString()}>
        {at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
      </time>
      <ActionMenu label="Message actions" items={items} />
    </div>
  );
}
