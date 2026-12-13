import type { RegionContent } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { TimeValue } from './time-value';
import { useNow } from './use-now';

export interface LiveValueProps {
  readonly content: Extract<RegionContent, { kind: 'live' }>;
}

export function LiveValue(props: LiveValueProps): ReactNode {
  const nowMs = useNow();

  return <TimeValue content={props.content} nowMs={nowMs} />;
}
