import type { ComponentProps, ReactNode } from 'react';
import { PressButton } from '../press-button/press-button.tsx';
import { css } from '../styled-system/css';

const toggleStyles = css({
  _disabled: { cursor: 'not-allowed', opacity: '0.6' },
  alignItems: 'center',
  cursor: 'pointer',
  display: 'flex',
  gap: '3',
  justifyContent: 'space-between',
  minHeight: '44px',
  minWidth: '0',
  overflowWrap: 'anywhere',
  textAlign: 'start',
  width: 'full',
});

const markStyles = css({ color: 'text.muted', flexShrink: 0 });

interface RowToggleProps extends Omit<
  ComponentProps<'button'>,
  'aria-expanded' | 'className' | 'onToggle' | 'style' | 'type'
> {
  readonly isOpen: boolean;
  readonly onToggle: (isOpen: boolean) => void;
}

// The title of a thing that opens in place. It takes its type from what holds it.
export function RowToggle(props: RowToggleProps): ReactNode {
  const { children, isOpen, onToggle, ...buttonProps } = props;

  return (
    <PressButton
      {...buttonProps}
      aria-expanded={isOpen}
      className={toggleStyles}
      onClick={() => {
        onToggle(!isOpen);
      }}
    >
      <span className={css({ minWidth: '0' })}>{children}</span>
      <svg aria-hidden="true" className={markStyles} height="18" viewBox="0 0 18 18" width="18">
        <path
          d={isOpen ? 'M4 11L9 6L14 11' : 'M4 7L9 12L14 7'}
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="2"
        />
      </svg>
    </PressButton>
  );
}
