import type { Settled } from '../settle/types';

export interface WrittenResult {
  readonly sequence: number;

  // what the record holds: the result, or the error that replaced it when the write was refused
  readonly settled: Settled;
}

// A keyed call's result as its step's hook gets it, with the tool the call ran under nixie's name.
export interface KeyedResult extends WrittenResult {
  readonly tool: string;
}
