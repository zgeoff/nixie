import type { ReactNode } from 'react';
import { use } from 'react';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { InspectionContext } from './inspection-context.ts';

export function InspectionSwitch(): ReactNode {
  const inspection = use(InspectionContext);

  return inspection === null ? null : (
    <Pressable
      aria-pressed={inspection.isOn}
      kind={inspection.isOn ? 'sky' : 'plain'}
      label={inspection.isOn ? 'Hide what the model was sent' : 'Show what the model was sent'}
      size="small"
      onClick={(event) => {
        const options = event.currentTarget.closest('details');

        inspection.toggle(options?.querySelector('summary') ?? event.currentTarget);
        options?.removeAttribute('open');
      }}
    />
  );
}
