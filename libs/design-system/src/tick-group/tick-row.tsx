import type { ReactNode } from 'react';
import { use, useId } from 'react';
import { css } from '../styled-system/css';
import { TickBox } from '../tick-box/tick-box.tsx';
import { TickGroupContext } from './tick-group-context.ts';

export interface TickRowProps {
  readonly label: ReactNode;
  readonly detail?: ReactNode;
  readonly isTicked: boolean;
  readonly isDisabled?: boolean | undefined;
  readonly onTick: (isTicked: boolean) => void;
}

const row = css({
  alignItems: 'flex-start',
  cursor: 'pointer',
  display: 'flex',
  gap: '12px',
  minHeight: '44px',
  minWidth: '0',
  paddingBlock: '10px',
  '&:has(input:disabled)': { cursor: 'not-allowed', '& > *': { opacity: '0.6' } },
});

const words = css({
  display: 'flex',
  flexDirection: 'column',
  flex: '1 1 0',
  gap: '2px',
  minHeight: '24px',
  minWidth: '0',
  justifyContent: 'center',
  overflowWrap: 'anywhere',
  textStyle: 'menuGroup',
  fontWeight: '500',
});

// A tick box and its words. Pressing either ticks it.
export function TickRow(props: TickRowProps): ReactNode {
  const isInvalid = use(TickGroupContext);
  const id = useId();
  const hasDetail = props.detail !== undefined && props.detail !== null;

  return (
    <label className={row}>
      <TickBox
        aria-describedby={hasDetail ? `${id}-detail` : undefined}
        aria-invalid={isInvalid || undefined}
        aria-labelledby={`${id}-label`}
        disabled={props.isDisabled}
        isTicked={props.isTicked}
        onTick={props.onTick}
      />
      <span className={words}>
        <span id={`${id}-label`}>{props.label}</span>
        {hasDetail ? (
          <span id={`${id}-detail`} className={css({ color: 'text.muted', textStyle: 'note' })}>
            {props.detail}
          </span>
        ) : null}
      </span>
    </label>
  );
}
