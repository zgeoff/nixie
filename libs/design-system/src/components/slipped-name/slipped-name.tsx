import { css } from '@heynixie/styled-system';
import type { ReactNode } from 'react';

const rootStyles = css({
  display: 'inline-block',
  flexShrink: 0,
  position: 'relative',
});

const fillStyles = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'block',
  height: 'full',
  left: '6',
  position: 'absolute',
  top: '6',
  width: 'full',
});

const nameStyles = css({
  alignItems: 'center',
  borderColor: 'border.slip',
  borderRadius: 'block',
  borderStyle: 'solid',
  borderWidth: 'thin',
  boxShadow: '[inset 0 0 0 0.75px {colors.border.slip}]',
  display: 'flex',
  gap: '9',
  height: '32',
  paddingLeft: '[13px]',
  paddingRight: '[15px]',
  position: 'relative',
  textStyle: 'menuPlace',
});

interface SlippedNameProps {
  readonly children: ReactNode;
}

// The name of the place the user is in: an outline whose fill has slipped
export function SlippedName(props: SlippedNameProps) {
  return (
    <span className={rootStyles}>
      <span aria-hidden="true" className={fillStyles} />
      <span className={nameStyles}>{props.children}</span>
    </span>
  );
}
