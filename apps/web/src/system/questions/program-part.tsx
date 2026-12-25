import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionContents } from '../activity/action-contents.tsx';
import { cardDisclosure } from './card-disclosure.ts';

export interface ProgramPartProps {
  readonly actionID: string;
}

// Loads only while it is open, so a card holds no program until the user asks for it.
export function ProgramPart(props: ProgramPartProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <details
      aria-label="What nixie will run"
      className={cardDisclosure}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      <summary>What nixie will run</summary>
      {isOpen ? <ActionContents actionID={props.actionID} shows="input" /> : null}
    </details>
  );
}
