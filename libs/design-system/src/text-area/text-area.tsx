import type { ComponentProps, ReactNode } from 'react';
import { controlFontStyles } from '../field/control-font-styles.ts';
import { FieldFrame } from '../field/field-frame.tsx';
import type { FieldFrameProps } from '../field/types.ts';
import { cva, cx } from '../styled-system/css';

export interface TextAreaProps
  extends FieldFrameProps, Omit<ComponentProps<'textarea'>, 'children' | 'className' | 'style'> {
  // words, when left out
  readonly font?: 'code' | 'words' | undefined;
  readonly growsWithContent?: boolean | undefined;
}

const areaStyles = cva({
  base: { lineHeight: '1.5', resize: 'vertical', scrollbarWidth: 'thin' },
  variants: {
    grows: { true: { fieldSizing: 'content', maxHeight: '60dvh' }, false: {} },
  },
});

export function TextArea(props: TextAreaProps): ReactNode {
  const isGrowing = props.growsWithContent === true;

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
          className={cx(areaStyles({ grows: isGrowing }), controlFontStyles({ font }))}
          style={isGrowing ? { minHeight: pickMinHeight(areaProps.rows) } : undefined}
        />
      )}
    </FieldFrame>
  );
}

// A field that takes its height from its words ignores its rows, so it starts from them here: the lines,
// then the padding and the border, and no less than a finger needs.
function pickMinHeight(rows = 1): string {
  return `max(44px, calc(${String(rows)}lh + 1rem + 3px))`;
}
