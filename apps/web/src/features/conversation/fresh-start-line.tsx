import type { ReactNode } from 'react';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { RuleLine } from './rule-line.tsx';

export interface FreshStartLineProps {
  readonly atMs: number;
}

// Where the user started the conversation fresh. The assistant's turns below it start without the
// messages above.
export function FreshStartLine(props: FreshStartLineProps): ReactNode {
  return (
    <RuleLine label="fresh start">
      Started fresh at <ShownTime atMs={props.atMs} />
    </RuleLine>
  );
}
