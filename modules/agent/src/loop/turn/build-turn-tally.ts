import type { PictureLimit } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import { buildRecordTally } from './build-record-tally.ts';

// The pictures of the messages that the turn has read so far.
export function buildTurnTally(turn: readonly LoopRecord[]): PictureLimit {
  const tallies = turn
    .filter((record) => record.kind === 'input')
    .map((record) => buildRecordTally(record));

  return {
    count: tallies.reduce((total, tally) => total + tally.count, 0),
    bytes: tallies.reduce((total, tally) => total + tally.bytes, 0),
  };
}
