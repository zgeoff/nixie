import { infiniteQueryOptions } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';
import { PURCHASE_PAGE } from './constants.ts';

const firstPage: string | null = null;

// The read behind the list of purchases. Each visit reads for itself, because a forget that happens
// after you leave can't reach what a visit left. The cache drops that too, but only once no read is on
// its way.
export function buildPurchasesQuery(nixie: NixieClient, visitID: string) {
  return infiniteQueryOptions({
    queryKey: [...buildOperationKey('wallet.read'), 'purchases', visitID],
    initialPageParam: firstPage,
    queryFn: (context) =>
      runRead(nixie, 'wallet.read', {
        limit: PURCHASE_PAGE,
        ...(context.pageParam === null ? {} : { before: context.pageParam }),
      }),
    getNextPageParam: (page) => page.next,
    gcTime: 0,
    meta: { hidesOldOnFailure: true },
  });
}
