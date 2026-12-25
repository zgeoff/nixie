import { queryOptions } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import type { NixieClient } from '../../system/types.ts';
import { readSession } from './read-session.ts';
import type { SessionVisit } from './types.ts';

// The read behind the page of a session, with null for a session that nixie doesn't know. Each visit
// reads for itself, because a forget that happens after you leave can't reach what a visit left. The
// cache drops that too, but only once no read is on its way.
export function buildSessionQuery(nixie: NixieClient, visit: SessionVisit) {
  return queryOptions({
    queryKey: [...buildOperationKey('coding.open'), 'session', visit],
    queryFn: () => readSession(nixie, { codingID: visit.codingID }),
    gcTime: 0,
  });
}
