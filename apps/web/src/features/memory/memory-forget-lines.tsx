import type { ReactNode } from 'react';
import { ForgetLines } from '../../system/forget/forget-lines.tsx';
import { useForgetPlan } from '../../system/forget/use-forget-plan.ts';

export interface MemoryForgetLinesProps {
  readonly itemID: string;
}

export function MemoryForgetLines(props: MemoryForgetLinesProps): ReactNode {
  const plan = useForgetPlan({ type: 'memory.item', id: props.itemID });

  return <ForgetLines plan={plan.data} />;
}
