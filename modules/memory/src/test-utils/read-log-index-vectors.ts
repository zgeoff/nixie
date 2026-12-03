import invariant from 'tiny-invariant';
import type { LogIndex } from '../log/start-log-index';

// The sequences that hold a vector in the index. Only a test build keeps this reader.
export function readLogIndexVectors(index: LogIndex): Promise<readonly number[]> {
  invariant(index.readVectorSequences, 'the test build gives the log index a vector reader');

  return index.readVectorSequences();
}
