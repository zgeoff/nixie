import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { TickBox } from '../tick-box/tick-box.tsx';

const layoutStyles = css({
  alignItems: 'center',
  columnGap: '12px',
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr)',
  minHeight: '44px',
});

const titleStyles = css({
  alignItems: 'center',
  display: 'flex',
  justifyContent: 'space-between',
  gap: '12px',
  textStyle: 'waitingTitle',
  textAlign: 'start',
  overflowWrap: 'anywhere',
  gridColumn: '2',
  minHeight: '44px',
  width: 'full',
  cursor: 'pointer',
});

interface ApprovalBarProps {
  readonly title: string;
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  readonly selection?: {
    readonly isSelected: boolean;
    readonly isDisabled: boolean;
    readonly onSelect: (selected: boolean) => void;
  };
}

export function ApprovalBar(props: ApprovalBarProps): ReactNode {
  const selection = props.selection;

  return (
    <div className={layoutStyles}>
      {selection === undefined ? null : (
        <TickBox
          label={`Select: ${props.title}`}
          disabled={selection.isDisabled}
          isTicked={selection.isSelected}
          onTick={selection.onSelect}
        />
      )}
      <button
        type="button"
        className={titleStyles}
        aria-expanded={props.isOpen}
        onClick={props.onToggle}
      >
        {props.title}
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          aria-hidden="true"
          className={css({ flexShrink: '0' })}
        >
          <path
            d={props.isOpen ? 'M4 11L9 6L14 11' : 'M4 7L9 12L14 7'}
            stroke="currentColor"
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
}
