import type { ReactNode } from 'react';
import { useState } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface CodingConfirmationProps {
  // the button that opens the question, such as Stop
  readonly label: string;

  // names the group, such as: Stop this session
  readonly groupLabel: string;
  readonly question: string;

  // the button that keeps things as they are
  readonly keepLabel: string;

  // the button that goes ahead, given what closes the question
  readonly children: (onDone: () => void) => ReactNode;
}

// Asks on a first press, and goes ahead on a second.
export function CodingConfirmation(props: CodingConfirmationProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  if (!isOpen) {
    return (
      <Pressable
        kind="plain"
        size="medium"
        label={props.label}
        onClick={() => {
          setOpen(true);
        }}
      />
    );
  }

  const onClosed = () => {
    setOpen(false);
  };

  return (
    <div aria-label={props.groupLabel} className={pageStyles.actions} role="group">
      <span>{props.question}</span>
      {props.children(onClosed)}
      <Pressable kind="plain" size="medium" label={props.keepLabel} onClick={onClosed} />
    </div>
  );
}
