import type { ReactNode } from 'react';
import { Empty, Pressable, Stack } from '../../src/index.ts';

export default function EmptySection(): ReactNode {
  return (
    <Stack gap="loose">
      <Empty title="No beds yet">
        <Stack gap="tight">
          <p>Add one to plan what goes where.</p>
          <div>
            <Pressable kind="sky" size="small" icon="add" label="Add a bed" />
          </div>
        </Stack>
      </Empty>
      <Empty>Nothing was planted in January.</Empty>
      <Empty isSearch>No plants match your search.</Empty>
    </Stack>
  );
}
