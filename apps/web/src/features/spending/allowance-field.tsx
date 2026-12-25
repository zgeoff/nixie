import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatAmount } from './format-amount.ts';
import { parseDollars } from './parse-dollars.ts';
import type { Period, Shown, ShownTool } from './types.ts';
import { useSpendingChange } from './use-spending-change.ts';

export interface AllowanceFieldProps {
  readonly tool: ShownTool;
  readonly period: Period;

  // The period that runs now, such as "This week", and the period in words, such as "week".
  readonly label: string;
  readonly each: string;
  readonly shown: Shown;
}

const styles = {
  row: css({ display: 'flex', flexDirection: 'column', gap: '1' }),
  bar: css({ height: '2', width: 'full' }),
  field: css({
    backgroundColor: 'surface',
    borderColor: 'borderStrong',
    borderWidth: '1px',
    minHeight: '9',
    padding: '1',
    width: '7rem',
  }),
};

// What a tool used of one allowance, with the field that changes it. An empty field goes back to the
// amount that the app starts the tool with.
export function AllowanceField(props: AllowanceFieldProps): ReactNode {
  const tool = props.tool;
  const used = tool.used[props.period];
  const allowance = tool.allowances[props.period];
  const saved = allowance === null ? '' : String(allowance);
  const id = useId();
  const [draft, setDraft] = useState(saved);
  const [isRefused, setRefused] = useState(false);
  const saving = useSpendingChange(allowance);

  return (
    <form
      aria-label={`${tool.label}, a ${props.each}`}
      className={styles.row}
      onSubmit={(event) => {
        event.preventDefault();

        const isEmpty = draft.trim() === '';
        const dollars = isEmpty ? null : parseDollars(draft);

        setRefused(!isEmpty && dollars === null);

        if (isEmpty || dollars !== null) {
          saving.mutate(
            { tool: tool.tool, period: props.period, dollars },
            {
              // An allowance that was the app's already stays the same, so the field shows it again.
              onSuccess: () => {
                if (isEmpty) {
                  setDraft(saved);
                }
              },
            },
          );
        }
      }}
    >
      <p>
        {props.label}: {formatAmount(used, props.shown)}
        {allowance === null ? ', no limit' : ` of ${formatAmount(allowance, props.shown)}`}
      </p>
      {allowance === null ? null : (
        <meter
          aria-label={`${tool.label}, ${props.label.toLowerCase()}`}
          className={styles.bar}
          max={allowance}
          min={0}
          value={Math.min(used, allowance)}
        />
      )}
      <div className={pageStyles.actions}>
        <label className={pageStyles.check} htmlFor={id}>
          Dollars a {props.each}
        </label>
        <input
          autoComplete="off"
          className={styles.field}
          id={id}
          inputMode="decimal"
          onChange={(event) => {
            setDraft(event.target.value);
            setRefused(false);
          }}
          value={draft}
        />
        <button className={pageStyles.button} disabled={saving.isPending} type="submit">
          Save
        </button>
      </div>
      {isRefused ? (
        <p role="alert">
          Write an amount above 0 in dollars, such as 12.50. Leave the field empty to go back to
          what this app came with.
        </p>
      ) : null}
      <PressWait press={saving.press} />
      {saving.error === null ? null : (
        <p role="alert">{describePressError('The allowance was not changed.', saving.error)}</p>
      )}
    </form>
  );
}
