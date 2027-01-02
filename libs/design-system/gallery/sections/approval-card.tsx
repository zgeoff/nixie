import type { ReactNode } from 'react';
import { ApprovalCard, Pressable, Stack } from '../../src/index.ts';

export default function ApprovalCardSection(): ReactNode {
  return (
    <Stack>
      <ApprovalCard
        aria-label="Order seeds"
        expanded
        waiting
        needsTap={false}
        primary={<Pressable kind="sky" size="medium" label="Order them" />}
        secondary={<Pressable kind="plain" size="medium" label="Not now" />}
      >
        <strong>Order more beans?</strong>
        <p>Two packets from the seed shop, for £8.40.</p>
      </ApprovalCard>
      <ApprovalCard
        aria-label="Empty the pond"
        expanded
        waiting
        needsTap
        primary={<Pressable kind="pink" size="medium" label="Empty it" />}
        secondary={null}
      >
        <strong>Empty the pond?</strong>
        <p>The water can’t be put back.</p>
      </ApprovalCard>
    </Stack>
  );
}
