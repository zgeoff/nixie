import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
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
  readonly placeholder: string;

  // What the agent gets while nothing is chosen.
  readonly usual: string;
  readonly label: string;
  readonly value: string | undefined;
  readonly onChange: (value: string | undefined) => void;
}

export function AgentAccessField(props: AgentAccessFieldProps): ReactNode {
  const hintID = useId();
  const [draft, setDraft] = useState('');
  const choose = `Choose ${props.label.toLowerCase()}`;

  return (
    <div className={css({ display: 'grid', gap: '1', minWidth: '0' })}>
      <label
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '3',
          cursor: 'pointer',
          minHeight: '11',
          textStyle: 'menuGroup',
        })}
      >
        <TickBox
          aria-describedby={props.value === undefined ? hintID : undefined}
          label={choose}
          isTicked={props.value !== undefined}
          onTick={(checked) => {
            if (!checked && props.value !== undefined) {
              setDraft(props.value);
            }

            const next = checked ? draft : undefined;

            props.onChange(next);
          }}
        />
        {choose}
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
              placeholder={props.placeholder}
              rows={3}
              value={props.value}
            />
          </label>
          <p className={pageStyles.muted} id={hintID}>
            {props.instruction}
          </p>
        </>
      )}
    </div>
  );
}
