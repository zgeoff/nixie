import type { ReactNode } from 'react';
import { ForgetLines } from '../../system/forget/forget-lines.tsx';
import { useForgetPlan } from '../../system/forget/use-forget-plan.ts';

export interface MemoryForgetButtonProps {
  readonly itemID: string;
  readonly label: string;

  // keeps the button off for a reason of the page's own
  readonly isOff: boolean;
  readonly onPress: () => void;
}

// Says what else a forget of the item touches, then offers it. The button waits for the answers, so
// you read them first, and a module that can't answer never keeps it off.
export function MemoryForgetButton(props: MemoryForgetButtonProps): ReactNode {
  const plan = useForgetPlan({ type: 'memory.item', id: props.itemID }).data;

  return (
    <>
      <ForgetLines plan={plan} />
      <button disabled={plan === undefined || props.isOff} onClick={props.onPress} type="button">
        {props.label}
      </button>
    </>
  );
}
