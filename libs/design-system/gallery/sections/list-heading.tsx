import type { ReactNode } from 'react';
import { ListHeading, Pressable, Stack, TextAction } from '../../src/index.ts';

export default function ListHeadingSection(): ReactNode {
  return (
    <Stack gap="loose">
      <ListHeading
        title="Planted"
        detail={12}
        actions={<TextAction size="detail">Refresh</TextAction>}
      />
      <ListHeading
        title="Everything that grew from last year's saved seed"
        detail="Newest first"
        actions={<Pressable kind="sky" size="small" icon="add" label="Add" />}
      />
      <ListHeading title="By the fence" level={3} size="group" detail="In shade" />
      <ListHeading title="Earlier" level={4} size="label" detail={3} />
    </Stack>
  );
}
