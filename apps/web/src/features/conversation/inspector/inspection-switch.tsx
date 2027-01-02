import { TickRow } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { use, useRef } from 'react';
import { InspectionContext } from './inspection-context.ts';

interface InspectionSwitchProps {
  readonly onClose: () => void;
}

export function InspectionSwitch(props: InspectionSwitchProps): ReactNode {
  const inspection = use(InspectionContext);
  const place = useRef<HTMLDivElement>(null);

  return inspection === null ? null : (
    <div ref={place}>
      <TickRow
        isTicked={inspection.isOn}
        label="Model input"
        onTick={() => {
          const options = place.current?.closest('details')?.querySelector('summary');
          const opener = options ?? place.current;

          if (opener !== null) {
            inspection.toggle(opener);
            props.onClose();
          }
        }}
      />
    </div>
  );
}
