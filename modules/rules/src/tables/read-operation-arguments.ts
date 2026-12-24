import type { WiredRead } from '@heynixie/kernel';
import { collectArgumentNames } from '../propose/collect-argument-names.ts';
import type { OperationArguments } from '../types.ts';
import { readListed } from './read-listed.ts';

// How the operation has its arguments now, or null for one that is no longer installed.
export function readOperationArguments(
  wired: WiredRead,
  operation: string,
): OperationArguments | null {
  const listed = readListed(wired, operation);

  return listed === undefined
    ? null
    : {
        contentArgs: listed.content,
        pins: listed.pins,
        argumentNames: collectArgumentNames(listed.input),
        isBrought: listed.broughtBy !== undefined,
      };
}
