import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionContents } from '../activity/action-contents.tsx';
import { Disclosure } from '../design/disclosure/disclosure.tsx';
import { cardDisclosure } from './card-disclosure.ts';

export interface ProgramPartProps {
  readonly actionID: string;
}

// Loads only while it is open, so a card holds no program until the user asks for it.
export function ProgramPart(props: ProgramPartProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <Disclosure
      label="What nixie will run"
      aria-label="What nixie will run"
      className={cardDisclosure}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      {isOpen ? <ActionContents actionID={props.actionID} shows="input" /> : null}
    </Disclosure>
  );
}
