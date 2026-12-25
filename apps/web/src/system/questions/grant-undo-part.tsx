import { useQuery } from '@tanstack/react-query';
import type { ComponentType, ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import type { GrantUndoProps } from '../modules/types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { canHaveRun } from './can-have-run.ts';
import type { CardOutcome } from './pick-question-cards.ts';

export interface GrantUndoPartProps {
  readonly actionID: string;
  readonly outcome: CardOutcome | null;
  readonly GrantUndo: ComponentType<GrantUndoProps>;
}

// The way back from a card that gave rules, wherever its yes came from. This page knows how its own
// answer ended, and asks nixie about any other.
export function GrantUndoPart(props: GrantUndoPartProps): ReactNode {
  if (!canHaveRun(props.outcome)) {
    return null;
  }

  return props.outcome?.kind === 'answered' ? (
    <props.GrantUndo grantActionID={props.actionID} />
  ) : (
    <DoneGrantUndo {...props} />
  );
}

function DoneGrantUndo(props: GrantUndoPartProps): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'kernel.result', { actionID: props.actionID }));

  return read.data?.result?.kind === 'done' ? (
    <props.GrantUndo grantActionID={props.actionID} />
  ) : null;
}
