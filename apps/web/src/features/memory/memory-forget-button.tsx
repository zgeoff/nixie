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

// Says what else a forget of the item touches, then offers it. The button waits for every answer, and
// stays off when one can't be read, because a forget can't be undone.
export function MemoryForgetButton(props: MemoryForgetButtonProps): ReactNode {
  const plan = useForgetPlan({ type: 'memory.item', id: props.itemID }).data;
  const unchecked = plan?.unchecked ?? [];

  return (
    <>
      {unchecked.length === 0 ? (
        <ForgetLines plan={plan} />
      ) : (
        <p role="alert">
          nixie couldn't check {unchecked.join(' or ')} for what else this touches, so you can't
          forget it yet. Close this and try again.
        </p>
      )}
      <button
        disabled={plan === undefined || unchecked.length > 0 || props.isOff}
        onClick={props.onPress}
        type="button"
      >
        {props.label}
      </button>
    </>
  );
}
