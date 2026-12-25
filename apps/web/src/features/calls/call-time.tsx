import type { ReactNode } from 'react';
import { formatCallTime } from './format-call-time.ts';
import { useNow } from './use-now.ts';

export interface CallTimeProps {
  readonly startedAtMs: number;
}

export function CallTime(props: CallTimeProps): ReactNode {
  const nowMs = useNow();

  return <span>{formatCallTime(nowMs - props.startedAtMs)}</span>;
}
