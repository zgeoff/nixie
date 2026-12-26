import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import type { UseQueryResult } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { NixieClient } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { buildOperationKey } from './build-operation-query.ts';
import { readRefusalKind } from './read-refusal-kind.ts';
import { runRead } from './run-read.ts';

export interface VisitRead<Name extends OperationName> {
  readonly operation: Name;
  readonly input: InputOf<Name>;
  readonly isEnabled: boolean;
}

// Reads one thing that you can forget, with null once nixie doesn't know it. A failed read keeps the
// last answer on the page, and null replaces it. Each visit reads for itself, because a forget that
// happens after you leave can't reach what a visit left.
export function useVisitRead<Name extends OperationName>(
  read: VisitRead<Name>,
): UseQueryResult<OutputOf<Name> | null> {
  const nixie = useNixieClient();
  const [visitID] = useState(() => crypto.randomUUID());

  return useQuery({
    queryKey: [...buildOperationKey(read.operation), read.input, 'visit', visitID],
    queryFn: () => readUnlessGone(nixie, read),
    enabled: read.isEnabled,

    // the words leave the browser with the visit
    gcTime: 0,
  });
}

async function readUnlessGone<Name extends OperationName>(
  nixie: NixieClient,
  read: VisitRead<Name>,
): Promise<OutputOf<Name> | null> {
  try {
    return await runRead(nixie, read.operation, read.input);
  } catch (error) {
    if (readRefusalKind(error) === 'not-found') {
      return null;
    }

    throw error;
  }
}
