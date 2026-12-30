import type { Reach } from './types.ts';

// Whether the caller made an item that this actor made. The user and the host count as its maker.
export function isOwnMaker(reach: Reach, makerActorID: string): boolean {
  if (reach.kind === 'every') {
    return true;
  }

  return 'only' in reach.makers
    ? reach.makers.only === makerActorID
    : !reach.makers.except.includes(makerActorID);
}
