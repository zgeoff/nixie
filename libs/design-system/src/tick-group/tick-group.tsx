import type { ReactNode } from 'react';
import { useId } from 'react';
import { errorWordsStyles } from '../field/error-words-styles.ts';
import { css } from '../styled-system/css';
import { TickGroupContext } from './tick-group-context.ts';

export interface TickGroupProps {
  readonly legend: string;
  readonly hint?: ReactNode;
  readonly error?: string | undefined;
  readonly children: ReactNode;
}

const group = css({ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '0' });

const rows = css({
  columnGap: '4',
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 12rem), 1fr))',
  minWidth: '0',
});

// Tick rows that answer one question, side by side when they fit.
export function TickGroup(props: TickGroupProps): ReactNode {
  const error = props.error;
  const hint = props.hint;
  const id = useId();
  const hasHint = hint !== undefined && hint !== null;
  const hintID = hasHint ? `${id}-hint` : undefined;
  const errorID = error === undefined ? undefined : `${id}-error`;

  return (
    <fieldset
      className={group}
      aria-describedby={[hintID, errorID].filter(Boolean).join(' ') || undefined}
    >
      <legend className={css({ textStyle: 'menuGroup' })}>{props.legend}</legend>
      {hasHint ? (
        <div id={hintID} className={css({ color: 'text.muted', textStyle: 'note' })}>
          {hint}
        </div>
      ) : null}
      <div className={rows}>
        <TickGroupContext value={error !== undefined}>{props.children}</TickGroupContext>
      </div>
      {error === undefined ? null : (
        <p className={errorWordsStyles} id={errorID} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
