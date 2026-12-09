import type { Settled } from '../settle/types';

export interface WrittenResult {
  readonly sequence: number;

  // what the record holds: the result, or the error that replaced it when the write was refused
  readonly settled: Settled;
}
