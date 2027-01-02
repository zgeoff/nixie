import type { ReactNode } from 'react';
import { css } from '../styled-system/css';

interface RadioProps {
  readonly label: string;

  // the same for each choice of one question
  readonly name: string;
  readonly isPicked: boolean;
  readonly isDisabled?: boolean | undefined;
  readonly onPick: () => void;
}

const choiceStyles = css({
  '&:has(input:disabled)': { cursor: 'not-allowed', opacity: '0.6' },
  alignItems: 'center',
  cursor: 'pointer',
  display: 'inline-flex',
  gap: '2',
  minHeight: '44px',
  minWidth: '0',
  overflowWrap: 'anywhere',
  position: 'relative',
  textStyle: 'noteStrong',
});

// the real radio, unseen and over the whole choice
const inputStyles = css({
  appearance: 'none',
  cursor: 'inherit',
  height: 'full',
  inset: '0',
  margin: '0',
  outline: 'none',
  position: 'absolute',
  width: 'full',
});

const circleStyles = css({
  'input:checked + &': {
    '& > span': { visibility: 'visible' },
    backgroundColor: 'bright.sky',
    borderColor: 'border.block',
    borderWidth: 'picture',
    boxShadow: 'none',
  },
  'input:is(:focus-visible, [data-focus-visible]) + &': {
    outlineColor: 'border.focus',
    outlineOffset: '3px',
    outlineStyle: 'solid',
    outlineWidth: '3px',
  },
  alignItems: 'center',
  borderColor: 'border.slip',
  borderRadius: 'round',
  borderStyle: 'solid',
  borderWidth: 'thin',
  boxShadow: 'inset 0 0 0 0.75px {colors.border.slip}',
  display: 'flex',
  flexShrink: 0,
  height: '24px',
  justifyContent: 'center',
  pointerEvents: 'none',
  width: '24px',
});

const dotStyles = css({
  backgroundColor: 'text.onBright',
  borderRadius: 'round',
  height: '8px',
  visibility: 'hidden',
  width: '8px',
});

// One choice of a question that takes one answer. Pressing the circle or its words picks it.
export function Radio(props: RadioProps): ReactNode {
  return (
    <label className={choiceStyles}>
      <input
        checked={props.isPicked}
        className={inputStyles}
        disabled={props.isDisabled}
        name={props.name}
        onChange={props.onPick}
        type="radio"
      />
      <span aria-hidden="true" className={circleStyles}>
        <span className={dotStyles} />
      </span>
      {props.label}
    </label>
  );
}
