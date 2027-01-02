import { ListHeading, SegmentedControl, Stack } from '@heynixie/design-system';
import type { ReactNode } from 'react';

export type Level = 'known' | 'blocked';

const levels = [
  { value: 'known', label: 'Known' },
  { value: 'blocked', label: 'Blocked' },
] as const;

interface PlaceLevelProps {
  readonly value: Level;
  readonly isDisabled: boolean;
  readonly onChange: (level: Level) => void;
}

export function PlaceLevel(props: PlaceLevelProps): ReactNode {
  return (
    <Stack gap="tight">
      <ListHeading
        detail={
          props.value === 'known'
            ? 'Your rules can allow nixie to contact known places without asking.'
            : 'With the starter rules, nixie can’t contact blocked places.'
        }
        level={3}
        size="label"
        title="Status"
      />
      <SegmentedControl<Level>
        isDisabled={props.isDisabled}
        label="Status"
        onChange={props.onChange}
        options={levels}
        value={props.value}
      />
    </Stack>
  );
}
