import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';

interface CardSelection {
  readonly isSelected: boolean;
  readonly isDisabled: boolean;
  readonly onSelect: (isSelected: boolean) => void;
}

// How a card stands in a list: as one line that opens to the rest.
export interface CardFold {
  readonly isOpen: boolean;
  readonly onToggle: () => void;

  // the checkbox of a card that can be approved with others. Left out for any other card.
  readonly selection?: CardSelection;
}

export interface CardLineProps {
  readonly sentence: string;
  readonly fold: CardFold;
}

const line = css({ alignItems: 'center', display: 'flex', gap: '3', minWidth: '0' });

const opener = css({
  cursor: 'pointer',
  flexGrow: '1',
  fontWeight: 'semibold',
  minHeight: '11',
  minWidth: '0',
  overflowWrap: 'anywhere',
  textAlign: 'start',
});

export function CardLine(props: CardLineProps): ReactNode {
  const selection = props.fold.selection;

  return (
    <div className={line}>
      {selection === undefined ? null : (
        <input
          aria-label={`Select: ${props.sentence}`}
          checked={selection.isSelected}
          disabled={selection.isDisabled}
          onChange={(event) => {
            selection.onSelect(event.target.checked);
          }}
          type="checkbox"
        />
      )}
      <button
        aria-expanded={props.fold.isOpen}
        className={opener}
        onClick={props.fold.onToggle}
        type="button"
      >
        {props.sentence}
      </button>
    </div>
  );
}
