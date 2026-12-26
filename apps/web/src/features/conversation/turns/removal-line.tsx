import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { Message } from '../types.ts';
import { formatRemoval } from './format-removal.ts';

export interface RemovalLineProps {
  readonly actionID: string;
  readonly messages: readonly Message[];
  readonly youID: string;
}

// Says that the assistant had something forgotten. The record of its forget names what, and no words.
export function RemovalLine(props: RemovalLineProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.result', { actionID: props.actionID }),
    refetchOnWindowFocus: false,
  });

  if (read.isPending) {
    return null;
  }

  const input = read.data?.input;
  const value: unknown = input?.kind === 'present' ? input.value : undefined;

  return <p>{formatRemoval(value, props.messages, props.youID)}</p>;
}
