import type { ReactNode } from 'react';
import { use } from 'react';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { InspectionContext } from './inspection-context.ts';

export function InspectionSwitch(): ReactNode {
  const inspection = use(InspectionContext);

  return inspection === null ? null : (
    <button
      aria-pressed={inspection.isOn}
      className={pageStyles.button}
      onClick={(event) => {
        inspection.toggle();
        event.currentTarget.closest('details')?.removeAttribute('open');
      }}
      type="button"
    >
      Show what the model was sent
    </button>
  );
}
