import type { ReactNode } from 'react';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import type { Participant } from './types.ts';

interface ThreadParticipantsProps {
  readonly id: string;
  readonly participants: readonly Participant[];
  readonly names: ReadonlyMap<string, string>;
}

export function ThreadParticipants(props: ThreadParticipantsProps): ReactNode {
  if (props.participants.length === 0) {
    return null;
  }

  return (
    <span id={props.id} className={pageStyles.muted}>
      {props.participants
        .map((participant) => {
          const name = props.names.get(participant.agentID) ?? 'Agent';
          const model = participant.model;

          return model === null ? name : `${name} · ${model}`;
        })
        .join(', ')}
    </span>
  );
}
