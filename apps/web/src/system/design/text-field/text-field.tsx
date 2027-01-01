import type { ComponentProps, ReactNode } from 'react';
import { useId } from 'react';
import { css } from '../../../styled-system/css';

interface TextFieldProps extends Omit<ComponentProps<'input'>, 'children'> {
  readonly label: string;
  readonly hint?: ReactNode;
  readonly error?: string;
}

const field = css({
  display: 'flex',
  flexDirection: 'column',
  minWidth: '0',
  maxWidth: 'full',
  gap: '6px',
  overflowWrap: 'anywhere',
  '& > label': {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    textStyle: 'menuGroup',
    minWidth: '0',
  },
  '& input': { width: 'full', fontWeight: 'normal', fontFamily: 'words' },
});

export function TextField(props: TextFieldProps): ReactNode {
  const { label, hint, error, ...input } = props;
  const id = useId();
  const hintID = hint === undefined ? undefined : `${id}-hint`;
  const errorID = error === undefined ? undefined : `${id}-error`;
  const describedBy = [input['aria-describedby'], hintID, errorID].filter(Boolean).join(' ');

  return (
    <div data-field="" className={field}>
      <label>
        {label}
        <input
          {...input}
          aria-describedby={describedBy || undefined}
          aria-invalid={error === undefined ? input['aria-invalid'] : true}
        />
      </label>
      {hint === undefined ? null : (
        <span id={hintID} className={css({ textStyle: 'note', color: 'text.muted' })}>
          {hint}
        </span>
      )}
      {error === undefined ? null : (
        <span
          id={errorID}
          role="alert"
          className={css({
            textStyle: 'noteStrong',
            borderInlineStartWidth: '4px',
            borderColor: 'bright.pink',
            paddingInlineStart: '2',
          })}
        >
          {error}
        </span>
      )}
    </div>
  );
}
