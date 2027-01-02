import type { ReactNode } from 'react';
import { Reply, ReplySummary } from '../../src/index.ts';

export default function ReplySection(): ReactNode {
  return (
    <Reply
      summary={<ReplySummary items={['context', 'action', 'failed']} words="Checked two beds" />}
    >
      Three rows of peas are up. The beans need another week.
    </Reply>
  );
}
