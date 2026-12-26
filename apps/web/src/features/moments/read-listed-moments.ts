import type { InputOf } from '@heynixie/contract';
import type { ReadAct } from '../../system/modules/types.ts';
import { LISTED_MOMENTS } from './constants.ts';
import type { MomentSummary } from './types.ts';

// Every moment that the filter lets through, newest first and the retired ones too, page after page.
export async function readListedMoments(
  read: ReadAct,
  filter: Pick<InputOf<'moments.find'>, 'threadID'> = {},
): Promise<readonly MomentSummary[]> {
  const input = { ...filter, includeRetired: true, limit: LISTED_MOMENTS };

  let page = await read('moments.find', input);

  const listed = [...page.moments];

  while (page.next !== null) {
    page = await read('moments.find', { ...input, after: page.next });

    listed.push(...page.moments);
  }

  return listed;
}
