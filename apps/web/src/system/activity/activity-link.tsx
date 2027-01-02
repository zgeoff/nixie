import type { ReactNode } from 'react';
import { InlineLink } from '../links/inline-link.ts';

export interface ActivityLinkProps {
  readonly actionID: string;
  readonly children: string;
}

// Opens the action in the timeline.
export function ActivityLink(props: ActivityLinkProps): ReactNode {
  return (
    <InlineLink search={{ action: props.actionID }} to="/activity">
      {props.children}
    </InlineLink>
  );
}
