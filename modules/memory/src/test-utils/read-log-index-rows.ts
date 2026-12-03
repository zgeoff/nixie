import invariant from 'tiny-invariant';
import type { LogIndex } from '../log/start-log-index';

// The sequences of the rows the index holds. Only a test build keeps this reader.
export function readLogIndexRows(index: LogIndex): Promise<readonly number[]> {
  invariant(index.readRowSequences, 'the test build gives the log index a row reader');

  return index.readRowSequences();
}
