import type { Tone } from '@heynixie/design-system';
import { Dot, Row, RowToggle } from '@heynixie/design-system';
import type { ReactNode } from 'react';

interface EvidenceRowProps {
  readonly title: string;

  // what a screen reader says, when the title alone does not tell what opens
  readonly label?: string;
  readonly tone: Tone;
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}

// One part of what went into a reply, which opens in place.
export function EvidenceRow(props: EvidenceRowProps): ReactNode {
  return (
    <Row
      lead={<Dot tone={props.tone} />}
      linkArea="row"
      title={
        <RowToggle aria-label={props.label} isOpen={props.isOpen} onToggle={props.onToggle}>
          {props.title}
        </RowToggle>
      }
      titleLevel={3}
    >
      {props.isOpen && props.children}
    </Row>
  );
}
