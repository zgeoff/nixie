import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';

const rootStyles = css({
  display: 'inline-block',
  '&[data-inactive] > span:first-child': { visibility: 'hidden' },
  '&[data-inactive] > span:last-child': { borderColor: 'transparent', boxShadow: 'none' },
  flexShrink: 0,
  position: 'relative',
});

const fillStyles = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'block',
  height: 'full',
  left: { base: '3px', md: '6px' },
  position: 'absolute',
  top: { base: '3px', md: '6px' },
  width: 'full',
});

const nameStyles = css({
  alignItems: 'center',
  borderColor: 'border.slip',
  borderRadius: 'block',
  borderStyle: 'solid',
  borderWidth: 'thin',
  boxShadow: 'inset 0 0 0 0.75px {colors.border.slip}',
  display: 'flex',
  gap: { base: '2px', md: '9px' },
  flexDirection: { base: 'column', md: 'row' },
  justifyContent: 'center',
  height: { base: '46px', md: '32px' },
  paddingLeft: { base: '3px', md: '8px', lg: '13px' },
  paddingRight: { base: '3px', md: '8px', lg: '15px' },
  position: 'relative',
  textStyle: { md: 'menuPlace' },
});

interface SlippedNameProps {
  readonly children: ReactNode;
  readonly active: boolean;
}

// The name of the place the user is in: an outline whose fill has slipped
export function SlippedName(props: SlippedNameProps) {
  return (
    <span data-inactive={props.active ? undefined : true} className={rootStyles}>
      <span aria-hidden="true" className={fillStyles} />
      <span className={nameStyles}>{props.children}</span>
    </span>
  );
}
