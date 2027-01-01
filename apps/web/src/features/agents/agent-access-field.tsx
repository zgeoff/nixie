import type { ReactNode } from 'react';
import { useId } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';

const field = css({
  backgroundColor: 'surface',
  borderColor: 'border.slip',
  borderWidth: 'thin',
  borderRadius: 'panelField',
  textStyle: 'field',
  fontSize: '16px',
  paddingBlock: '11px',
  paddingInline: '14px',
  minWidth: '0',
  width: 'full',
});

const label = css({
  display: 'flex',
  flexDirection: 'column',
  textStyle: 'noteStrong',
  gap: '7px',
  minWidth: '0',
});

interface AgentAccessFieldProps {
  readonly instruction: string;

  // What the agent gets while nothing is chosen.
  readonly usual: string;
  readonly label: string;
  readonly value: string | undefined;

  // The saved list, which comes back when you tick the box again.
  readonly saved?: string | undefined;
  readonly onChange: (value: string | undefined) => void;
}

export function AgentAccessField(props: AgentAccessFieldProps): ReactNode {
  const hintID = useId();

  return (
    <>
      <label className={pageStyles.check}>
        <input
          aria-describedby={props.value === undefined ? hintID : undefined}
          checked={props.value !== undefined}
          onChange={(event) => {
            const value = event.target.checked ? (props.saved ?? '') : undefined;

            props.onChange(value);
          }}
          type="checkbox"
        />
        Choose {props.label.toLowerCase()}
      </label>
      {props.value === undefined ? (
        <p className={pageStyles.muted} id={hintID}>
          {props.usual}
        </p>
      ) : (
        <>
          <label className={label}>
            {props.label}
            <textarea
              aria-describedby={hintID}
              className={field}
              onChange={(event) => {
                props.onChange(event.target.value);
              }}
              placeholder="One per line"
              rows={2}
              value={props.value}
            />
          </label>
          <p className={pageStyles.muted} id={hintID}>
            {props.instruction}
          </p>
        </>
      )}
    </>
  );
}
