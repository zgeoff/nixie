import type { OpenedFile } from '@heynixie/contract';
import { ErrorNote } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { describeFileFailure } from './describe-file-failure.ts';

export interface FileFailureProps {
  readonly failure: OpenedFile | Error;

  // what did not happen, such as: The download did not finish.
  readonly sentence: string;
}

// Why a tile could not open its file. A forgotten file says so, because no second press helps.
export function FileFailure(props: FileFailureProps): ReactNode {
  const isGone = describeFileFailure(props.failure) === 'Forgotten';

  return <ErrorNote>{isGone ? 'The file is gone.' : props.sentence}</ErrorNote>;
}
