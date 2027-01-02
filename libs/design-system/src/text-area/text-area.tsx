import type { ComponentProps, ReactNode } from 'react';
import { FieldFrame } from '../field/field-frame.tsx';
import type { FieldFrameProps } from '../field/types.ts';
import { cva } from '../styled-system/css';

export interface TextAreaProps
  extends FieldFrameProps, Omit<ComponentProps<'textarea'>, 'children' | 'className' | 'style'> {
  // words, when left out
  readonly font?: 'code' | 'words' | undefined;
  readonly growsWithContent?: boolean | undefined;
}

const areaStyles = cva({
  base: { lineHeight: '1.5', resize: 'vertical', scrollbarWidth: 'thin' },
  variants: {
    font: {
      // The frame sets the words face on every control, so the code face needs the stronger selector.
      code: { '&&&': { fontFamily: 'mono', fontSize: { base: '14px', _touch: '16px' } } },
      words: {},
    },
    grows: { true: { fieldSizing: 'content', maxHeight: '60dvh' }, false: {} },
  },
});

export function TextArea(props: TextAreaProps): ReactNode {
  const {
    error,
    font = 'words',
    growsWithContent,
    hint,
    label,
    labelPlacement,
    ...areaProps
  } = props;

  return (
    <FieldFrame
      control={areaProps}
      error={error}
      hint={hint}
      label={label}
      labelPlacement={labelPlacement}
    >
      {(control) => (
        <textarea
          {...areaProps}
          {...control}
          className={areaStyles({ font, grows: growsWithContent === true })}
        />
      )}
    </FieldFrame>
  );
}
