import type { ReactNode } from 'react';
import { ApprovalBar } from '../design/approval-bar/approval-bar.tsx';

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

export function CardLine(props: CardLineProps): ReactNode {
  return <ApprovalBar {...props.fold} title={props.sentence} />;
}
