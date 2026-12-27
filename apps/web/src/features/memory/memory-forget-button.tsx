import type { ReactNode } from 'react';

export interface MemoryForgetButtonProps {
  readonly itemID: string;
  readonly label: string;
  readonly isOff: boolean;
  readonly onPress: () => void;
}

export function MemoryForgetButton(props: MemoryForgetButtonProps): ReactNode {
  return (
    <button disabled={props.isOff} onClick={props.onPress} type="button">
      {props.label}
    </button>
  );
}
