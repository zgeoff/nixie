import type { ForgetCall, ForgetLine } from '../modules/types.ts';

// What a forget would do, as each module answered when the confirmation opened.
export interface ForgetPlan {
  readonly lines: readonly ForgetLine[];

  // the name of each module that failed or took too long
  readonly unchecked: readonly string[];

  // null when two modules each gave an action to run
  readonly call: ForgetCall | null;
}
