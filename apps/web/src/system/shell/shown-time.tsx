import type { ReactNode } from 'react';

export interface ShownTimeProps {
  readonly atMs: number;
}

export function ShownTime(props: ShownTimeProps): ReactNode {
  return (
    <time dateTime={new Date(props.atMs).toISOString()}>
      {new Date(props.atMs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
    </time>
  );
}
