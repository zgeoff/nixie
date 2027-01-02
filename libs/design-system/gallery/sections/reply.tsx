import type { ReactNode } from 'react';
import { Reply, ReplySummary } from '../../src/index.ts';

export default function ReplySection(): ReactNode {
  return (
    <Reply
      summary={
        <ReplySummary
          aria-expanded={false}
          items={['context', 'action', 'failed']}
          words="1 memory · 2 tools"
        />
      }
    >
      Three rows of peas are up. The beans need another week.
    </Reply>
  );
}
