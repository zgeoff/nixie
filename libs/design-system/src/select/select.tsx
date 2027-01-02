import type { ComponentProps, ReactNode } from 'react';
import { FieldFrame } from '../field/field-frame.tsx';
import type { FieldFrameProps } from '../field/types.ts';

export interface SelectProps
  extends FieldFrameProps, Omit<ComponentProps<'select'>, 'className' | 'style'> {
  // a saved value that is no longer offered, shown first and disabled
  readonly missingOption?: { readonly value: string; readonly label: string } | undefined;
}

export function Select(props: SelectProps): ReactNode {
  const { children, error, hint, label, labelPlacement, missingOption, ...selectProps } = props;

  return (
    <FieldFrame
      control={selectProps}
      error={error}
      hint={hint}
      label={label}
      labelPlacement={labelPlacement}
    >
      {(control) => (
        <select {...selectProps} {...control}>
          {missingOption === undefined ? null : (
            <option disabled value={missingOption.value}>
              {missingOption.label}
            </option>
          )}
          {children}
        </select>
      )}
    </FieldFrame>
  );
}
