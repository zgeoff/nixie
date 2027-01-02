import type { ReactNode } from 'react';
import { Notice, Pressable, Stack } from '../../src/index.ts';

export default function NoticeSection(): ReactNode {
  return (
    <Stack>
      <Notice tone="plain">The beds rest until March.</Notice>
      <Notice tone="sky" title="nixie is watering">
        The far bed is next.
      </Notice>
      <Notice
        tone="pink"
        title="Pick a bed"
        action={<Pressable kind="plain" size="small" label="Choose a bed" />}
      >
        The seedlings have nowhere to go until you pick one.
      </Notice>
      <Notice tone="yellow" action={<Pressable kind="plain" size="small" label="Check the tap" />}>
        The tap by the fence has dripped since noon.
      </Notice>
    </Stack>
  );
}
