import { readScreenRow } from '../state/read-screen-row.ts';
import type { ScreenRow } from '../state/read-screen-row.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { pickScreenRefusal } from './pick-screen-refusal.ts';
import type { ScreenNeeds, ScreenRefusal } from './pick-screen-refusal.ts';

export type FoundScreen =
  | { readonly kind: 'found'; readonly row: ScreenRow }
  | { readonly kind: 'refused'; readonly refusal: ScreenRefusal };

// The screen that a call names, or why the call can do nothing with it.
export async function readScreen(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'live'>,
  screenID: string,
  needs: ScreenNeeds,
): Promise<FoundScreen> {
  const row = await readScreenRow(tx, { screenID });

  const refusal = pickScreenRefusal(row, parts.live.isOnline(screenID, tx.nowMs), needs);

  return row === null || refusal !== null
    ? { kind: 'refused', refusal: refusal ?? { kind: 'no-screen' } }
    : { kind: 'found', row };
}
