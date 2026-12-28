import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

// Whether the page has read that the action was forgotten. An ended card checks its own action and stays true
// while a later forget has the page read the action again.
export function useForgottenAction(actionID: string, isEnded: boolean): boolean {
  const nixie = useNixieClient();
  const [isForgotten, setForgotten] = useState(false);

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.result', { actionID }),
    enabled: isEnded && !isForgotten,
  });

  if (!isForgotten && read.data?.input.kind === 'forgotten') {
    setForgotten(true);
  }

  return isForgotten;
}
