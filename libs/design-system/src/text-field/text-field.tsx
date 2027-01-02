import type { ComponentProps, ReactNode } from 'react';
import { FieldFrame } from '../field/field-frame.tsx';
import type { FieldFrameProps } from '../field/types.ts';

export interface TextFieldProps
  extends FieldFrameProps, Omit<ComponentProps<'input'>, 'children' | 'className' | 'style'> {
  // the unit after the box, such as: minutes
  readonly suffix?: string | undefined;
}

export function TextField(props: TextFieldProps): ReactNode {
  const { error, hint, label, labelPlacement, suffix, ...inputProps } = props;

  return (
    <FieldFrame
      control={inputProps}
      error={error}
      hint={hint}
      label={label}
      labelPlacement={labelPlacement}
      suffix={suffix}
    >
      {(control) => <input {...inputProps} {...control} />}
    </FieldFrame>
  );
}
