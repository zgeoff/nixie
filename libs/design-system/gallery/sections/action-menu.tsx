import type { ReactNode } from 'react';
import { ActionMenu, MoreButton } from '../../src/index.ts';

export default function ActionMenuSection(): ReactNode {
  return (
    <div>
      <ActionMenu
        label="Bed actions"
        items={[
          { label: 'Rename', onSelect: () => {} },
          { label: 'Remove', disabled: true, onSelect: () => {} },
        ]}
      />
      <MoreButton aria-label="More" />
    </div>
  );
}
