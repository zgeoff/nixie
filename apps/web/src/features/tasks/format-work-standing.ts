import { match } from 'ts-pattern';
import type { OtherWork } from './types.ts';

type WorkRow = OtherWork['rows'][number];

// Where work beside the tasks runs, who started it, and whether nixie still follows it. Work that
// nixie let go may run on, and nixie no longer knows. The row of work that nixie started shows beside
// this that it ended.
export function formatWorkStanding(row: Pick<WorkRow, 'how' | 'standing'>): string {
  return match(row)
    .with({ how: 'started', standing: 'open' }, () => 'runs outside nixie, which started it')
    .with(
      { how: 'started', standing: 'let-go' },
      () => 'let go, and may still run outside nixie, which started it',
    )
    .with({ how: 'started', standing: 'ended' }, () => 'ran outside nixie, which started it')
    .with(
      { standing: 'unsure' },
      () => 'may run outside nixie, which never learned whether it started',
    )
    .with(
      { how: 'joined', standing: 'open' },
      () => 'runs outside nixie, which follows it and did not start it',
    )
    .with(
      { how: 'joined', standing: 'let-go' },
      () => 'let go, and may still run outside nixie, which did not start it',
    )
    .with(
      { how: 'joined', standing: 'ended' },
      () => 'ended · ran outside nixie, which did not start it',
    )
    .exhaustive();
}
