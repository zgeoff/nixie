import type { AriaAttributes, ReactNode } from 'react';
import { useId } from 'react';
import { css, cva } from '../styled-system/css';
import { errorWordsStyles } from './error-words-styles.ts';
import type { FieldFrameProps } from './types.ts';

interface ControlProps {
  readonly id: string;
  readonly 'aria-describedby': string | undefined;
  readonly 'aria-invalid': AriaAttributes['aria-invalid'];
}

interface FrameProps extends FieldFrameProps {
  readonly suffix?: string | undefined;

  // what the caller put on the control itself
  readonly control: {
    readonly id?: string | undefined;
    readonly 'aria-describedby'?: string | undefined;
    readonly 'aria-invalid'?: AriaAttributes['aria-invalid'];
  };
  readonly children: (control: ControlProps) => ReactNode;
}

const frameStyles = cva({
  base: {
    display: 'flex',
    gap: '6px',
    maxWidth: 'full',
    minWidth: '0',
    overflowWrap: 'anywhere',
    '& :is(input, select, textarea)': { fontFamily: 'words', fontWeight: 'normal' },
  },
  variants: {
    labelPlacement: {
      above: { flexDirection: 'column' },
      hidden: { flexDirection: 'column' },
      side: {
        alignItems: 'center',
        columnGap: '12px',
        flexWrap: 'wrap',
        '& > :is([role=alert], [data-hint])': { flexBasis: 'full' },
      },
    },
  },
});

const labelStyles = cva({
  base: { textStyle: 'menuGroup', minWidth: '0' },
  variants: { labelPlacement: { above: {}, hidden: { srOnly: true }, side: {} } },
});

const controlStyles = cva({
  base: { alignItems: 'center', display: 'flex', gap: '8px', minWidth: '0', maxWidth: 'full' },
  variants: {
    labelPlacement: {
      above: { '& > :is(input, select, textarea)': { flex: '1 1 auto', width: 'full' } },
      hidden: { '& > :is(input, select, textarea)': { flex: '1 1 auto', width: 'full' } },
      side: {},
    },
  },
});

// The label, hint and error round one control, linked to it.
export function FieldFrame(props: FrameProps): ReactNode {
  const control = props.control;
  const error = props.error;
  const hint = props.hint;
  const suffix = props.suffix;
  const labelPlacement = props.labelPlacement ?? 'above';
  const ownID = useId();
  const id = control.id ?? ownID;
  const hasHint = hint !== undefined && hint !== null;
  const hintID = hasHint ? `${ownID}-hint` : undefined;
  const errorID = error === undefined ? undefined : `${ownID}-error`;
  const suffixID = suffix === undefined ? undefined : `${ownID}-suffix`;

  const describedBy = [control['aria-describedby'], suffixID, hintID, errorID]
    .filter(Boolean)
    .join(' ');

  return (
    <div data-field="" className={frameStyles({ labelPlacement })}>
      <label className={labelStyles({ labelPlacement })} htmlFor={id}>
        {props.label}
      </label>
      <div className={controlStyles({ labelPlacement })}>
        {props.children({
          id,
          'aria-describedby': describedBy || undefined,
          'aria-invalid': error === undefined ? control['aria-invalid'] : true,
        })}
        {suffix === undefined ? null : (
          <span
            id={suffixID}
            className={css({ color: 'text.muted', flexShrink: 0, textStyle: 'note' })}
          >
            {suffix}
          </span>
        )}
      </div>
      {hasHint ? (
        <div data-hint="" id={hintID} className={css({ color: 'text.muted', textStyle: 'note' })}>
          {hint}
        </div>
      ) : null}
      {error === undefined ? null : (
        <p className={errorWordsStyles} id={errorID} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
