import type { ReactNode } from 'react';
import { Pressable, SelectionBar } from '../../src/index.ts';

export default function SelectionBarSection(): ReactNode {
  return (
    <SelectionBar title="3 picked" onClear={() => {}}>
      <Pressable kind="sky" size="small" label="Move" />
      <Pressable kind="plain" size="small" label="Remove" />
    </SelectionBar>
  );
}
