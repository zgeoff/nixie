import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { hasFirstTryEnded } from '../act/has-first-try-ended.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

// Whether the first read of nixie's status has answered or failed, so the lines it puts above every
// page are there before the page is. It stays true once it is, so a later read never takes away a
// page the user is on.
export function useFirstStatus(): boolean {
  const nixie = useNixieClient();
  const status = useQuery(buildOperationQuery(nixie, 'kernel.status', {}));
  const [isSettled, setSettled] = useState(false);

  if (!isSettled && hasFirstTryEnded(status)) {
    setSettled(true);
  }

  return isSettled;
}
