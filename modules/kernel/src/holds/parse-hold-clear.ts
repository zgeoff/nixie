import { parseStored } from '@heynixie/events';
import { z } from 'zod';
import { workScope } from '../act/work-scope.ts';
import { ANSWER_HELD, HOLD_KINDS } from './constants.ts';

const subject = z.object({ type: z.string(), id: z.string() });
const holdClear = z.object({ subject, reason: z.string() });

const clears = {
  [ANSWER_HELD]: z.object({ work: workScope.nullable() }),
  [HOLD_KINDS.held]: holdClear,
  [HOLD_KINDS.released]: holdClear,
  [HOLD_KINDS.letThrough]: z.object({ subject }),
  [HOLD_KINDS.restored]: z.object({ copyID: z.string(), takenAtMs: z.number() }),
};

export type HoldClears = {
  readonly [Kind in keyof typeof clears]: z.output<(typeof clears)[Kind]>;
};

const readers: { readonly [Kind in keyof HoldClears]: z.ZodType<HoldClears[Kind]> } = clears;

// The one reader of the clear fields of each event about a hold.
export function parseHoldClear<Kind extends keyof HoldClears>(
  kind: Kind,
  clear: unknown,
): HoldClears[Kind] {
  return parseStored(kind, readers[kind], clear);
}
