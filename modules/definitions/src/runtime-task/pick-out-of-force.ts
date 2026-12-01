import { match } from 'ts-pattern';
import type { OutOfForce } from './types';

interface OutOfForceInput {
  readonly isRemoved: boolean;
  readonly isUnreadable: boolean;
  readonly isEnabled: boolean;
  readonly isSpent: boolean;
}

// A removal hides the other reasons, because the form shown is the one in force before it
export function pickOutOfForce(input: OutOfForceInput): OutOfForce | null {
  return match(input)
    .returnType<OutOfForce | null>()
    .with({ isRemoved: true }, () => 'removed')
    .with({ isUnreadable: true }, () => 'unreadable')
    .with({ isEnabled: false }, () => 'disabled')
    .with({ isSpent: true }, () => 'spent')
    .with({ isSpent: false }, () => null)
    .exhaustive();
}
