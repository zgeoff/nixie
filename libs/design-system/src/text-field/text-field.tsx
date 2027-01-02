import type { ComponentProps, ReactNode } from 'react';
import { controlFontStyles } from '../field/control-font-styles.ts';
import { FieldFrame } from '../field/field-frame.tsx';
import type { FieldFrameProps } from '../field/types.ts';

export interface TextFieldProps
  extends FieldFrameProps, Omit<ComponentProps<'input'>, 'children' | 'className' | 'style'> {
  // words, when left out
  readonly font?: 'code' | 'words' | undefined;

  // the unit after the box, such as: minutes
  readonly suffix?: string | undefined;
}

export function TextField(props: TextFieldProps): ReactNode {
  const { error, font = 'words', hint, label, labelPlacement, suffix, ...inputProps } = props;

  return (
    <FieldFrame
      control={inputProps}
      error={error}
      hint={hint}
      label={label}
      labelPlacement={labelPlacement}
      suffix={suffix}
    >
      {(control) => <input {...inputProps} {...control} className={controlFontStyles({ font })} />}
    </FieldFrame>
  );
}
