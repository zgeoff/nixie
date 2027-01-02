import type { ReactNode } from 'react';
import { PressLink } from '../../../system/links/press-link.ts';

interface NewThreadLinkProps {
  readonly compact?: boolean;
}

// Keep a real link so you can open a separate tab without losing your place.
export function NewThreadLink(props: NewThreadLinkProps): ReactNode {
  const isCompact = props.compact === true;

  return (
    <PressLink
      icon="add"
      kind="sky"
      label={isCompact ? 'Start a new thread' : 'New thread'}
      shape={isCompact ? 'round' : 'pill'}
      size="medium"
      title="New thread"
      to="/threads/new"
    />
  );
}
