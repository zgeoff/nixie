import type { ReactNode } from 'react';
import { use, useRef } from 'react';
import { TickBox } from '../../../system/design/tick-box/tick-box.tsx';
import { InspectionContext } from './inspection-context.ts';

interface InspectionSwitchProps {
  readonly onClose: () => void;
}

export function InspectionSwitch(props: InspectionSwitchProps): ReactNode {
  const inspection = use(InspectionContext);
  const input = useRef<HTMLInputElement>(null);

  return inspection === null ? null : (
    <label>
      <TickBox
        ref={input}
        label="Model input"
        isTicked={inspection.isOn}
        onTick={() => {
          const field = input.current;

          if (field !== null) {
            inspection.toggle(field.closest('details')?.querySelector('summary') ?? field);
            props.onClose();
          }
        }}
      />
      Model input
    </label>
  );
}
